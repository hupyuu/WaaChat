import { query, type DbParam } from '@/lib/db';

/**
 * 数据报表中心（V1.5 批次 4）
 * ------------------------------------------------------------
 * 全部指标都从**已落库的时间戳**聚合，不做浏览器端的时间运算：
 *  - `lc_conversations.created_at`      会话创建（进入排队）
 *  - `lc_conversations.queued_at`       重新排队时间（批次 3 迁移列）
 *  - `lc_conversations.assigned_at`     首次接入时间（接单 / 自动分配 / 转接都会刷新）
 *  - `lc_conversations.first_response_at` 客服**第一条**回复（COALESCE 保护，只记第一次）
 *  - `lc_conversations.resolved_at`     标记已解决
 *  - `lc_conversations.csat_score`      满意度 1~5
 *
 * ⚠️ 时区：MySQL 容器是 `+08:00`（`NOW()` / `CURDATE()` 都是东八区），
 * 应用容器是 UTC —— 所以「今天 / 近 7 天」这类默认区间**一律用 MySQL 的 CURDATE() 推**，
 * 不要用 Node 的 `new Date()`（会差 8 小时）。
 */

export interface ReportRange {
  siteId: number | null;
  /** YYYY-MM-DD（含） */
  from: string;
  /** YYYY-MM-DD（含） */
  to: string;
  /** 首响达标阈值（秒），默认 60 */
  slaSec: number;
  fromTs: string;
  toTs: string;
  days: number;
}

export interface ReportKpi {
  conversations: number;
  resolvedInRange: number;
  resolvedOfCreated: number;
  resolutionRate: number;
  openNow: number;
  visitors: number;
  newVisitors: number;
  visitorMessages: number;
  agentMessages: number;
  responded: number;
  firstResponseRate: number;
  avgFirstResponseSec: number | null;
  withinSla: number;
  slaRate: number;
  avgWaitSec: number | null;
  avgResolutionSec: number | null;
  csatResponses: number;
  csatAvg: number | null;
  csatRate: number;
  csatDistribution: number[];
}

export interface ReportTrendPoint {
  date: string;
  conversations: number;
  resolved: number;
  messages: number;
  avgFirstResponseSec: number | null;
  csatAvg: number | null;
}

export interface AgentReportRow {
  agentId: number;
  displayName: string;
  role: string;
  isActive: boolean;
  conversations: number;
  resolved: number;
  resolutionRate: number;
  avgFirstResponseSec: number | null;
  avgResolutionSec: number | null;
  replies: number;
  csatResponses: number;
  csatAvg: number | null;
}

export interface SalesReportSummary {
  goalsCount: number;
  assistedCount: number;
  totalRevenue: number;
  assistedRevenue: number;
  avgOrderValue: number;
  recentGoals: Array<{
    id: number;
    goalName: string;
    orderId: string;
    amount: number;
    currency: string;
    visitorName: string;
    agentName: string | null;
    conversationId: number | null;
    createdAt: string;
  }>;
}

export interface ReportOverview {
  range: ReportRange;
  kpi: ReportKpi;
  trend: ReportTrendPoint[];
  agents: AgentReportRow[];
  sources: Array<{ source: string; messages: number }>;
  tags: Array<{ tagId: number; name: string; color: string; conversations: number }>;
  hours: Array<{ hour: number; conversations: number }>;
  sites: Array<{ siteId: number; siteKey: string; name: string; conversations: number; resolved: number }>;
  csatComments: Array<{
    conversationId: number;
    ticketNo: string;
    score: number;
    comment: string;
    visitorName: string;
    createdAt: string;
  }>;
  sales: SalesReportSummary;
}

export interface ConversationReportRow {
  id: number;
  ticketNo: string;
  siteKey: string;
  siteName: string;
  visitorName: string;
  visitorEmail: string;
  visitorPhone: string;
  status: string;
  agentName: string;
  createdAt: string;
  firstResponseAt: string | null;
  resolvedAt: string | null;
  firstResponseSec: number | null;
  resolutionSec: number | null;
  csatScore: number | null;
  csatComment: string;
  visitorMessages: number;
  agentMessages: number;
  tags: string;
}

const MAX_DAYS = 366;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 首响时长 = 访客第一条消息 → 客服第一条回复（访客没发过消息时为 NULL） */
const FRT = `TIMESTAMPDIFF(SECOND, (SELECT MIN(m.created_at) FROM lc_messages m
             WHERE m.conversation_id = c.id AND m.sender_type = 'visitor'), c.first_response_at)`;
const RESOLUTION = `TIMESTAMPDIFF(SECOND, c.created_at, c.resolved_at)`;
const WAIT = `TIMESTAMPDIFF(SECOND, c.queued_at, c.assigned_at)`;

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function numOrNull(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function dateStr(v: unknown): string {
  if (typeof v === 'string') return v.slice(0, 10);
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v ?? '').slice(0, 10);
}

function shiftDate(date: string, deltaDays: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + deltaDays);
  return d.toISOString().slice(0, 10);
}

function round1(v: number | null): number | null {
  return v === null ? null : Math.round(v * 10) / 10;
}

function siteFilter(range: ReportRange, alias = 'c'): string {
  return range.siteId ? ` AND ${alias}.site_id = ?` : '';
}

function siteParams(range: ReportRange): DbParam[] {
  return range.siteId ? [range.siteId] : [];
}

/** 归一化区间：缺省用 MySQL 的 CURDATE() 推「近 7 天」，最长 366 天 */
export async function normalizeReportRange(input: {
  siteId?: number | null;
  from?: string | null;
  to?: string | null;
  slaSec?: number | null;
}): Promise<ReportRange> {
  const rows = await query<{ today: string }>('SELECT CURDATE() AS today');
  const today = dateStr(rows[0]?.today ?? new Date().toISOString());

  let to = input.to && DATE_RE.test(input.to) ? input.to : today;
  let from = input.from && DATE_RE.test(input.from) ? input.from : shiftDate(to, -6);
  if (from > to) [from, to] = [to, from];

  let days = Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86400000) + 1;
  if (days > MAX_DAYS) {
    from = shiftDate(to, -(MAX_DAYS - 1));
    days = MAX_DAYS;
  }

  const rawSite = Number(input.siteId ?? 0);
  const siteId = Number.isFinite(rawSite) && rawSite > 0 ? Math.floor(rawSite) : null;
  const rawSla = Number(input.slaSec ?? 60);
  const slaSec = Math.min(Math.max(Number.isFinite(rawSla) && rawSla > 0 ? Math.floor(rawSla) : 60, 1), 86400);

  return {
    siteId,
    from,
    to,
    slaSec,
    fromTs: `${from} 00:00:00`,
    toTs: `${to} 23:59:59`,
    days,
  };
}

export async function getReportOverview(range: ReportRange): Promise<ReportOverview> {
  const rangeParams: DbParam[] = [range.fromTs, range.toTs];
  const convRange = rangeParams.concat(siteParams(range));

  const [
    kpiRows,
    resolvedRows,
    openRows,
    visitorRows,
    msgRows,
    csatRows,
    trendRows,
    msgTrendRows,
    agentRows,
    replyRows,
    sourceRows,
    tagRows,
    hourRows,
    siteRows,
    commentRows,
  ] = await Promise.all([
    query<Record<string, unknown>>(
      `SELECT COUNT(*) AS conversations,
              SUM(c.status = 'resolved') AS resolved_of_created,
              COUNT(DISTINCT c.visitor_id) AS visitors,
              SUM(CASE WHEN c.first_response_at IS NOT NULL AND ${FRT} IS NOT NULL THEN 1 ELSE 0 END) AS responded,
              AVG(CASE WHEN c.first_response_at IS NOT NULL THEN ${FRT} END) AS avg_frt,
              SUM(CASE WHEN c.first_response_at IS NOT NULL AND ${FRT} <= ? THEN 1 ELSE 0 END) AS within_sla,
              AVG(CASE WHEN c.queued_at IS NOT NULL AND c.assigned_at IS NOT NULL THEN ${WAIT} END) AS avg_wait,
              AVG(CASE WHEN c.resolved_at IS NOT NULL THEN ${RESOLUTION} END) AS avg_resolution,
              COUNT(c.csat_score) AS csat_n,
              AVG(c.csat_score) AS csat_avg
         FROM lc_conversations c
        WHERE c.created_at >= ? AND c.created_at <= ? AND c.status <> 'bot'${siteFilter(range)}`,
      [range.slaSec, ...convRange],
    ),
    query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM lc_conversations c
        WHERE c.resolved_at >= ? AND c.resolved_at <= ? AND c.status <> 'bot'${siteFilter(range)}`,
      convRange,
    ),
    query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM lc_conversations c
        WHERE c.status IN ('queued','active','offline')${siteFilter(range)}`,
      siteParams(range),
    ),
    query<{ n: number }>(
      `SELECT COUNT(*) AS n FROM lc_visitors v
        WHERE v.created_at >= ? AND v.created_at <= ?${range.siteId ? ' AND v.site_id = ?' : ''}`,
      convRange,
    ),
    query<{ sender_type: string; n: number }>(
      `SELECT m.sender_type, COUNT(*) AS n
         FROM lc_messages m
         JOIN lc_conversations c ON c.id = m.conversation_id
        WHERE m.created_at >= ? AND m.created_at <= ?
          AND m.is_internal_note = 0
          AND m.sender_type IN ('visitor','agent')
          AND c.status <> 'bot'${siteFilter(range)}
        GROUP BY m.sender_type`,
      convRange,
    ),
    query<{ s: number; n: number }>(
      `SELECT c.csat_score AS s, COUNT(*) AS n
         FROM lc_conversations c
        WHERE c.created_at >= ? AND c.created_at <= ?
          AND c.csat_score IS NOT NULL
          AND c.status <> 'bot'${siteFilter(range)}
        GROUP BY c.csat_score`,
      convRange,
    ),
    query<Record<string, unknown>>(
      `SELECT DATE(c.created_at) AS d,
              COUNT(*) AS conversations,
              SUM(c.status = 'resolved') AS resolved,
              AVG(CASE WHEN c.first_response_at IS NOT NULL THEN ${FRT} END) AS avg_frt,
              AVG(c.csat_score) AS csat_avg
         FROM lc_conversations c
        WHERE c.created_at >= ? AND c.created_at <= ? AND c.status <> 'bot'${siteFilter(range)}
        GROUP BY DATE(c.created_at)
        ORDER BY d ASC`,
      convRange,
    ),
    query<{ d: string; n: number }>(
      `SELECT DATE(m.created_at) AS d, COUNT(*) AS n
         FROM lc_messages m
         JOIN lc_conversations c ON c.id = m.conversation_id
        WHERE m.created_at >= ? AND m.created_at <= ?
          AND m.is_internal_note = 0
          AND m.sender_type <> 'system'
          AND c.status <> 'bot'${siteFilter(range)}
        GROUP BY DATE(m.created_at)`,
      convRange,
    ),
    query<Record<string, unknown>>(
      `SELECT a.id, a.display_name, a.role, a.is_active,
              COUNT(c.id) AS conversations,
              SUM(c.status = 'resolved') AS resolved,
              AVG(CASE WHEN c.first_response_at IS NOT NULL THEN ${FRT} END) AS avg_frt,
              AVG(CASE WHEN c.resolved_at IS NOT NULL THEN ${RESOLUTION} END) AS avg_resolution,
              COUNT(c.csat_score) AS csat_n,
              AVG(c.csat_score) AS csat_avg
         FROM lc_agents a
         LEFT JOIN lc_conversations c
                ON c.assigned_agent_id = a.id
               AND c.created_at >= ? AND c.created_at <= ?${siteFilter(range)}
        GROUP BY a.id, a.display_name, a.role, a.is_active
        ORDER BY conversations DESC, a.id ASC`,
      convRange,
    ),
    query<{ sender_id: string; n: number }>(
      `SELECT m.sender_id, COUNT(*) AS n
         FROM lc_messages m
         JOIN lc_conversations c ON c.id = m.conversation_id
        WHERE m.sender_type = 'agent'
          AND m.source = 'desk'
          AND m.is_internal_note = 0
          AND m.created_at >= ? AND m.created_at <= ?
          AND c.status <> 'bot'${siteFilter(range)}
        GROUP BY m.sender_id`,
      convRange,
    ),
    query<{ source: string; n: number }>(
      `SELECT m.source, COUNT(*) AS n
         FROM lc_messages m
         JOIN lc_conversations c ON c.id = m.conversation_id
        WHERE m.created_at >= ? AND m.created_at <= ?
          AND m.is_internal_note = 0
          AND c.status <> 'bot'${siteFilter(range)}
        GROUP BY m.source
        ORDER BY n DESC`,
      convRange,
    ),
    query<{ id: number; name: string; color: string; n: number }>(
      `SELECT t.id, t.name, t.color, COUNT(*) AS n
         FROM lc_conversation_tags ct
         JOIN lc_tags t ON t.id = ct.tag_id
         JOIN lc_conversations c ON c.id = ct.conversation_id
        WHERE c.created_at >= ? AND c.created_at <= ? AND c.status <> 'bot'${siteFilter(range)}
        GROUP BY t.id, t.name, t.color
        ORDER BY n DESC
        LIMIT 20`,
      convRange,
    ),
    query<{ h: number; n: number }>(
      `SELECT HOUR(c.created_at) AS h, COUNT(*) AS n
         FROM lc_conversations c
        WHERE c.created_at >= ? AND c.created_at <= ? AND c.status <> 'bot'${siteFilter(range)}
        GROUP BY HOUR(c.created_at)`,
      convRange,
    ),
    query<{ id: number; site_key: string; name: string; conversations: number; resolved: number }>(
      `SELECT s.id, s.site_key, s.name,
              COUNT(c.id) AS conversations,
              SUM(c.status = 'resolved') AS resolved
         FROM lc_sites s
         LEFT JOIN lc_conversations c
                ON c.site_id = s.id
               AND c.created_at >= ? AND c.created_at <= ?
               AND c.status <> 'bot'
        ${range.siteId ? 'WHERE s.id = ?' : ''}
        GROUP BY s.id, s.site_key, s.name
        ORDER BY conversations DESC, s.id ASC`,
      range.siteId ? [...rangeParams, range.siteId] : rangeParams,
    ),
    query<Record<string, unknown>>(
      `SELECT c.id, c.ticket_no, c.csat_score, c.csat_comment, c.created_at, v.name AS visitor_name
         FROM lc_conversations c
         JOIN lc_visitors v ON v.id = c.visitor_id
        WHERE c.csat_score IS NOT NULL
          AND c.csat_comment <> ''
          AND c.created_at >= ? AND c.created_at <= ?${siteFilter(range)}
        ORDER BY c.created_at DESC
        LIMIT 20`,
      convRange,
    ),
  ]);

  const k = kpiRows[0] ?? {};
  const conversations = num(k.conversations);
  const responded = num(k.responded);
  const withinSla = num(k.within_sla);
  const csatResponses = num(k.csat_n);
  const resolvedOfCreated = num(k.resolved_of_created);

  const distribution = [0, 0, 0, 0, 0];
  for (const row of csatRows) {
    const score = num(row.s);
    if (score >= 1 && score <= 5) distribution[score - 1] = num(row.n);
  }

  let visitorMessages = 0;
  let agentMessages = 0;
  for (const row of msgRows) {
    if (row.sender_type === 'visitor') visitorMessages = num(row.n);
    if (row.sender_type === 'agent') agentMessages = num(row.n);
  }

  const kpi: ReportKpi = {
    conversations,
    resolvedInRange: num(resolvedRows[0]?.n),
    resolvedOfCreated,
    resolutionRate: conversations > 0 ? resolvedOfCreated / conversations : 0,
    openNow: num(openRows[0]?.n),
    visitors: num(k.visitors),
    newVisitors: num(visitorRows[0]?.n),
    visitorMessages,
    agentMessages,
    responded,
    firstResponseRate: conversations > 0 ? responded / conversations : 0,
    avgFirstResponseSec: round1(numOrNull(k.avg_frt)),
    withinSla,
    slaRate: responded > 0 ? withinSla / responded : 0,
    avgWaitSec: round1(numOrNull(k.avg_wait)),
    avgResolutionSec: round1(numOrNull(k.avg_resolution)),
    csatResponses,
    csatAvg: round1(numOrNull(k.csat_avg)),
    csatRate: conversations > 0 ? csatResponses / conversations : 0,
    csatDistribution: distribution,
  };

  // 趋势：把区间内每一天都补齐（没有会话的日子填 0），前端直接画柱状图
  const trendByDate = new Map<string, ReportTrendPoint>();
  for (const row of trendRows) {
    const date = dateStr(row.d);
    trendByDate.set(date, {
      date,
      conversations: num(row.conversations),
      resolved: num(row.resolved),
      messages: 0,
      avgFirstResponseSec: round1(numOrNull(row.avg_frt)),
      csatAvg: round1(numOrNull(row.csat_avg)),
    });
  }
  for (const row of msgTrendRows) {
    const date = dateStr(row.d);
    const point = trendByDate.get(date);
    if (point) point.messages = num(row.n);
  }
  const trend: ReportTrendPoint[] = [];
  for (let i = 0; i < range.days; i += 1) {
    const date = shiftDate(range.from, i);
    trend.push(trendByDate.get(date) ?? {
      date,
      conversations: 0,
      resolved: 0,
      messages: 0,
      avgFirstResponseSec: null,
      csatAvg: null,
    });
  }

  const repliesByAgent = new Map<number, number>();
  for (const row of replyRows) {
    const id = num(row.sender_id);
    if (id > 0) repliesByAgent.set(id, num(row.n));
  }
  const agents: AgentReportRow[] = agentRows.map((row) => {
    const agentId = num(row.id);
    const convCount = num(row.conversations);
    const resolved = num(row.resolved);
    return {
      agentId,
      displayName: String(row.display_name ?? ''),
      role: String(row.role ?? 'agent'),
      isActive: num(row.is_active) === 1,
      conversations: convCount,
      resolved,
      resolutionRate: convCount > 0 ? resolved / convCount : 0,
      avgFirstResponseSec: round1(numOrNull(row.avg_frt)),
      avgResolutionSec: round1(numOrNull(row.avg_resolution)),
      replies: repliesByAgent.get(agentId) ?? 0,
      csatResponses: num(row.csat_n),
      csatAvg: round1(numOrNull(row.csat_avg)),
    };
  });

  const hours: Array<{ hour: number; conversations: number }> = [];
  const hourMap = new Map<number, number>();
  for (const row of hourRows) hourMap.set(num(row.h), num(row.n));
  for (let h = 0; h < 24; h += 1) hours.push({ hour: h, conversations: hourMap.get(h) ?? 0 });

  return {
    range,
    kpi,
    trend,
    agents,
    sources: sourceRows.map((r) => ({ source: String(r.source), messages: num(r.n) })),
    tags: tagRows.map((r) => ({
      tagId: num(r.id),
      name: String(r.name),
      color: String(r.color),
      conversations: num(r.n),
    })),
    hours,
    sites: siteRows.map((r) => ({
      siteId: num(r.id),
      siteKey: String(r.site_key),
      name: String(r.name),
      conversations: num(r.conversations),
      resolved: num(r.resolved),
    })),
    csatComments: commentRows.map((r) => ({
      conversationId: num(r.id),
      ticketNo: String(r.ticket_no),
      score: num(r.csat_score),
      comment: String(r.csat_comment),
      visitorName: String(r.visitor_name ?? ''),
      createdAt: String(r.created_at ?? ''),
    })),
    sales: await querySalesSummary(range),
  };
}

async function querySalesSummary(range: ReportRange): Promise<SalesReportSummary> {
  const sf = range.siteId ? ' AND g.site_id = ?' : '';
  const params: (string | number)[] = range.siteId ? [range.fromTs, range.toTs, range.siteId] : [range.fromTs, range.toTs];
  const [aggRows, recentRows] = await Promise.all([
    query<Record<string, unknown>>(
      `SELECT COUNT(*) AS goals_count,
              SUM(CASE WHEN g.conversation_id IS NOT NULL THEN 1 ELSE 0 END) AS assisted_count,
              COALESCE(SUM(g.amount), 0) AS total_revenue,
              COALESCE(SUM(CASE WHEN g.conversation_id IS NOT NULL THEN g.amount ELSE 0 END), 0) AS assisted_revenue
         FROM lc_sales_goals g
        WHERE g.created_at >= ? AND g.created_at <= ?${sf}`,
      params,
    ),
    query<Record<string, unknown>>(
      `SELECT g.id, g.goal_name, g.order_id, g.amount, g.currency, g.conversation_id, g.created_at,
              v.name AS visitor_name, a.display_name AS agent_name
         FROM lc_sales_goals g
         JOIN lc_visitors v ON v.id = g.visitor_id
         LEFT JOIN lc_agents a ON a.id = g.assigned_agent_id
        WHERE g.created_at >= ? AND g.created_at <= ?${sf}
        ORDER BY g.id DESC
        LIMIT 20`,
      params,
    ),
  ]);
  const a = aggRows[0] ?? {};
  const goalsCount = num(a.goals_count);
  const assistedCount = num(a.assisted_count);
  const totalRevenue = Number(num(a.total_revenue).toFixed(2));
  const assistedRevenue = Number(num(a.assisted_revenue).toFixed(2));
  return {
    goalsCount,
    assistedCount,
    totalRevenue,
    assistedRevenue,
    avgOrderValue: goalsCount > 0 ? Number((totalRevenue / goalsCount).toFixed(2)) : 0,
    recentGoals: recentRows.map((r) => ({
      id: num(r.id),
      goalName: String(r.goal_name ?? 'purchase'),
      orderId: String(r.order_id ?? ''),
      amount: Number(num(r.amount).toFixed(2)),
      currency: String(r.currency ?? 'CNY'),
      visitorName: String(r.visitor_name ?? ''),
      agentName: r.agent_name ? String(r.agent_name) : null,
      conversationId: numOrNull(r.conversation_id),
      createdAt: String(r.created_at ?? ''),
    })),
  };
}

/** 会话明细（导出 CSV 用），最多 5000 条 */
export async function listConversationReport(range: ReportRange, limit = 5000): Promise<ConversationReportRow[]> {
  const safeLimit = Math.min(Math.max(Math.floor(limit), 1), 5000);
  const rows = await query<Record<string, unknown>>(
    `SELECT c.id, c.ticket_no, s.site_key, s.name AS site_name,
            v.name AS visitor_name, v.email AS visitor_email, v.phone AS visitor_phone,
            c.status, a.display_name AS agent_name,
            c.created_at, c.first_response_at, c.resolved_at,
            ${FRT} AS frt,
            CASE WHEN c.resolved_at IS NOT NULL THEN ${RESOLUTION} END AS resolution_sec,
            c.csat_score, c.csat_comment,
            (SELECT COUNT(*) FROM lc_messages m
              WHERE m.conversation_id = c.id AND m.sender_type = 'visitor' AND m.is_internal_note = 0) AS visitor_msgs,
            (SELECT COUNT(*) FROM lc_messages m
              WHERE m.conversation_id = c.id AND m.sender_type = 'agent' AND m.is_internal_note = 0) AS agent_msgs
       FROM lc_conversations c
       JOIN lc_sites s ON s.id = c.site_id
       JOIN lc_visitors v ON v.id = c.visitor_id
       LEFT JOIN lc_agents a ON a.id = c.assigned_agent_id
      WHERE c.created_at >= ? AND c.created_at <= ? AND c.status <> 'bot'${siteFilter(range)}
      ORDER BY c.created_at DESC
      LIMIT ${safeLimit}`,
    [range.fromTs, range.toTs, ...siteParams(range)],
  );

  const tagsByConv = new Map<number, string[]>();
  const ids = rows.map((r) => num(r.id));
  for (let i = 0; i < ids.length; i += 500) {
    const chunk = ids.slice(i, i + 500);
    if (chunk.length === 0) continue;
    const tagRows = await query<{ conversation_id: number; name: string }>(
      `SELECT ct.conversation_id, t.name
         FROM lc_conversation_tags ct
         JOIN lc_tags t ON t.id = ct.tag_id
        WHERE ct.conversation_id IN (${chunk.map(() => '?').join(',')})`,
      chunk,
    );
    for (const t of tagRows) {
      const arr = tagsByConv.get(num(t.conversation_id)) ?? [];
      arr.push(String(t.name));
      tagsByConv.set(num(t.conversation_id), arr);
    }
  }

  return rows.map((r) => {
    const id = num(r.id);
    return {
      id,
      ticketNo: String(r.ticket_no),
      siteKey: String(r.site_key),
      siteName: String(r.site_name),
      visitorName: String(r.visitor_name ?? ''),
      visitorEmail: String(r.visitor_email ?? ''),
      visitorPhone: String(r.visitor_phone ?? ''),
      status: String(r.status),
      agentName: String(r.agent_name ?? ''),
      createdAt: String(r.created_at ?? ''),
      firstResponseAt: r.first_response_at ? String(r.first_response_at) : null,
      resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
      firstResponseSec: numOrNull(r.frt),
      resolutionSec: numOrNull(r.resolution_sec),
      csatScore: numOrNull(r.csat_score),
      csatComment: String(r.csat_comment ?? ''),
      visitorMessages: num(r.visitor_msgs),
      agentMessages: num(r.agent_msgs),
      tags: (tagsByConv.get(id) ?? []).join(' / '),
    };
  });
}

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  let text = String(value);
  // 防 CSV 公式注入：Excel 会把 =/+/-/@ 开头的单元格当公式执行
  if (/^[=+\-@]/.test(text) && !/^-?\d+(\.\d+)?$/.test(text)) text = `'${text}`;
  if (/[",\n\r]/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** 生成带 BOM 的 CSV（Excel 直接双击不乱码） */
export function toCsv(headers: string[], rows: Array<Array<unknown>>): string {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) lines.push(row.map(csvCell).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

export const SOURCE_LABEL: Record<string, string> = {
  web: '网页聊天窗',
  desk: '客服工作台',
  dingtalk: '钉钉',
  wecom: '企业微信',
  telegram: 'Telegram',
  feishu: '飞书',
  slack: 'Slack',
};

export const STATUS_LABEL: Record<string, string> = {
  queued: '排队中',
  active: '接待中',
  resolved: '已解决',
  offline: '离线留言',
};
