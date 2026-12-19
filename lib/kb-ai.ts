import { callChatCompletion } from './ai';
import { AI_KB_MAX_ENTRIES_PER_RUN } from './kb-ai-shared';
import { createKbEntry, listKbEntries, type KbEntryRecord } from './repos/kb';
import type { SiteAiConfigRuntime } from './repos/ai-config';
import {
  extractWebsiteUrlFromPrompt,
  fetchWebsiteContent,
  type WebsiteContentResult,
} from './website-content';

/**
 * 「AI 添加知识库」：读取提示词里的网站内容，让站点配置的 AI 生成问答条目，
 * 对已有知识库判重后自动写入。每次最多处理 AI_KB_MAX_ENTRIES_PER_RUN 条。
 */

export interface KbAiGenerateResult {
  generated: number;
  created: number;
  duplicates: number;
  invalid: number;
  limited: boolean;
  pages: number;
  websiteUrl: string;
}

interface KbAiCandidate {
  question: string;
  answer: string;
  keywords: string;
  category: string;
}

const MAX_EXISTING_QUESTION_CONTEXT_ITEMS = 300;
const MAX_EXISTING_QUESTION_CONTEXT_CHARS = 8000;
/** 知识库生成可能输出几十条问答，不能沿用站点聊天回复的 3–60 秒超时。 */
const AI_KB_AI_TIMEOUT_SEC = 240;

const KB_SYSTEM_PROMPT = `你是企业网站的客服知识库编辑。请根据用户提示词和提供的网站内容，提取客户最可能咨询的问题，生成客服机器人可以直接使用的问答知识库。

要求：
1. 只根据提供的网站内容生成，不要编造网站里没有的信息；找不到答案就不要生成。
2. 输出必须是严格的 JSON 数组，不要 Markdown 代码块，不要任何解释文字。
3. 每个元素格式：{"question":"问题","answer":"答案","keywords":"关键词1,关键词2","category":"分类"}。
4. question 要像真实客户会问的问题，具体、简洁，不超过 255 字。
5. answer 要准确、可直接回复客户，必要时分点，不超过 8000 字。
6. keywords 是可选的辅助匹配词，用逗号分隔；category 用简短中文分类。
7. 最多生成 ${AI_KB_MAX_ENTRIES_PER_RUN} 条。
8. 不要与已有知识库的问题重复，也不要生成语义相同的问题。`;

function buildExistingQuestionContext(entries: KbEntryRecord[]): string {
  const lines: string[] = [];
  let total = 0;
  for (const entry of entries.slice(0, MAX_EXISTING_QUESTION_CONTEXT_ITEMS)) {
    const q = entry.question.replace(/\s+/g, ' ').trim().slice(0, 160);
    if (!q) continue;
    const line = `- ${q}`;
    if (total + line.length + 1 > MAX_EXISTING_QUESTION_CONTEXT_CHARS) break;
    lines.push(line);
    total += line.length + 1;
  }
  return lines.join('\n');
}

function buildWebsiteContext(website: WebsiteContentResult): string {
  return website.pages
    .map((page, index) => `【页面 ${index + 1}】${page.title || '(无标题)'}\n${page.url}\n${page.text}`)
    .join('\n\n');
}

function buildUserPrompt(
  prompt: string,
  website: WebsiteContentResult,
  existing: KbEntryRecord[],
): string {
  const existingContext = buildExistingQuestionContext(existing);
  return [
    `用户提示词：\n${prompt}`,
    `网站地址：${website.startUrl}`,
    `已读取 ${website.pages.length} 个页面。\n\n网站内容：\n${buildWebsiteContext(website)}`,
    `已有知识库问题（共 ${existing.length} 条；以下是部分，禁止重复）：\n${existingContext || '（暂无）'}`,
    `请输出 JSON 数组，最多 ${AI_KB_MAX_ENTRIES_PER_RUN} 条。`,
  ].join('\n\n');
}

function extractJsonPayload(raw: string): unknown {
  let text = String(raw || '').trim();
  text = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start >= 0 && end > start) text = text.slice(start, end + 1);

  try {
    return JSON.parse(text);
  } catch {
    // 少量模型会输出尾随逗号，做一个温和的兜底。
    try {
      return JSON.parse(text.replace(/,\s*([}\]])/g, '$1'));
    } catch {
      throw new Error('AI 返回内容格式不正确');
    }
  }
}

function parseKbCandidates(raw: string): unknown[] {
  const parsed = extractJsonPayload(raw);
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.entries)) return obj.entries;
    if (Array.isArray(obj.items)) return obj.items;
    if (Array.isArray(obj.knowledge)) return obj.knowledge;
    if (typeof obj.question === 'string' && typeof obj.answer === 'string') return [obj];
  }
  throw new Error('AI 返回内容格式不正确');
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeKeywords(raw: unknown): string {
  if (Array.isArray(raw)) {
    return raw
      .filter((item): item is string => typeof item === 'string')
      .map((item) => item.trim())
      .filter(Boolean)
      .join('，');
  }
  return asString(raw);
}

function toCandidate(raw: unknown): KbAiCandidate | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const question = asString(obj.question ?? obj.q);
  const answer = asString(obj.answer ?? obj.a);
  if (!question || !answer) return null;
  return {
    question: question.slice(0, 255),
    answer: answer.slice(0, 8000),
    keywords: normalizeKeywords(obj.keywords).slice(0, 500),
    category: asString(obj.category).slice(0, 40),
  };
}

/** 判重用的归一化：统一全半角、大小写，去掉空白、标点和符号。 */
function normalizeKbText(raw: string): string {
  return String(raw || '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}\p{S}]+/gu, '');
}

function hasNearDuplicateQuestion(question: string, existingNormalized: string[]): boolean {
  if (question.length < 8) return false;
  return existingNormalized.some(
    (eq) => eq.length >= 8 && (question.includes(eq) || eq.includes(question)),
  );
}

export async function generateKbWithAi(input: {
  siteId: number;
  prompt: string;
  config: SiteAiConfigRuntime;
}): Promise<KbAiGenerateResult> {
  const prompt = String(input.prompt || '').trim();
  if (!prompt) throw new Error('请输入提示词');
  if (!input.config.apiKey?.trim()) {
    throw new Error('请先在「AI 模型回答」中配置 API Key');
  }

  const websiteUrl = extractWebsiteUrlFromPrompt(prompt);
  if (!websiteUrl) {
    throw new Error('提示词中请包含网站地址（例如 https://www.example.com）');
  }

  const [website, existing] = await Promise.all([
    fetchWebsiteContent(websiteUrl),
    listKbEntries(input.siteId),
  ]);

  const raw = await callChatCompletion(
    input.config,
    [
      { role: 'system', content: KB_SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt(prompt, website, existing) },
    ],
    { timeoutSec: AI_KB_AI_TIMEOUT_SEC },
  );

  const allCandidates = parseKbCandidates(raw);
  const limited = allCandidates.length > AI_KB_MAX_ENTRIES_PER_RUN;
  const candidates = allCandidates.slice(0, AI_KB_MAX_ENTRIES_PER_RUN);

  const existingQuestions = existing
    .map((entry) => normalizeKbText(entry.question))
    .filter(Boolean);
  const seenQuestions = new Set(existingQuestions);
  const seenAnswers = new Set(
    existing.map((entry) => normalizeKbText(entry.answer)).filter(Boolean),
  );
  const questionList = [...existingQuestions];

  let created = 0;
  let duplicates = 0;
  let invalid = 0;

  for (const rawCandidate of candidates) {
    const candidate = toCandidate(rawCandidate);
    if (!candidate) {
      invalid += 1;
      continue;
    }

    const questionKey = normalizeKbText(candidate.question);
    const answerKey = normalizeKbText(candidate.answer);
    if (!questionKey || !answerKey) {
      invalid += 1;
      continue;
    }

    if (
      seenQuestions.has(questionKey) ||
      seenAnswers.has(answerKey) ||
      hasNearDuplicateQuestion(questionKey, questionList)
    ) {
      duplicates += 1;
      continue;
    }

    seenQuestions.add(questionKey);
    seenAnswers.add(answerKey);
    questionList.push(questionKey);

    try {
      await createKbEntry({
        siteId: input.siteId,
        question: candidate.question,
        answer: candidate.answer,
        keywords: candidate.keywords,
        category: candidate.category,
      });
      created += 1;
    } catch {
      invalid += 1;
    }
  }

  return {
    generated: candidates.length,
    created,
    duplicates,
    invalid,
    limited,
    pages: website.pages.length,
    websiteUrl: website.startUrl,
  };
}
