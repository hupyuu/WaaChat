import { signHmacSha256 } from './crypto';

/**
 * 右侧「业务卡片」的数据契约（Context Webhook 返回值）。
 *
 * WaaChat **完全不理解业务语义**：站点返回什么 title 就显示什么 title，
 * 所以「云手机设备 / 最近订单 / 我的订单 / 会员等级」这类卡片都是站点自己的事，
 * WaaChat 只负责渲染。
 */
export interface ContextCardItem {
  label: string;
  value: string;
  badge?: 'ok' | 'warn' | 'error' | 'info';
  /** 可选图片：绝对 http(s) 地址，或 WaaChat 自己的根相对地址（如 /api/uploads/...） */
  image?: string;
  /** 图片形状，默认 rounded（圆角矩形）；circle = 圆形头像 */
  imageShape?: 'circle' | 'rounded' | 'square';
  /** 可选点击链接（http/https 或根相对地址） */
  href?: string;
}

export interface ContextCardSection {
  title: string;
  /** 可选图片：显示在分组标题左侧 */
  image?: string;
  items: ContextCardItem[];
}

/** 只放行 http(s) 与根相对地址，挡掉 javascript: / data: 等危险协议 */
export function sanitizeContextUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const url = raw.trim();
  if (!url) return undefined;
  if (/^https?:\/\//i.test(url)) return url;
  if (url.startsWith('/') && !url.startsWith('//')) return url;
  return undefined;
}

function sanitizeItem(raw: unknown): ContextCardItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.label !== 'string' || !r.label) return null;
  const item: ContextCardItem = {
    label: r.label.slice(0, 200),
    value: typeof r.value === 'string' ? r.value.slice(0, 500) : '',
  };
  if (r.badge === 'ok' || r.badge === 'warn' || r.badge === 'error' || r.badge === 'info') {
    item.badge = r.badge;
  }
  const image = sanitizeContextUrl(r.image);
  if (image) item.image = image;
  if (r.imageShape === 'circle' || r.imageShape === 'rounded' || r.imageShape === 'square') {
    item.imageShape = r.imageShape;
  }
  const href = sanitizeContextUrl(r.href);
  if (href) item.href = href;
  return item;
}

function sanitizeSection(raw: unknown): ContextCardSection | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.title !== 'string' || !r.title) return null;
  if (!Array.isArray(r.items)) return null;
  const items = r.items.map(sanitizeItem).filter((x): x is ContextCardItem => x !== null);
  const section: ContextCardSection = { title: r.title.slice(0, 120), items };
  const image = sanitizeContextUrl(r.image);
  if (image) section.image = image;
  return section;
}

export async function fetchSiteContext(params: {
  url: string;
  siteKey: string;
  siteSecret: string;
  externalUserId: string | null;
  visitorName: string;
  email: string;
  phone: string;
}): Promise<ContextCardSection[] | null> {
  const url = params.url.trim();
  if (!url || (!url.startsWith('http://') && !url.startsWith('https://'))) return null;
  const ts = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify({
    siteKey: params.siteKey,
    externalUserId: params.externalUserId,
    visitorName: params.visitorName,
    email: params.email,
    phone: params.phone,
  });
  const sig = signHmacSha256(`${ts}.${body}`, params.siteSecret);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-WaaChat-Timestamp': ts,
        'X-WaaChat-Signature': sig,
      },
      body,
      signal: AbortSignal.timeout(4000),
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { sections?: unknown };
    if (!Array.isArray(data?.sections)) return null;
    return data.sections
      .map(sanitizeSection)
      .filter((s): s is ContextCardSection => s !== null)
      .slice(0, 8);
  } catch {
    return null;
  }
}
