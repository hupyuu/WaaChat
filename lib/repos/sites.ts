import { decryptSecret, encryptSecret, randomHex } from '../crypto';
import { execute, query, queryOne } from '../db';
import { normalizeBusinessHours, type BusinessHours } from '../business-hours';
import { DEFAULT_BOT_AVATAR_URL, normalizeAvatarSize, resolveBotAvatarUrl } from '../avatars';
import {
  DEFAULT_PRODUCT_CARD_SIZE,
  DEFAULT_PRODUCT_CARD_WIDTH,
  DEFAULT_PRODUCT_IMAGE_RATIO,
  clampProductCardWidth,
  normalizeProductCardSize,
  normalizeProductImageRatio,
  type ProductCardSize,
  type ProductImageRatio,
} from '../product-card';

export interface PreChatField {
  key: string;
  label: string;
  type: 'text' | 'email' | 'tel' | 'select';
  required: boolean;
  placeholder?: string;
  options?: string[];
}

export interface SiteFaqItem {
  id: string;
  question: string;
  answer: string;
}

/**
 * 挂件显示页面规则：
 *   all     = 所有页面都显示（默认）
 *   include = 只在命中 patterns 的页面显示
 *   exclude = 除命中 patterns 的页面之外都显示
 * patterns 的语法与「触发器 → 指定页面」的 page_match 一致：`*` 匹配任意字符，整串匹配
 * pathname 或完整 href，大小写不敏感（见 lib/repos/triggers.ts 的 matchesPage）。
 */
export type WidgetDisplayMode = 'all' | 'include' | 'exclude';

export interface WidgetDisplayRules {
  mode: WidgetDisplayMode;
  patterns: string[];
}

export const DEFAULT_WIDGET_DISPLAY_RULES: WidgetDisplayRules = { mode: 'all', patterns: [] };
export const MAX_WIDGET_DISPLAY_PATTERNS = 50;
export const MAX_WIDGET_DISPLAY_PATTERN_LEN = 255;

/** 容错读取（老数据 / 手改 JSON / 非法值 → 回落为「所有页面」），不会抛错 */
export function normalizeWidgetDisplayRules(raw: unknown): WidgetDisplayRules {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_WIDGET_DISPLAY_RULES };
  const r = raw as { mode?: unknown; patterns?: unknown };
  const mode: WidgetDisplayMode = r.mode === 'include' || r.mode === 'exclude' ? r.mode : 'all';
  const patterns = Array.isArray(r.patterns)
    ? r.patterns
        .filter((p): p is string => typeof p === 'string')
        .map((p) => p.trim())
        .filter(Boolean)
    : [];
  return { mode, patterns };
}

/** 后台保存前的严格校验（错误文案直接显示给管理员） */
export function validateWidgetDisplayRules(
  raw: unknown,
): { ok: true; value: WidgetDisplayRules } | { ok: false; message: string } {
  if (!raw || typeof raw !== 'object') return { ok: false, message: '显示页面规则格式不正确' };
  const r = raw as { mode?: unknown; patterns?: unknown };
  if (r.mode !== 'all' && r.mode !== 'include' && r.mode !== 'exclude') {
    return { ok: false, message: '无效的显示页面模式' };
  }
  if (r.patterns !== undefined && !Array.isArray(r.patterns)) {
    return { ok: false, message: '页面匹配规则格式不正确' };
  }
  const list = (r.patterns as unknown[] | undefined) ?? [];
  const patterns: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') return { ok: false, message: '页面匹配规则格式不正确' };
    const p = item.trim();
    if (!p) continue;
    if (p.length > MAX_WIDGET_DISPLAY_PATTERN_LEN) {
      return { ok: false, message: `页面匹配规则单条不能超过 ${MAX_WIDGET_DISPLAY_PATTERN_LEN} 个字符` };
    }
    if (!patterns.includes(p)) patterns.push(p);
  }
  if (patterns.length > MAX_WIDGET_DISPLAY_PATTERNS) {
    return { ok: false, message: `页面匹配规则不能超过 ${MAX_WIDGET_DISPLAY_PATTERNS} 条` };
  }
  if (r.mode !== 'all' && patterns.length === 0) {
    return { ok: false, message: '请填写页面匹配规则' };
  }
  return { ok: true, value: { mode: r.mode, patterns } };
}

export const DEFAULT_PRECHAT_FIELDS: PreChatField[] = [
  { key: 'name', label: '您的称呼', type: 'text', required: true, placeholder: '请输入姓名或昵称' },
  { key: 'email', label: '联系邮箱', type: 'email', required: false, placeholder: 'name@example.com' },
  { key: 'orderNo', label: '订单号（选填）', type: 'text', required: false, placeholder: '例如：ORD-20260001' },
  {
    key: 'topic',
    label: '咨询类型',
    type: 'select',
    required: false,
    options: ['售前咨询', '订单与物流', '退换货 / 售后', '其他问题'],
  },
];

export interface WidgetConfig {
  primaryColor: string;
  position: 'right' | 'left';
  title: string;
  subtitle: string;
  welcomeMessage: string;
  offlineMessage: string;
  requirePreChatForm: boolean;
  ticketPrefix: string;
  /** 批次 A：启动按钮样式（circle = 圆形图标；pill = 胶囊文字按钮） */
  launcherStyle?: 'circle' | 'pill';
  /** 批次 A：胶囊按钮文案 */
  launcherText?: string;
  /** 悬浮图标大小（small = 34px / medium = 44px / large = 54px） */
  launcherSize?: 'small' | 'medium' | 'large';
  /** 批次 A：是否开启悬浮引导提示（Eye-catcher） */
  eyeCatcherEnabled?: boolean;
  /** 批次 A：Eye-catcher 引导文案 */
  eyeCatcherText?: string;
  /** 批次 A：聊天窗顶部风格（gradient = 品牌渐变；solid = 纯色） */
  headerStyle?: 'gradient' | 'solid';
  /** 批次 A：聊天窗顶部是否展示在线客服头像堆叠 */
  showAgentAvatars?: boolean;
  /** 客服头像显示尺寸（px）；留空 = 聊天 26 / 顶部 30 / 工作台 30 */
  agentAvatarSize?: number;
  /** 批次 A：聊天窗底部是否显示 Powered by WaaChat */
  brandPoweredBy?: boolean;
  /** 批次 B：聊前表单标题 */
  preChatTitle?: string;
  /** 批次 B：聊前表单字段列表 */
  preChatFields?: PreChatField[];
  /** 批次 B：访客开聊前的快捷提问芯片（最多 6 条） */
  quickQuestions?: string[];
  /** 批次 B：站点自助常见问题（FAQ） */
  faqs?: SiteFaqItem[];
  /** 批次 E：挂件只在某些页面显示 / 只在排除某些页面之后显示 */
  displayRules?: WidgetDisplayRules;
  /** 知识库问答机器人：新会话默认由机器人接待 */
  botEnabled?: boolean;
  /** 机器人显示名（消息里的 sender_name） */
  botName?: string;
  /** 机器人答不出来时的兜底回复 */
  botFallback?: string;
  /** 机器人头像（根相对路径，默认 WaaBot 头像） */
  botAvatarUrl?: string;
  /** 机器人头像显示尺寸（px）；留空 = 聊天 26 / 工作台 30 */
  botAvatarSize?: number;
  /** 电商商品卡片大小：auto 随聊天窗宽度自适应 / small / medium / large / custom */
  productCardSize?: ProductCardSize;
  /** 商品卡片自定义宽度（px，仅 productCardSize = custom 时生效） */
  productCardWidth?: number;
  /** 商品图片默认显示比例：auto 按原图 / 固定比例裁剪填充 */
  productCardImageRatio?: ProductImageRatio;
}

export const DEFAULT_WIDGET_CONFIG: WidgetConfig = {
  primaryColor: '#2563eb',
  position: 'right',
  title: '在线客服',
  subtitle: '通常在几分钟内回复',
  welcomeMessage: '您好！请问有什么可以帮您？',
  offlineMessage: '当前非工作时间，请留下您的问题与联系方式，我们会尽快回复。',
  requirePreChatForm: false,
  ticketPrefix: 'WC',
  launcherStyle: 'circle',
  launcherText: '在线咨询',
  launcherSize: 'medium',
  eyeCatcherEnabled: false,
  eyeCatcherText: '有任何商品或订单问题？随时问我 👋',
  headerStyle: 'gradient',
  showAgentAvatars: true,
  brandPoweredBy: true,
  preChatTitle: '开始咨询前，请填写基本信息',
  preChatFields: DEFAULT_PRECHAT_FIELDS,
  quickQuestions: [],
  faqs: [],
  displayRules: DEFAULT_WIDGET_DISPLAY_RULES,
  botEnabled: true,
  botName: '智能助手',
  botFallback: '抱歉，我暂时没有找到相关答案。您可以换个说法，或点击「转人工客服」。',
  botAvatarUrl: DEFAULT_BOT_AVATAR_URL,
  productCardSize: DEFAULT_PRODUCT_CARD_SIZE,
  productCardWidth: DEFAULT_PRODUCT_CARD_WIDTH,
  productCardImageRatio: DEFAULT_PRODUCT_IMAGE_RATIO,
};

export interface SiteChannelBinding {
  channelId: number;
  notifyOnNew: boolean;
  unreadTimeoutSec: number;
  extraConfig: Record<string, string>;
}

export interface SiteRecord {
  id: number;
  siteKey: string;
  name: string;
  siteSecret: string;
  siteSecretMasked: string;
  allowedOrigins: string[];
  contextWebhookUrl: string;
  widgetConfig: WidgetConfig;
  /** V1.5 批次7：营业时间（决定是否走离线留言 / 工单） */
  businessHours: BusinessHours;
  routingMode: 'manual' | 'round_robin' | 'least_busy';
  /** 客服接单后多久没首响就自动转走/退回队列（秒）；0 = 关闭 */
  autoTransferSec: number;
  isActive: boolean;
  channelBindings: SiteChannelBinding[];
  createdAt: string;
  updatedAt: string;
}

interface SiteRow {
  id: number;
  site_key: string;
  name: string;
  site_secret_enc: string;
  allowed_origins: string;
  context_webhook_url: string;
  widget_config_json: WidgetConfig | string | null;
  business_hours_json?: BusinessHours | string | null;
  routing_mode: 'manual' | 'round_robin' | 'least_busy';
  auto_transfer_sec?: number | null;
  is_active: number;
  created_at: string;
  updated_at: string;
}

interface SiteChannelRow {
  site_id: number;
  channel_id: number;
  notify_on_new: number;
  unread_timeout_sec: number;
  extra_config_json: Record<string, string> | string | null;
}

/** 0 = 关闭；上限 24 小时，避免误填把会话永远挂着 */
function clampAutoTransferSec(raw: number | undefined, fallback = 120): number {
  if (raw === undefined || raw === null || Number.isNaN(Number(raw))) return fallback;
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.min(n, 86400);
}

function maskSecret(secret: string): string {
  if (!secret) return '';
  if (secret.length <= 8) return '****';
  return `${secret.slice(0, 4)}****${secret.slice(-4)}`;
}

function parseWidgetConfig(raw: WidgetConfig | string | null): WidgetConfig {
  let parsed: Partial<WidgetConfig> = {};
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw) as Partial<WidgetConfig>;
    } catch {
      parsed = {};
    }
  } else if (raw && typeof raw === 'object') {
    parsed = raw;
  }
  const merged = { ...DEFAULT_WIDGET_CONFIG, ...parsed, displayRules: normalizeWidgetDisplayRules(parsed.displayRules) };
  return {
    ...merged,
    botEnabled: merged.botEnabled !== false,
    botName:
      typeof merged.botName === 'string'
        ? merged.botName.trim().slice(0, 40)
        : String(DEFAULT_WIDGET_CONFIG.botName ?? ''),
    botFallback:
      typeof merged.botFallback === 'string'
        ? merged.botFallback.trim().slice(0, 500)
        : String(DEFAULT_WIDGET_CONFIG.botFallback ?? ''),
    botAvatarUrl:
      typeof merged.botAvatarUrl === 'string'
        ? resolveBotAvatarUrl(merged.botAvatarUrl.trim().slice(0, 512))
        : DEFAULT_BOT_AVATAR_URL,
    agentAvatarSize: normalizeAvatarSize(merged.agentAvatarSize),
    botAvatarSize: normalizeAvatarSize(merged.botAvatarSize),
    productCardSize: normalizeProductCardSize(merged.productCardSize),
    productCardWidth: clampProductCardWidth(merged.productCardWidth),
    productCardImageRatio: normalizeProductImageRatio(merged.productCardImageRatio),
  };
}

function parseExtra(raw: Record<string, string> | string | null): Record<string, string> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Record<string, string>;
    } catch {
      return {};
    }
  }
  return raw;
}

function mapRow(row: SiteRow, bindings: SiteChannelBinding[]): SiteRecord {
  const secret = decryptSecret(row.site_secret_enc);
  return {
    id: row.id,
    siteKey: row.site_key,
    name: row.name,
    siteSecret: secret,
    siteSecretMasked: maskSecret(secret),
    allowedOrigins: row.allowed_origins
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean),
    contextWebhookUrl: row.context_webhook_url || '',
    widgetConfig: parseWidgetConfig(row.widget_config_json),
    businessHours: normalizeBusinessHours(row.business_hours_json ?? null),
    routingMode: row.routing_mode,
    autoTransferSec: Math.max(0, Number(row.auto_transfer_sec ?? 120) || 0),
    isActive: Boolean(row.is_active),
    channelBindings: bindings,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export async function listSites(): Promise<SiteRecord[]> {
  const [rows, bindRows] = await Promise.all([
    query<SiteRow>('SELECT * FROM lc_sites ORDER BY id ASC'),
    query<SiteChannelRow>('SELECT * FROM lc_site_channels'),
  ]);
  const bySite = new Map<number, SiteChannelBinding[]>();
  for (const b of bindRows) {
    const arr = bySite.get(b.site_id) ?? [];
    arr.push({
      channelId: b.channel_id,
      notifyOnNew: Boolean(b.notify_on_new),
      unreadTimeoutSec: b.unread_timeout_sec,
      extraConfig: parseExtra(b.extra_config_json),
    });
    bySite.set(b.site_id, arr);
  }
  return rows.map((r) => mapRow(r, bySite.get(r.id) ?? []));
}

export async function getSiteById(id: number): Promise<SiteRecord | null> {
  const row = await queryOne<SiteRow>('SELECT * FROM lc_sites WHERE id = ? LIMIT 1', [id]);
  if (!row) return null;
  const bindRows = await query<SiteChannelRow>('SELECT * FROM lc_site_channels WHERE site_id = ?', [id]);
  return mapRow(
    row,
    bindRows.map((b) => ({
      channelId: b.channel_id,
      notifyOnNew: Boolean(b.notify_on_new),
      unreadTimeoutSec: b.unread_timeout_sec,
      extraConfig: parseExtra(b.extra_config_json),
    })),
  );
}

export async function getSiteByKey(siteKey: string): Promise<SiteRecord | null> {
  const row = await queryOne<SiteRow>('SELECT * FROM lc_sites WHERE site_key = ? LIMIT 1', [siteKey.trim()]);
  if (!row) return null;
  const bindRows = await query<SiteChannelRow>('SELECT * FROM lc_site_channels WHERE site_id = ?', [row.id]);
  return mapRow(
    row,
    bindRows.map((b) => ({
      channelId: b.channel_id,
      notifyOnNew: Boolean(b.notify_on_new),
      unreadTimeoutSec: b.unread_timeout_sec,
      extraConfig: parseExtra(b.extra_config_json),
    })),
  );
}

export async function createSite(input: {
  siteKey: string;
  name: string;
  allowedOrigins?: string[];
  contextWebhookUrl?: string;
  widgetConfig?: Partial<WidgetConfig>;
  businessHours?: BusinessHours;
  routingMode?: 'manual' | 'round_robin' | 'least_busy';
  autoTransferSec?: number;
  channelBindings?: SiteChannelBinding[];
  siteSecret?: string;
}): Promise<SiteRecord> {
  const siteKey = input.siteKey.trim().toLowerCase();
  if (!/^[a-z0-9_-]{2,40}$/.test(siteKey)) {
    throw new Error('站点标识须为 2-40 位小写字母、数字、下划线或短横线');
  }
  const existing = await queryOne<{ id: number }>('SELECT id FROM lc_sites WHERE site_key = ? LIMIT 1', [siteKey]);
  if (existing) throw new Error('站点标识已存在');

  const secret = input.siteSecret?.trim() || `wcs_${randomHex(24)}`;
  const widgetConfig: WidgetConfig = {
    ...DEFAULT_WIDGET_CONFIG,
    ticketPrefix: siteKey.slice(0, 4).toUpperCase().replace(/[^A-Z0-9]/g, '') || 'WC',
    ...(input.widgetConfig ?? {}),
  };

  const res = await execute(
    `INSERT INTO lc_sites (site_key, name, site_secret_enc, allowed_origins, context_webhook_url, widget_config_json, business_hours_json, routing_mode, auto_transfer_sec)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      siteKey,
      input.name.trim() || siteKey,
      encryptSecret(secret),
      (input.allowedOrigins ?? ['*']).join('\n'),
      (input.contextWebhookUrl ?? '').trim(),
      JSON.stringify(widgetConfig),
      JSON.stringify(normalizeBusinessHours(input.businessHours ?? null)),
      input.routingMode ?? 'manual',
      clampAutoTransferSec(input.autoTransferSec),
    ],
  );
  if (input.channelBindings) {
    await replaceSiteChannels(res.insertId, input.channelBindings);
  }
  const created = await getSiteById(res.insertId);
  if (!created) throw new Error('创建站点失败');
  return created;
}

export async function updateSite(
  id: number,
  input: {
    name?: string;
    allowedOrigins?: string[];
    contextWebhookUrl?: string;
    widgetConfig?: Partial<WidgetConfig>;
    businessHours?: BusinessHours;
    routingMode?: 'manual' | 'round_robin' | 'least_busy';
    autoTransferSec?: number;
    isActive?: boolean;
    rotateSecret?: boolean;
    channelBindings?: SiteChannelBinding[];
  },
): Promise<SiteRecord> {
  const current = await getSiteById(id);
  if (!current) throw new Error('站点不存在');

  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (input.name !== undefined) {
    sets.push('name = ?');
    params.push(input.name.trim());
  }
  if (input.allowedOrigins !== undefined) {
    sets.push('allowed_origins = ?');
    params.push(input.allowedOrigins.join('\n'));
  }
  if (input.contextWebhookUrl !== undefined) {
    sets.push('context_webhook_url = ?');
    params.push(input.contextWebhookUrl.trim());
  }
  if (input.widgetConfig !== undefined) {
    sets.push('widget_config_json = ?');
    params.push(JSON.stringify({ ...current.widgetConfig, ...input.widgetConfig }));
  }
  if (input.businessHours !== undefined) {
    sets.push('business_hours_json = ?');
    params.push(JSON.stringify(normalizeBusinessHours(input.businessHours)));
  }
  if (input.routingMode !== undefined) {
    sets.push('routing_mode = ?');
    params.push(input.routingMode);
  }
  if (input.autoTransferSec !== undefined) {
    sets.push('auto_transfer_sec = ?');
    params.push(clampAutoTransferSec(input.autoTransferSec));
  }
  if (input.isActive !== undefined) {
    sets.push('is_active = ?');
    params.push(input.isActive ? 1 : 0);
  }
  if (input.rotateSecret) {
    sets.push('site_secret_enc = ?');
    params.push(encryptSecret(`wcs_${randomHex(24)}`));
  }
  if (sets.length > 0) {
    params.push(id);
    await execute(`UPDATE lc_sites SET ${sets.join(', ')} WHERE id = ?`, params);
  }
  if (input.channelBindings !== undefined) {
    await replaceSiteChannels(id, input.channelBindings);
  }
  const updated = await getSiteById(id);
  if (!updated) throw new Error('站点不存在');
  return updated;
}

export async function replaceSiteChannels(siteId: number, bindings: SiteChannelBinding[]): Promise<void> {
  await execute('DELETE FROM lc_site_channels WHERE site_id = ?', [siteId]);
  for (const b of bindings) {
    await execute(
      `INSERT INTO lc_site_channels (site_id, channel_id, notify_on_new, unread_timeout_sec, extra_config_json)
       VALUES (?, ?, ?, ?, ?)`,
      [siteId, b.channelId, b.notifyOnNew ? 1 : 0, b.unreadTimeoutSec ?? 30, JSON.stringify(b.extraConfig ?? {})],
    );
  }
}

export async function deleteSite(id: number): Promise<void> {
  await execute('DELETE FROM lc_sites WHERE id = ?', [id]);
}

export function sanitizeSiteForAdmin(site: SiteRecord, revealSecret = false) {
  return {
    id: site.id,
    siteKey: site.siteKey,
    name: site.name,
    siteSecret: revealSecret ? site.siteSecret : undefined,
    siteSecretMasked: site.siteSecretMasked,
    allowedOrigins: site.allowedOrigins,
    contextWebhookUrl: site.contextWebhookUrl,
    widgetConfig: site.widgetConfig,
    businessHours: site.businessHours,
    routingMode: site.routingMode,
    autoTransferSec: site.autoTransferSec,
    isActive: site.isActive,
    channelBindings: site.channelBindings,
    createdAt: site.createdAt,
    updatedAt: site.updatedAt,
  };
}
