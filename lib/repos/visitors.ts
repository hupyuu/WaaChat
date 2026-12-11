import { execute, query, queryOne } from '../db';
import { queryConversations, type ConversationSummary } from './conversations';
import { getVisitorTrail, ONLINE_WINDOW_SEC, type PageviewItem } from './presence';

/**
 * V1.5 · 批次 6：访客档案（360° 视图）
 * ------------------------------------------------------------
 * 客服在工作台里点开一个访客时，需要一眼看到：
 *  - 资料（姓名 / 邮箱 / 手机 / 备注，可编辑）
 *  - 统计（来聊过几次、解决了几次、满意度、消息量）
 *  - 历史会话（可点击直达）
 *  - 最近访问（会话、轨迹）—— 数据来自批次 1 的 lc_visitor_sessions / lc_visitor_pageviews
 *
 * ⚠️ 所有「在线 / 时长 / 年龄」判断都走 **MySQL 时钟**（NOW() / TIMESTAMPDIFF），
 * 不要用 Node 的 Date —— 应用进程是 UTC，MySQL 是 +08。
 */

export interface VisitorProfile {
  visitor: {
    id: number;
    siteId: number;
    siteKey: string;
    siteName: string;
    siteColor: string;
    visitorToken: string;
    externalUserId: string | null;
    name: string;
    email: string;
    phone: string;
    avatar: string;
    note: string;
    meta: Record<string, unknown>;
    lastPageUrl: string;
    isBanned: boolean;
    isOnline: boolean;
    createdAt: string;
    lastSeenAt: string;
  };
  stats: {
    conversationCount: number;
    openCount: number;
    resolvedCount: number;
    firstConversationAt: string | null;
    lastConversationAt: string | null;
    visitorMessages: number;
    agentMessages: number;
    csatCount: number;
    csatAvg: number | null;
    sessionCount: number;
    pageviewCount: number;
  };
  conversations: ConversationSummary[];
  sessions: VisitorSessionItem[];
  pageviews: PageviewItem[];
}

export interface VisitorSessionItem {
  sessionKey: string;
  pageUrl: string;
  pageTitle: string;
  referrer: string;
  device: string;
  browser: string;
  os: string;
  ip: string;
  startedAt: string;
  lastSeenAt: string;
  onlineSeconds: number;
  isOnline: boolean;
}

interface VisitorRow {
  id: number;
  site_id: number;
  visitor_token: string;
  external_user_id: string | null;
  name: string;
  email: string;
  phone: string;
  avatar: string;
  note: string | null;
  meta_json: unknown;
  last_page_url: string;
  is_banned: number;
  last_seen_at: string;
  created_at: string;
  site_key: string;
  site_name: string;
  widget_config_json: unknown;
}

function parseJson<T>(raw: unknown, fallback: T): T {
  if (!raw) return fallback;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as T;
    } catch {
      return fallback;
    }
  }
  return raw as T;
}

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export async function getVisitorProfile(visitorId: number): Promise<VisitorProfile | null> {
  const row = await queryOne<VisitorRow>(
    `SELECT v.*, s.site_key, s.name AS site_name, s.widget_config_json
       FROM lc_visitors v
       JOIN lc_sites s ON s.id = v.site_id
      WHERE v.id = ?
      LIMIT 1`,
    [visitorId],
  );
  if (!row) return null;

  const statsRow = await queryOne<{
    conv_total: string;
    conv_open: string;
    conv_resolved: string;
    first_conv_at: string | null;
    last_conv_at: string | null;
    visitor_messages: string;
    agent_messages: string;
    csat_count: string;
    csat_avg: string | null;
    session_count: string;
    pageview_count: string;
    online_tabs: string;
  }>(
    `SELECT
        (SELECT COUNT(*) FROM lc_conversations c WHERE c.visitor_id = ?) AS conv_total,
        (SELECT COUNT(*) FROM lc_conversations c WHERE c.visitor_id = ? AND c.status IN ('queued','active','offline')) AS conv_open,
        (SELECT COUNT(*) FROM lc_conversations c WHERE c.visitor_id = ? AND c.status = 'resolved') AS conv_resolved,
        (SELECT MIN(created_at) FROM lc_conversations c WHERE c.visitor_id = ?) AS first_conv_at,
        (SELECT MAX(created_at) FROM lc_conversations c WHERE c.visitor_id = ?) AS last_conv_at,
        (SELECT COUNT(*) FROM lc_messages m JOIN lc_conversations c ON c.id = m.conversation_id
          WHERE c.visitor_id = ? AND m.sender_type = 'visitor') AS visitor_messages,
        (SELECT COUNT(*) FROM lc_messages m JOIN lc_conversations c ON c.id = m.conversation_id
          WHERE c.visitor_id = ? AND m.sender_type = 'agent' AND m.is_internal_note = 0) AS agent_messages,
        (SELECT COUNT(*) FROM lc_conversations c WHERE c.visitor_id = ? AND c.csat_score IS NOT NULL) AS csat_count,
        (SELECT AVG(csat_score) FROM lc_conversations c WHERE c.visitor_id = ? AND c.csat_score IS NOT NULL) AS csat_avg,
        (SELECT COUNT(*) FROM lc_visitor_sessions s WHERE s.visitor_id = ?) AS session_count,
        (SELECT COUNT(*) FROM lc_visitor_pageviews p WHERE p.visitor_id = ?) AS pageview_count,
        (SELECT COUNT(*) FROM lc_visitor_sessions s
          WHERE s.visitor_id = ? AND s.last_seen_at > (NOW() - INTERVAL ${ONLINE_WINDOW_SEC} SECOND)) AS online_tabs`,
    Array.from({ length: 12 }, () => visitorId),
  );

  const conversations = await queryConversations({ visitorId, status: 'all', limit: 20 });

  const sessionRows = await query<{
    session_key: string;
    page_url: string;
    page_title: string;
    referrer: string;
    device: string;
    browser: string;
    os: string;
    ip: string;
    started_at: string;
    last_seen_at: string;
    online_seconds: string;
    is_online: number;
  }>(
    `SELECT session_key, page_url, page_title, referrer, device, browser, os, ip, started_at, last_seen_at,
            TIMESTAMPDIFF(SECOND, started_at, LEAST(last_seen_at, NOW())) AS online_seconds,
            (last_seen_at > (NOW() - INTERVAL ${ONLINE_WINDOW_SEC} SECOND)) AS is_online
       FROM lc_visitor_sessions
      WHERE visitor_id = ?
      ORDER BY last_seen_at DESC
      LIMIT 20`,
    [visitorId],
  );

  const pageviews = await getVisitorTrail(visitorId, 50);
  const wc = parseJson<{ primaryColor?: string }>(row.widget_config_json, {});

  return {
    visitor: {
      id: row.id,
      siteId: row.site_id,
      siteKey: row.site_key,
      siteName: row.site_name,
      siteColor: wc.primaryColor || '#2563eb',
      visitorToken: row.visitor_token,
      externalUserId: row.external_user_id,
      name: row.name,
      email: row.email,
      phone: row.phone,
      avatar: row.avatar,
      note: row.note ?? '',
      meta: parseJson<Record<string, unknown>>(row.meta_json, {}),
      lastPageUrl: row.last_page_url,
      isBanned: Boolean(row.is_banned),
      isOnline: num(statsRow?.online_tabs) > 0,
      createdAt: row.created_at,
      lastSeenAt: row.last_seen_at,
    },
    stats: {
      conversationCount: num(statsRow?.conv_total),
      openCount: num(statsRow?.conv_open),
      resolvedCount: num(statsRow?.conv_resolved),
      firstConversationAt: statsRow?.first_conv_at ?? null,
      lastConversationAt: statsRow?.last_conv_at ?? null,
      visitorMessages: num(statsRow?.visitor_messages),
      agentMessages: num(statsRow?.agent_messages),
      csatCount: num(statsRow?.csat_count),
      csatAvg: statsRow?.csat_avg == null ? null : num(statsRow.csat_avg),
      sessionCount: num(statsRow?.session_count),
      pageviewCount: num(statsRow?.pageview_count),
    },
    conversations,
    sessions: sessionRows.map((s) => ({
      sessionKey: s.session_key,
      pageUrl: s.page_url,
      pageTitle: s.page_title,
      referrer: s.referrer,
      device: s.device,
      browser: s.browser,
      os: s.os,
      ip: s.ip,
      startedAt: s.started_at,
      lastSeenAt: s.last_seen_at,
      onlineSeconds: Math.max(0, num(s.online_seconds)),
      isOnline: Boolean(s.is_online),
    })),
    pageviews,
  };
}

/**
 * 客服编辑访客资料（姓名 / 邮箱 / 手机 / 备注）。
 * 只更新传了 `undefined` 之外的字段；传空字符串 = 清空。
 */
export async function updateVisitorProfile(
  visitorId: number,
  input: { name?: string; email?: string; phone?: string; note?: string },
): Promise<boolean> {
  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (input.name !== undefined) {
    sets.push('name = ?');
    params.push(input.name);
  }
  if (input.email !== undefined) {
    sets.push('email = ?');
    params.push(input.email);
  }
  if (input.phone !== undefined) {
    sets.push('phone = ?');
    params.push(input.phone);
  }
  if (input.note !== undefined) {
    sets.push('note = ?');
    params.push(input.note);
  }
  if (sets.length === 0) return false;
  params.push(visitorId);
  const res = await execute(`UPDATE lc_visitors SET ${sets.join(', ')} WHERE id = ?`, params);
  return res.affectedRows > 0;
}
