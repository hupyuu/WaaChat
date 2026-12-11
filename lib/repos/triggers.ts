import { execute, query, queryOne } from '../db';

/**
 * 自动问候与触发器（V1.5 批次 2）
 *
 * 三种触发时机：
 *   load  进站后延迟 delay_sec 秒展示（所有页面）
 *   page  仅当页面地址命中 page_match 时，延迟 delay_sec 秒展示
 *   exit  访客鼠标移向浏览器顶部（离开意图）时展示
 *
 * 幂等：
 *   once_per_visitor = 1 → fire_key = v:<visitorId>（同一访客永远只触发一次）
 *   once_per_visitor = 0 → fire_key = s:<sessionKey>（每个浏览会话触发一次）
 *   真正「是否展示」由 claimTriggerFire() 的 INSERT IGNORE 原子判定，
 *   多标签页同时命中也只会有一条成功。
 */
export type TriggerEvent = 'load' | 'page' | 'exit';

export interface TriggerRule {
  id: number;
  siteId: number;
  siteKey: string;
  siteName: string;
  name: string;
  event: TriggerEvent;
  delaySec: number;
  pageMatch: string;
  message: string;
  agentName: string;
  autoOpen: boolean;
  oncePerVisitor: boolean;
  enabled: boolean;
  sortOrder: number;
  createdAt: string;
  updatedAt: string;
}

interface TriggerRow {
  id: number;
  site_id: number;
  site_key?: string;
  site_name?: string;
  name: string;
  event_type: TriggerEvent;
  delay_sec: number;
  page_match: string;
  message: string;
  agent_name: string;
  auto_open: number;
  once_per_visitor: number;
  enabled: number;
  sort_order: number;
  created_at: string;
  updated_at: string;
}

const SELECT_BASE = `
  SELECT t.*, s.site_key, s.name AS site_name
  FROM lc_triggers t
  JOIN lc_sites s ON s.id = t.site_id
`;

function mapRow(r: TriggerRow): TriggerRule {
  return {
    id: r.id,
    siteId: r.site_id,
    siteKey: r.site_key || '',
    siteName: r.site_name || '',
    name: r.name,
    event: r.event_type,
    delaySec: Number(r.delay_sec) || 0,
    pageMatch: r.page_match || '',
    message: r.message,
    agentName: r.agent_name || '',
    autoOpen: Boolean(r.auto_open),
    oncePerVisitor: Boolean(r.once_per_visitor),
    enabled: Boolean(r.enabled),
    sortOrder: Number(r.sort_order) || 0,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export async function listTriggers(siteId?: number): Promise<TriggerRule[]> {
  const rows = siteId
    ? await query<TriggerRow>(`${SELECT_BASE} WHERE t.site_id = ? ORDER BY t.sort_order ASC, t.id ASC`, [siteId])
    : await query<TriggerRow>(`${SELECT_BASE} ORDER BY t.site_id ASC, t.sort_order ASC, t.id ASC`);
  return rows.map(mapRow);
}

export async function getTriggerById(id: number): Promise<TriggerRule | null> {
  const row = await queryOne<TriggerRow>(`${SELECT_BASE} WHERE t.id = ? LIMIT 1`, [id]);
  return row ? mapRow(row) : null;
}

export interface TriggerInput {
  siteId: number;
  name?: string;
  event?: TriggerEvent;
  delaySec?: number;
  pageMatch?: string;
  message: string;
  agentName?: string;
  autoOpen?: boolean;
  oncePerVisitor?: boolean;
  enabled?: boolean;
  sortOrder?: number;
}

function normalize(input: TriggerInput): Required<Omit<TriggerInput, 'siteId'>> & { siteId: number } {
  const event: TriggerEvent = input.event === 'page' || input.event === 'exit' ? input.event : 'load';
  const message = (input.message || '').trim().slice(0, 1000);
  if (!message) throw new Error('问候语不能为空');
  const pageMatch = (input.pageMatch || '').trim().slice(0, 255);
  if (event === 'page' && !pageMatch) throw new Error('「指定页面」触发必须填写页面匹配规则');
  const delaySec = Math.max(0, Math.min(600, Math.round(Number(input.delaySec ?? 3) || 0)));
  return {
    siteId: input.siteId,
    name: (input.name || '').trim().slice(0, 120) || '自动问候',
    event,
    delaySec,
    pageMatch,
    message,
    agentName: (input.agentName || '').trim().slice(0, 64),
    autoOpen: Boolean(input.autoOpen),
    oncePerVisitor: input.oncePerVisitor === undefined ? true : Boolean(input.oncePerVisitor),
    enabled: input.enabled === undefined ? true : Boolean(input.enabled),
    sortOrder: Math.round(Number(input.sortOrder ?? 0) || 0),
  };
}

export async function createTrigger(input: TriggerInput): Promise<TriggerRule> {
  const v = normalize(input);
  const res = await execute(
    `INSERT INTO lc_triggers
       (site_id, name, event_type, delay_sec, page_match, message, agent_name, auto_open, once_per_visitor, enabled, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      v.siteId,
      v.name,
      v.event,
      v.delaySec,
      v.pageMatch,
      v.message,
      v.agentName,
      v.autoOpen ? 1 : 0,
      v.oncePerVisitor ? 1 : 0,
      v.enabled ? 1 : 0,
      v.sortOrder,
    ],
  );
  const created = await getTriggerById(res.insertId);
  if (!created) throw new Error('创建失败');
  return created;
}

export async function updateTrigger(id: number, patch: Partial<TriggerInput>): Promise<TriggerRule> {
  const current = await getTriggerById(id);
  if (!current) throw new Error('触发器不存在');
  const v = normalize({
    siteId: patch.siteId ?? current.siteId,
    name: patch.name ?? current.name,
    event: patch.event ?? current.event,
    delaySec: patch.delaySec ?? current.delaySec,
    pageMatch: patch.pageMatch ?? current.pageMatch,
    message: patch.message ?? current.message,
    agentName: patch.agentName ?? current.agentName,
    autoOpen: patch.autoOpen ?? current.autoOpen,
    oncePerVisitor: patch.oncePerVisitor ?? current.oncePerVisitor,
    enabled: patch.enabled ?? current.enabled,
    sortOrder: patch.sortOrder ?? current.sortOrder,
  });
  await execute(
    `UPDATE lc_triggers
        SET site_id = ?, name = ?, event_type = ?, delay_sec = ?, page_match = ?, message = ?,
            agent_name = ?, auto_open = ?, once_per_visitor = ?, enabled = ?, sort_order = ?
      WHERE id = ?`,
    [
      v.siteId,
      v.name,
      v.event,
      v.delaySec,
      v.pageMatch,
      v.message,
      v.agentName,
      v.autoOpen ? 1 : 0,
      v.oncePerVisitor ? 1 : 0,
      v.enabled ? 1 : 0,
      v.sortOrder,
      id,
    ],
  );
  const updated = await getTriggerById(id);
  if (!updated) throw new Error('更新失败');
  return updated;
}

export async function deleteTrigger(id: number): Promise<void> {
  await execute('DELETE FROM lc_triggers WHERE id = ?', [id]);
}

/** 页面匹配：多行/逗号分隔的通配模式（* 匹配任意字符），对 pathname 与完整 URL 同时匹配 */
export function matchesPage(rule: TriggerRule, pageUrl: string): boolean {
  const patterns = rule.pageMatch
    .split(/[\n,]/)
    .map((s) => s.trim())
    .filter(Boolean);
  if (patterns.length === 0) return true;
  if (!pageUrl) return false;
  let path = pageUrl;
  let href = pageUrl;
  try {
    const u = new URL(pageUrl);
    path = u.pathname;
    href = u.href;
  } catch {
    /* 相对地址：直接按原样匹配 */
  }
  return patterns.some((p) => {
    const re = new RegExp(
      '^' +
        p
          .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
          .replace(/\*/g, '.*') +
        '$',
      'i',
    );
    return re.test(path) || re.test(href);
  });
}

export function fireKeyOf(rule: TriggerRule, visitorId: number, sessionKey: string): string {
  if (rule.oncePerVisitor) return `v:${visitorId}`;
  return `s:${sessionKey || 'default'}`;
}

export interface EligibleContext {
  siteId: number;
  visitorId: number;
  sessionKey: string;
  pageUrl: string;
}

/**
 * 列出当前访客在当前页面上「还没触发过」的规则。
 * 已有进行中会话的访客不再问候（避免打扰正在聊天的客户）。
 */
export async function listEligibleTriggers(ctx: EligibleContext): Promise<TriggerRule[]> {
  const open = await queryOne<{ id: number }>(
    `SELECT id FROM lc_conversations
      WHERE visitor_id = ? AND status IN ('queued','active','offline')
      LIMIT 1`,
    [ctx.visitorId],
  );
  if (open) return [];

  const [rules, fired] = await Promise.all([
    query<TriggerRow>(
      `${SELECT_BASE} WHERE t.site_id = ? AND t.enabled = 1 ORDER BY t.sort_order ASC, t.id ASC`,
      [ctx.siteId],
    ),
    query<{ trigger_id: number; fire_key: string }>(
      'SELECT trigger_id, fire_key FROM lc_trigger_fires WHERE visitor_id = ?',
      [ctx.visitorId],
    ),
  ]);

  const firedSet = new Set(fired.map((f) => `${f.trigger_id}|${f.fire_key}`));
  const result: TriggerRule[] = [];
  for (const row of rules) {
    const rule = mapRow(row);
    if (rule.event === 'page' && !matchesPage(rule, ctx.pageUrl)) continue;
    if (firedSet.has(`${rule.id}|${fireKeyOf(rule, ctx.visitorId, ctx.sessionKey)}`)) continue;
    result.push(rule);
  }
  return result;
}

/** 原子认领一次触发：返回 true 表示本次由当前请求展示（多标签页/重复请求只会有一个 true） */
export async function claimTriggerFire(
  rule: TriggerRule,
  visitorId: number,
  sessionKey: string,
): Promise<boolean> {
  const res = await execute(
    'INSERT IGNORE INTO lc_trigger_fires (trigger_id, visitor_id, fire_key) VALUES (?, ?, ?)',
    [rule.id, visitorId, fireKeyOf(rule, visitorId, sessionKey)],
  );
  return res.affectedRows > 0;
}
