/**
 * 知识库问答匹配（纯函数，不碰 DB / 不依赖框架，方便单测）。
 *
 * 匹配思路：
 *  1. 先做轻量归一化：转小写、去掉空白和标点、去掉常见中文疑问/客套词（怎么 / 如何 / 请问 …）；
 *  2. 关键词命中（管理员维护的 keywords，逗号 / 换行分隔）→ 直接命中；
 *  3. 否则比较「访客问题」与「知识库问题」：完全相同 / 互相包含 → 高置信；
 *     再否则用字符单字 + 双字的 Dice 相似度（中文短句对错别字、语序更宽容）。
 *  4. 取最高分且达到阈值的那一条；没有就返回 null（调用方给兜底回复 + 转人工入口）。
 */

export interface BotKbCandidate {
  question: string;
  answer: string;
  keywords?: string;
}

export interface BotKbMatch<T extends BotKbCandidate> {
  entry: T;
  score: number;
}

export const BOT_MATCH_THRESHOLD = 0.55;

const CN_STOP_PHRASES = [
  '请问',
  '怎么',
  '如何',
  '怎样',
  '我想',
  '我要',
  '可以',
  '能够',
  '你们',
  '我们',
  '一下',
  '帮我',
  '帮忙',
  '吗',
  '呢',
  '吧',
  '的',
  '了',
  '啊',
  '呀',
];

export function normalizeRaw(text: unknown): string {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[\s\u3000]+/g, '')
    .replace(/[，。！？、；：,.!?;:'"“”‘’()（）\[\]【】<>《》{}_\-—~`|\\/]/g, '');
}

/** 用于相似度比较的归一化（去掉常见疑问词 / 语气词） */
export function normalizeBotText(text: unknown): string {
  let s = normalizeRaw(text);
  for (const phrase of CN_STOP_PHRASES) {
    if (s.includes(phrase)) s = s.split(phrase).join('');
  }
  return s;
}

export function splitBotKeywords(raw: unknown): string[] {
  return String(raw ?? '')
    .split(/[\n,，;；]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function charSet(s: string): Set<string> {
  return new Set(Array.from(s));
}

function bigramSet(s: string): Set<string> {
  const chars = Array.from(s);
  const out = new Set<string>();
  if (chars.length <= 1) {
    if (chars.length === 1) out.add(chars[0]);
    return out;
  }
  for (let i = 0; i < chars.length - 1; i += 1) out.add(chars[i] + chars[i + 1]);
  return out;
}

function dice(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let common = 0;
  for (const x of a) if (b.has(x)) common += 1;
  return (2 * common) / (a.size + b.size);
}

function textSimilarity(a: string, b: string): number {
  if (!a || !b) return 0;
  // 单字 Dice 对短中文更宽容；双字 Dice 对长句更精确，取较高者
  return Math.max(dice(charSet(a), charSet(b)), dice(bigramSet(a), bigramSet(b)));
}

export function scoreKbEntry(entry: BotKbCandidate, message: string): number {
  const q = normalizeBotText(message);
  if (!q) return 0;
  let score = 0;

  for (const rawKw of splitBotKeywords(entry.keywords)) {
    const kw = normalizeBotText(rawKw);
    if (kw.length < 2) continue;
    if (q.includes(kw)) {
      score = Math.max(score, 1);
      break;
    }
  }

  const question = normalizeBotText(entry.question);
  if (question) {
    if (q === question) {
      score = Math.max(score, 1);
    } else if (q.length >= 2 && question.length >= 2 && (q.includes(question) || question.includes(q))) {
      score = Math.max(score, 0.82);
    } else {
      score = Math.max(score, textSimilarity(q, question));
    }
  }
  return score;
}

export function matchKb<T extends BotKbCandidate>(entries: T[], message: string): BotKbMatch<T> | null {
  let best: BotKbMatch<T> | null = null;
  for (const entry of entries) {
    const score = scoreKbEntry(entry, message);
    if (score > (best?.score ?? 0)) best = { entry, score };
  }
  if (!best || best.score < BOT_MATCH_THRESHOLD) return null;
  return best;
}

/** 访客是否在明确要求「转人工」 */
export function isHumanTransferRequest(message: string): boolean {
  const raw = String(message ?? '').toLowerCase();
  const q = normalizeBotText(message);
  if (!q) return false;
  if (q.includes('转人工') || q.includes('找人工') || q.includes('接人工') || q.includes('要人工')) return true;
  if (
    q === '人工' ||
    q === '人工客服' ||
    q === '人工服务' ||
    q === '真人' ||
    q === '真人客服' ||
    q === '客服人工'
  ) {
    return true;
  }
  if (/\b(human|liveagent|realperson)\b/.test(raw) || q.includes('humanagent') || q.includes('liveagent')) {
    return true;
  }
  return false;
}
