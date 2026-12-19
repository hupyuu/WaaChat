import { decryptSecret, encryptSecret } from '../crypto';
import { execute, queryOne } from '../db';

/**
 * 站点级 AI 模型配置（批次 G）。
 * - 每个站点一份；API Key 用 AES-256-GCM 落库（`v1:...`），任何接口都不回显明文；
 * - 开启 AI 后，机器人回复改由 OpenAI 兼容的 /chat/completions 生成，知识库作为参考资料；
 *   调用失败 / 超时自动回退到知识库关键词匹配，再不行才走兜底 + 转人工链接。
 */
export const DEFAULT_AI_BASE_URL = 'https://api.openai.com/v1';
export const DEFAULT_AI_MODEL = 'gpt-4o-mini';
export const DEFAULT_AI_TIMEOUT_SEC = 20;
export const AI_TIMEOUT_MIN_SEC = 3;
export const AI_TIMEOUT_MAX_SEC = 60;
export const DEFAULT_AI_DAILY_LIMIT_PER_IP = 50;
export const AI_DAILY_LIMIT_MIN = 0;
export const AI_DAILY_LIMIT_MAX = 100000;
export const AI_SYSTEM_PROMPT_MAX_LEN = 4000;
export const AI_API_KEY_MAX_LEN = 512;
export const AI_BASE_URL_MAX_LEN = 512;
export const AI_MODEL_MAX_LEN = 128;

export interface SiteAiConfigRuntime {
  siteId: number;
  enabled: boolean;
  baseUrl: string;
  model: string;
  /** 明文密钥（仅服务端运行时使用） */
  apiKey: string;
  systemPrompt: string;
  timeoutSec: number;
  /** 单个 IP 每日最多调用 AI 的次数（0 = 不限制） */
  dailyLimitPerIp: number;
}

export interface SiteAiConfigAdmin {
  siteId: number;
  enabled: boolean;
  baseUrl: string;
  model: string;
  hasApiKey: boolean;
  systemPrompt: string;
  timeoutSec: number;
  dailyLimitPerIp: number;
}

interface AiConfigRow {
  site_id: number;
  enabled: number;
  base_url: string;
  model: string;
  api_key_enc: string | null;
  system_prompt: string | null;
  timeout_sec: number;
  daily_limit_per_ip: number | null;
}

function normalizeBaseUrl(raw: string): string {
  return raw.trim().replace(/\/+$/, '');
}

export function validateAiBaseUrl(raw: string): string {
  const value = normalizeBaseUrl(raw) || DEFAULT_AI_BASE_URL;
  if (value.length > AI_BASE_URL_MAX_LEN) throw new Error('AI 接口地址不能超过 512 字符');
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error('AI 接口地址格式不正确（需以 http:// 或 https:// 开头）');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('AI 接口地址格式不正确（需以 http:// 或 https:// 开头）');
  }
  return value;
}

export function normalizeAiModel(raw: string): string {
  const value = raw.trim() || DEFAULT_AI_MODEL;
  if (value.length > AI_MODEL_MAX_LEN) throw new Error('模型名称不能超过 128 字符');
  return value;
}

export function normalizeAiTimeout(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < AI_TIMEOUT_MIN_SEC || n > AI_TIMEOUT_MAX_SEC) {
    throw new Error('超时时间须为 3–60 秒');
  }
  return n;
}

export function normalizeAiDailyLimit(raw: unknown): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < AI_DAILY_LIMIT_MIN || n > AI_DAILY_LIMIT_MAX) {
    throw new Error('单 IP 每日 AI 回答上限须为 0–100000 的整数');
  }
  return n;
}

function mapRow(row: AiConfigRow | null): SiteAiConfigRuntime {
  if (!row) {
    return {
      siteId: 0,
      enabled: false,
      baseUrl: DEFAULT_AI_BASE_URL,
      model: DEFAULT_AI_MODEL,
      apiKey: '',
      systemPrompt: '',
      timeoutSec: DEFAULT_AI_TIMEOUT_SEC,
      dailyLimitPerIp: DEFAULT_AI_DAILY_LIMIT_PER_IP,
    };
  }
  let apiKey = '';
  if (row.api_key_enc) {
    try {
      apiKey = decryptSecret(row.api_key_enc);
    } catch {
      apiKey = '';
    }
  }
  return {
    siteId: row.site_id,
    enabled: Boolean(row.enabled),
    baseUrl: normalizeBaseUrl(row.base_url || '') || DEFAULT_AI_BASE_URL,
    model: (row.model || '').trim() || DEFAULT_AI_MODEL,
    apiKey,
    systemPrompt: (row.system_prompt || '').trim(),
    timeoutSec: Number(row.timeout_sec) || DEFAULT_AI_TIMEOUT_SEC,
    dailyLimitPerIp:
      row.daily_limit_per_ip === null || row.daily_limit_per_ip === undefined
        ? DEFAULT_AI_DAILY_LIMIT_PER_IP
        : Number(row.daily_limit_per_ip),
  };
}

async function readRow(siteId: number): Promise<AiConfigRow | null> {
  return queryOne<AiConfigRow>(
    'SELECT site_id, enabled, base_url, model, api_key_enc, system_prompt, timeout_sec, daily_limit_per_ip FROM lc_site_ai_configs WHERE site_id = ? LIMIT 1',
    [siteId],
  );
}

/** 运行时读取（含解密后的 Key；仅服务端 AI 调用与测试接口用） */
export async function getSiteAiConfigRuntime(siteId: number): Promise<SiteAiConfigRuntime> {
  const row = await readRow(siteId);
  const base = mapRow(row);
  return { ...base, siteId };
}

/** 后台读取（绝不返回明文 Key） */
export async function getSiteAiConfigAdmin(siteId: number): Promise<SiteAiConfigAdmin> {
  const cfg = await getSiteAiConfigRuntime(siteId);
  return {
    siteId,
    enabled: cfg.enabled,
    baseUrl: cfg.baseUrl,
    model: cfg.model,
    hasApiKey: Boolean(cfg.apiKey),
    systemPrompt: cfg.systemPrompt,
    timeoutSec: cfg.timeoutSec,
    dailyLimitPerIp: cfg.dailyLimitPerIp,
  };
}

export async function upsertSiteAiConfig(input: {
  siteId: number;
  enabled: boolean;
  baseUrl: string;
  model: string;
  systemPrompt: string;
  timeoutSec: number;
  dailyLimitPerIp?: number;
  /** 新填写的 API Key；空 = 保持原值（除非 clearApiKey） */
  apiKey?: string;
  clearApiKey?: boolean;
}): Promise<SiteAiConfigAdmin> {
  const existing = await readRow(input.siteId);
  const baseUrl = validateAiBaseUrl(input.baseUrl ?? '');
  const model = normalizeAiModel(input.model ?? '');
  const timeoutSec = normalizeAiTimeout(input.timeoutSec ?? DEFAULT_AI_TIMEOUT_SEC);
  const dailyLimitPerIp = normalizeAiDailyLimit(input.dailyLimitPerIp ?? DEFAULT_AI_DAILY_LIMIT_PER_IP);
  const systemPrompt = String(input.systemPrompt ?? '').trim();
  if (systemPrompt.length > AI_SYSTEM_PROMPT_MAX_LEN) throw new Error('系统提示词不能超过 4000 字');

  const newKey = String(input.apiKey ?? '').trim();
  if (newKey.length > AI_API_KEY_MAX_LEN) throw new Error('API Key 不能超过 512 字符');

  let apiKeyEnc: string | null = existing?.api_key_enc ?? null;
  if (newKey) apiKeyEnc = encryptSecret(newKey);
  else if (input.clearApiKey) apiKeyEnc = null;

  if (input.enabled && !apiKeyEnc) throw new Error('启用 AI 回答前请填写 API Key');

  await execute(
    `INSERT INTO lc_site_ai_configs (site_id, enabled, base_url, model, api_key_enc, system_prompt, timeout_sec, daily_limit_per_ip)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE
       enabled = VALUES(enabled),
       base_url = VALUES(base_url),
       model = VALUES(model),
       api_key_enc = VALUES(api_key_enc),
       system_prompt = VALUES(system_prompt),
       timeout_sec = VALUES(timeout_sec),
       daily_limit_per_ip = VALUES(daily_limit_per_ip)`,
    [input.siteId, input.enabled ? 1 : 0, baseUrl, model, apiKeyEnc, systemPrompt, timeoutSec, dailyLimitPerIp],
  );
  return getSiteAiConfigAdmin(input.siteId);
}
