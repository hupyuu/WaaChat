import { query } from '../db';

/**
 * V1.5 · 批次 6：历史全文检索
 * ------------------------------------------------------------
 * 目标：客服能「按内容找回一段对话」，而不仅仅是按工单号 / 访客名过滤。
 *
 * 设计约束（都是踩过的坑）：
 *  - ⚠️ **必须带时间范围**：`lc_messages.content` 没有索引，不限范围就是全表扫；
 *    默认最近 90 天，最大 366 天（与报表一致）。
 *  - ⚠️ **撤回的消息不参与检索**：撤回后原文仍留在库里（审计用），
 *    检索把原文翻出来等于把撤回功能废掉。
 *  - ⚠️ **内部备注**默认参与检索（只有客服能调这个接口），UI 上要打「内部」角标。
 *  - 结果先按「消息行」限量（MAX_MESSAGE_ROWS），再按会话聚合，
 *    每个会话最多保留 MAX_MATCHES_PER_CONV 条命中片段。
 *  - 时间判断全部走 MySQL 时钟（NOW()/CURDATE()），不要用 Node 的 Date。
 */

export const SEARCH_DEFAULT_DAYS = 90;
export const SEARCH_MAX_DAYS = 366;
const MAX_MESSAGE_ROWS = 400;
const MAX_MATCHES_PER_CONV = 3;
const MAX_CONVERSATION_MATCHES = 20;
const MAX_LIMIT = 100;
const DEFAULT_LIMIT = 30;
const MAX_QUERY_LEN = 64;
const MIN_QUERY_LEN = 2;
const SNIPPET_BEFORE = 24;
const SNIPPET_AFTER = 36;

export const SEARCH_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const DATE_RE = SEARCH_DATE_RE;

/**
 * 真实存在的日历日期：格式对 + 能被解析 + 解析回来还是同一天。
 * `2026-13-45` / `2026-02-30` 这种「格式对但不存在」的日期必须在这里拦掉，
 * 否则会拼进 SQL 的时间字面量里（MySQL 只会给个 warning，结果静默为空）。
 */
export function isSearchDate(raw: string): boolean {
  if (!DATE_RE.test(raw)) return false;
  const t = Date.parse(`${raw}T00:00:00Z`);
  if (Number.isNaN(t)) return false;
  return new Date(t).toISOString().slice(0, 10) === raw;
}

export type SearchStatus = 'all' | 'open' | 'queued' | 'active' | 'resolved' | 'offline';
export type SearchAssigned = 'all' | 'mine' | 'unassigned';

export interface SearchMatch {
  messageId: number;
  senderType: 'visitor' | 'agent' | 'system' | 'bot';
  senderName: string;
  isInternalNote: boolean;
  snippet: string;
  createdAt: string;
}

export interface SearchResult {
  conversationId: number;
  ticketNo: string;
  siteId: number;
  siteName: string;
  siteColor: string;
  status: 'queued' | 'active' | 'resolved' | 'offline' | 'bot';
  visitorId: number;
  visitorName: string;
  visitorEmail: string;
  assignedAgentName: string | null;
  lastMessagePreview: string;
  lastMessageAt: string;
  createdAt: string;
  matchType: 'message' | 'conversation';
  matchCount: number;
  matches: SearchMatch[];
}

export interface SearchResponse {
  query: string;
  total: number;
  truncated: boolean;
  from: string;
  to: string;
  results: SearchResult[];
}

export interface SearchInput {
  query: string;
  siteId?: number;
  status?: SearchStatus;
  assigned?: SearchAssigned;
  agentId?: number;
  from?: string | null;
  to?: string | null;
  includeInternal?: boolean;
  limit?: number;
}

function shiftDate(date: string, deltaDays: number): string {
  const t = Date.parse(`${date}T00:00:00Z`);
  return new Date(t + deltaDays * 86_400_000).toISOString().slice(0, 10);
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** 归一化搜索时间窗：默认最近 90 天，最大 366 天；from/to 颠倒自动对调 */
export async function normalizeSearchRange(
  from?: string | null,
  to?: string | null,
): Promise<{ from: string; to: string; fromTs: string; toTs: string; days: number }> {
  const rows = await query<{ today: string }>('SELECT CURDATE() AS today');
  const today = String(rows[0]?.today ?? '').slice(0, 10) || new Date().toISOString().slice(0, 10);

  let toDay = to && isSearchDate(to) ? to : today;
  let fromDay = from && isSearchDate(from) ? from : shiftDate(toDay, -(SEARCH_DEFAULT_DAYS - 1));
  if (fromDay > toDay) [fromDay, toDay] = [toDay, fromDay];

  let days = daysBetween(fromDay, toDay);
  if (days > SEARCH_MAX_DAYS) {
    fromDay = shiftDate(toDay, -(SEARCH_MAX_DAYS - 1));
    days = SEARCH_MAX_DAYS;
  }
  return { from: fromDay, to: toDay, fromTs: `${fromDay} 00:00:00`, toTs: `${toDay} 23:59:59`, days };
}

export function normalizeSearchQuery(raw: string | null | undefined): string {
  return (raw ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_LEN);
}

export function isSearchQueryTooShort(q: string): boolean {
  return q.length < MIN_QUERY_LEN;
}

/** LIKE 通配符转义（配合 SQL 里的 ESCAPE '\\'） */
function likePattern(q: string): string {
  return `%${q.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

function makeSnippet(content: string, keyword: string): string {
  const idx = content.toLowerCase().indexOf(keyword.toLowerCase());
  if (idx < 0) return content.slice(0, SNIPPET_BEFORE + SNIPPET_AFTER);
  const start = Math.max(0, idx - SNIPPET_BEFORE);
  const end = Math.min(content.length, idx + keyword.length + SNIPPET_AFTER);
  return `${start > 0 ? '…' : ''}${content.slice(start, end)}${end < content.length ? '…' : ''}`;
}

function buildFilters(input: SearchInput, params: (string | number)[]): string {
  const clauses: string[] = [];
  if (input.siteId) {
    clauses.push('c.site_id = ?');
    params.push(input.siteId);
  }
  if (input.status && input.status !== 'all') {
    if (input.status === 'open') {
      clauses.push("c.status IN ('queued','active','offline')");
    } else {
      clauses.push('c.status = ?');
      params.push(input.status);
    }
  }
  if (input.assigned === 'mine' && input.agentId) {
    clauses.push(
      '(c.assigned_agent_id = ? OR EXISTS (SELECT 1 FROM lc_conversation_participants p WHERE p.conversation_id = c.id AND p.agent_id = ?))',
    );
    params.push(input.agentId, input.agentId);
  } else if (input.assigned === 'unassigned') {
    clauses.push('c.assigned_agent_id IS NULL');
  }
  return clauses.length ? ` AND ${clauses.join(' AND ')}` : '';
}

interface MessageHitRow {
  id: number;
  conversation_id: number;
  sender_type: 'visitor' | 'agent' | 'system' | 'bot';
  sender_name: string;
  is_internal_note: number;
  content: string;
  created_at: string;
}

interface ConvMetaRow {
  id: number;
  ticket_no: string;
  site_id: number;
  status: 'queued' | 'active' | 'resolved' | 'offline' | 'bot';
  created_at: string;
  last_message_at: string;
  last_message_preview: string;
  site_name: string;
  widget_config_json: unknown;
  visitor_id: number;
  visitor_name: string;
  visitor_email: string;
  agent_name: string | null;
}

function parseColor(raw: unknown): string {
  if (!raw) return '#2563eb';
  try {
    const obj = (typeof raw === 'string' ? JSON.parse(raw) : raw) as { primaryColor?: string };
    return obj.primaryColor || '#2563eb';
  } catch {
    return '#2563eb';
  }
}

export async function searchHistory(input: SearchInput): Promise<SearchResponse> {
  const q = normalizeSearchQuery(input.query);
  if (!q) return { query: q, total: 0, truncated: false, from: '', to: '', results: [] };

  const range = await normalizeSearchRange(input.from, input.to);
  const includeInternal = input.includeInternal !== false;
  const limit = Math.min(Math.max(input.limit ?? DEFAULT_LIMIT, 1), MAX_LIMIT);

  // ① 消息正文命中（按消息倒序，保证先聚合到「最近命中」的会话）
  const msgParams: (string | number)[] = [likePattern(q), range.fromTs, range.toTs];
  const filterSql = buildFilters(input, msgParams);
  const messageRows = await query<MessageHitRow>(
    `SELECT m.id, m.conversation_id, m.sender_type, m.sender_name, m.is_internal_note, m.content, m.created_at
       FROM lc_messages m
       JOIN lc_conversations c ON c.id = m.conversation_id
      WHERE m.content LIKE ? ESCAPE '\\\\'
        AND m.recalled_at IS NULL
        AND m.created_at >= ? AND m.created_at <= ?
        ${includeInternal ? '' : 'AND m.is_internal_note = 0'}${filterSql}
      ORDER BY m.id DESC
      LIMIT ${MAX_MESSAGE_ROWS}`,
    msgParams,
  );

  const byConv = new Map<number, { count: number; newest: string; matches: SearchMatch[] }>();
  for (const m of messageRows) {
    const bucket = byConv.get(m.conversation_id) ?? { count: 0, newest: m.created_at, matches: [] };
    bucket.count += 1;
    if (bucket.matches.length < MAX_MATCHES_PER_CONV) {
      bucket.matches.push({
        messageId: m.id,
        senderType: m.sender_type,
        senderName: m.sender_name,
        isInternalNote: Boolean(m.is_internal_note),
        snippet: makeSnippet(m.content ?? '', q),
        createdAt: m.created_at,
      });
    }
    byConv.set(m.conversation_id, bucket);
  }

  const messageConvIds = [...byConv.entries()]
    .sort((a, b) => (a[1].newest < b[1].newest ? 1 : a[1].newest > b[1].newest ? -1 : b[0] - a[0]))
    .map(([id]) => id);

  // ② 会话本身命中（工单号 / 访客姓名 / 邮箱 / 手机）
  const convParams: (string | number)[] = [];
  const pattern = likePattern(q);
  convParams.push(pattern, pattern, pattern, pattern, range.fromTs, range.toTs);
  const convFilter = buildFilters(input, convParams);
  const convRows = await query<{ id: number }>(
    `SELECT c.id
       FROM lc_conversations c
       JOIN lc_visitors v ON v.id = c.visitor_id
      WHERE (c.ticket_no LIKE ? ESCAPE '\\\\' OR v.name LIKE ? ESCAPE '\\\\'
             OR v.email LIKE ? ESCAPE '\\\\' OR v.phone LIKE ? ESCAPE '\\\\')
        AND c.created_at >= ? AND c.created_at <= ?${convFilter}
      ORDER BY c.last_message_at DESC, c.id DESC
      LIMIT ${MAX_CONVERSATION_MATCHES}`,
    convParams,
  );

  const conversationOnlyIds = convRows.map((r) => r.id).filter((id) => !byConv.has(id));

  const truncated = messageRows.length >= MAX_MESSAGE_ROWS;
  const orderedIds = [...messageConvIds, ...conversationOnlyIds].slice(0, limit);
  if (orderedIds.length === 0) {
    return { query: q, total: 0, truncated, from: range.from, to: range.to, results: [] };
  }

  const metaRows = await query<ConvMetaRow>(
    `SELECT c.id, c.ticket_no, c.site_id, c.status, c.created_at, c.last_message_at, c.last_message_preview,
            s.name AS site_name, s.widget_config_json,
            v.id AS visitor_id, v.name AS visitor_name, v.email AS visitor_email,
            a.display_name AS agent_name
       FROM lc_conversations c
       JOIN lc_sites s ON s.id = c.site_id
       JOIN lc_visitors v ON v.id = c.visitor_id
       LEFT JOIN lc_agents a ON a.id = c.assigned_agent_id
      WHERE c.id IN (${orderedIds.map(() => '?').join(',')})`,
    orderedIds,
  );
  const metaById = new Map(metaRows.map((r) => [r.id, r]));

  const results: SearchResult[] = [];
  for (const id of orderedIds) {
    const meta = metaById.get(id);
    if (!meta) continue;
    const bucket = byConv.get(id);
    results.push({
      conversationId: id,
      ticketNo: meta.ticket_no,
      siteId: meta.site_id,
      siteName: meta.site_name,
      siteColor: parseColor(meta.widget_config_json),
      status: meta.status,
      visitorId: meta.visitor_id,
      visitorName: meta.visitor_name,
      visitorEmail: meta.visitor_email,
      assignedAgentName: meta.agent_name,
      lastMessagePreview: meta.last_message_preview,
      lastMessageAt: meta.last_message_at,
      createdAt: meta.created_at,
      matchType: bucket ? 'message' : 'conversation',
      matchCount: bucket ? bucket.count : 0,
      matches: bucket ? bucket.matches : [],
    });
  }

  return {
    query: q,
    total: messageConvIds.length + conversationOnlyIds.length,
    truncated: truncated || messageConvIds.length + conversationOnlyIds.length > limit,
    from: range.from,
    to: range.to,
    results,
  };
}
