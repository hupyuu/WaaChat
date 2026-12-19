/**
 * 读取网站内容（server-only）。用于「AI 添加知识库」：
 * 从提示词里解析网站地址，抓取首页 + 少量同域名页面，提取可读文本。
 *
 * 只做最基本的 HTML 文本提取，不执行 JS；纯前端渲染的页面可能拿不到正文。
 */

const FETCH_TIMEOUT_MS = 7000;
const MAX_HTML_BYTES = 2 * 1024 * 1024;
const MAX_PAGES = 4;
const MAX_PAGE_TEXT_CHARS = 5000;
const MAX_TOTAL_TEXT_CHARS = 18000;

const USER_AGENT =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36';

export interface WebsitePageContent {
  url: string;
  title: string;
  text: string;
}

export interface WebsiteContentResult {
  startUrl: string;
  pages: WebsitePageContent[];
}

function isHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (!u.hostname) return false;
    // 避免「https://example.com，请生成知识库」被 URL 解析器把中文粘进主机名。
    const hostOk =
      /^[a-z0-9.-]+$/i.test(u.hostname) || /^\[[0-9a-f:]+\]$/i.test(u.hostname);
    return hostOk;
  } catch {
    return false;
  }
}

function normalizeUrl(raw: string): string {
  const u = new URL(raw);
  u.hash = '';
  return u.toString();
}

function trimUrlPunctuation(raw: string): string {
  return raw.replace(/[),.;!?，。；：！？、）\]】》」』"']+$/u, '');
}

/**
 * 从用户提示词里找第一个网站地址。
 * 支持 https://example.com、www.example.com、example.com。
 * 找不到（例如还留着默认的 ***）返回 null。
 */
export function extractWebsiteUrlFromPrompt(prompt: string): string | null {
  const text = String(prompt || '');

  const strictDirect = text.match(
    /https?:\/\/(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d{1,5})?(?:\/[^\s"'<>，。；：！？、（）【】《》「」『』]*)?/i,
  );
  if (strictDirect) {
    const cleaned = trimUrlPunctuation(strictDirect[0]);
    if (isHttpUrl(cleaned)) return normalizeUrl(cleaned);
  }

  const direct = text.match(/https?:\/\/[^\s"'<>，。；：！？、（）【】《》「」『』]+/i);
  if (direct) {
    const cleaned = trimUrlPunctuation(direct[0]);
    if (isHttpUrl(cleaned)) return normalizeUrl(cleaned);
  }

  // 裸域名：要求 TLD 至少两个字母，避免把 1.9 / 版本号当成域名。
  const bare = /(?:^|[^\w@.-])((?:www\.)?[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}(?::\d{1,5})?(?:\/[^\s"'<>，。；：！？、（）【】《》「」『』]*)?)/i.exec(
    text,
  );
  if (bare) {
    const cleaned = trimUrlPunctuation(bare[1]);
    const candidate = /^https?:\/\//i.test(cleaned) ? cleaned : `https://${cleaned}`;
    if (isHttpUrl(candidate)) return normalizeUrl(candidate);
  }

  return null;
}

function stripTags(raw: string): string {
  return raw.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
}

function decodeHtmlEntities(raw: string): string {
  return String(raw || '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (match, code: string) => {
    const lower = code.toLowerCase();
    switch (lower) {
      case 'amp':
        return '&';
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      case 'nbsp':
        return ' ';
      case 'mdash':
        return '—';
      case 'ndash':
        return '–';
      case 'hellip':
        return '…';
      case 'middot':
        return '·';
      case 'copy':
        return '©';
      case 'reg':
        return '®';
      case 'trade':
        return '™';
      default:
        if (lower.startsWith('#x')) {
          const n = Number.parseInt(lower.slice(2), 16);
          if (Number.isFinite(n) && n > 0 && n <= 0x10ffff) {
            try {
              return String.fromCodePoint(n);
            } catch {
              return match;
            }
          }
          return match;
        }
        if (lower.startsWith('#')) {
          const n = Number.parseInt(lower.slice(1), 10);
          if (Number.isFinite(n) && n > 0 && n <= 0x10ffff) {
            try {
              return String.fromCodePoint(n);
            } catch {
              return match;
            }
          }
          return match;
        }
        return match;
    }
  });
}

function getAttribute(tag: string, name: string): string {
  const re = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'>]+))`, 'i');
  const m = tag.match(re);
  return m ? m[1] ?? m[2] ?? m[3] ?? '' : '';
}

function extractMetaDescription(html: string): string {
  const tags = html.match(/<meta\b[^>]*>/gi) || [];
  for (const tag of tags) {
    if (!/\b(?:name|property)\s*=\s*["'](?:description|og:description)["']/i.test(tag)) continue;
    const content = getAttribute(tag, 'content');
    if (content.trim()) return decodeHtmlEntities(content).trim();
  }
  return '';
}

function extractTitle(html: string): string {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeHtmlEntities(stripTags(m[1])).trim() : '';
}

function extractReadableText(html: string): string {
  let text = String(html || '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template|iframe)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(nav|footer|aside)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|li|h[1-6]|tr|table|ul|ol|blockquote|pre)>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<[^>]+>/g, ' ');

  text = decodeHtmlEntities(text);
  return text
    .split('\n')
    .map((line) => line.replace(/[ \t\r\f\v]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');
}

function extractPageContent(html: string, url: string): WebsitePageContent {
  const title = extractTitle(html);
  const description = extractMetaDescription(html);
  const body = extractReadableText(html);
  const header = [title, description].filter(Boolean).join('\n');
  const text = [header, body].filter(Boolean).join('\n\n').slice(0, MAX_PAGE_TEXT_CHARS);
  return { url, title, text };
}

function isSkippableLink(u: URL): boolean {
  const path = u.pathname.toLowerCase();
  if (/\.(?:pdf|docx?|xlsx?|pptx?|zip|rar|7z|tar|gz|jpg|jpeg|png|gif|webp|svg|ico|mp3|mp4|avi|mov|woff2?|ttf|eot)$/i.test(path)) {
    return true;
  }
  return /\/(?:login|signin|signup|register|logout|cart|checkout|admin|wp-admin|wp-login|api|feed|rss|sitemap|search)(?:\/|$)/i.test(
    path,
  );
}

const LINK_PRIORITY_WORDS = [
  'about',
  'help',
  'faq',
  'question',
  'support',
  'service',
  'product',
  'feature',
  'pricing',
  'price',
  'contact',
  'shipping',
  'delivery',
  'return',
  'refund',
  'policy',
  'terms',
  'privacy',
  'guide',
  'payment',
  'order',
  'warranty',
  'how',
];

function scoreLink(u: URL): number {
  const hay = `${u.pathname} ${u.search}`.toLowerCase();
  let score = 0;
  for (const word of LINK_PRIORITY_WORDS) {
    if (hay.includes(word)) score += 1;
  }
  const depth = u.pathname.split('/').filter(Boolean).length;
  if (depth > 0 && depth <= 2) score += 0.1;
  return score;
}

function extractLinks(html: string, baseUrl: string): string[] {
  let base: URL;
  try {
    base = new URL(baseUrl);
  } catch {
    return [];
  }
  const seen = new Set<string>();
  const links: string[] = [];
  const re = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))[^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) {
    const raw = decodeHtmlEntities(m[1] ?? m[2] ?? m[3] ?? '').trim();
    if (!raw || raw.startsWith('#') || /^(?:javascript|mailto|tel):/i.test(raw)) continue;
    let u: URL;
    try {
      u = new URL(raw, baseUrl);
    } catch {
      continue;
    }
    if (u.protocol !== 'http:' && u.protocol !== 'https:') continue;
    if (u.origin !== base.origin) continue;
    u.hash = '';
    const href = u.toString();
    if (href === base.toString() || seen.has(href) || isSkippableLink(u)) continue;
    seen.add(href);
    links.push(href);
  }
  return links.sort((a, b) => scoreLink(new URL(b)) - scoreLink(new URL(a)));
}

async function readTextWithLimit(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return '';
  const chunks: Buffer[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    const remaining = maxBytes - total;
    if (remaining <= 0) {
      await reader.cancel().catch(() => {});
      break;
    }
    const part = value.byteLength > remaining ? value.slice(0, remaining) : value;
    chunks.push(Buffer.from(part));
    total += part.byteLength;
    if (total >= maxBytes) {
      await reader.cancel().catch(() => {});
      break;
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function fetchPage(url: string): Promise<{ page: WebsitePageContent; links: string[] }> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'GET',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch (err) {
    const name = (err as { name?: string })?.name;
    if (name === 'TimeoutError' || name === 'AbortError') throw new Error('请求超时');
    throw new Error('网络请求失败');
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`);

  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (
    contentType &&
    !contentType.includes('text/html') &&
    !contentType.includes('application/xhtml+xml') &&
    !contentType.includes('text/plain')
  ) {
    throw new Error('不是网页内容');
  }

  const html = await readTextWithLimit(res, MAX_HTML_BYTES);
  if (!html.trim()) throw new Error('页面没有可读取的内容');

  const page = extractPageContent(html, url);
  if (!page.text.trim()) throw new Error('页面没有可读取的文本');
  return { page, links: extractLinks(html, url) };
}

export async function fetchWebsiteContent(startUrl: string): Promise<WebsiteContentResult> {
  if (!isHttpUrl(startUrl)) throw new Error('网站地址格式不正确');
  const normalized = normalizeUrl(startUrl);

  let home: { page: WebsitePageContent; links: string[] };
  try {
    home = await fetchPage(normalized);
  } catch (err) {
    const reason = err instanceof Error ? err.message : '未知错误';
    throw new Error(`无法读取网站内容：${reason}`);
  }

  const pages: WebsitePageContent[] = [home.page];
  const extraLinks = home.links.slice(0, MAX_PAGES - 1);
  const extra = await Promise.all(
    extraLinks.map(async (link) => {
      try {
        return (await fetchPage(link)).page;
      } catch {
        return null;
      }
    }),
  );
  for (const page of extra) {
    if (page) pages.push(page);
  }

  let total = 0;
  const limited: WebsitePageContent[] = [];
  for (const page of pages) {
    if (total >= MAX_TOTAL_TEXT_CHARS) break;
    const remaining = MAX_TOTAL_TEXT_CHARS - total;
    const text = page.text.slice(0, remaining);
    if (!text.trim()) continue;
    limited.push({ ...page, text });
    total += text.length;
  }

  if (limited.length === 0) throw new Error('未能读取到网站内容');
  return { startUrl: normalized, pages: limited };
}
