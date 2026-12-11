import { execute, query } from '../db';

/** 超过这个时间没有心跳，就认为访客已离开（widget.js 默认 20s 心跳一次） */
export const ONLINE_WINDOW_SEC = 60;

export interface PresenceInput {
  siteId: number;
  visitorId: number;
  sessionKey: string;
  pageUrl: string;
  pageTitle: string;
  referrer: string;
  device: string;
  browser: string;
  os: string;
  ip: string;
}

export interface PageviewItem {
  url: string;
  title: string;
  at: string;
}

export interface OnlineVisitor {
  visitorId: number;
  siteId: number;
  siteKey: string;
  siteName: string;
  name: string;
  phone: string;
  email: string;
  externalUserId: string | null;
  avatar: string;
  device: string;
  browser: string;
  os: string;
  ip: string;
  referrer: string;
  pageUrl: string;
  pageTitle: string;
  typingText: string;
  typingAt: string | null;
  startedAt: string;
  lastSeenAt: string;
  /** 已停留秒数（服务端算，避免浏览器时区差异） */
  onlineSeconds: number;
  tabs: number;
  openConversationId: number | null;
  openTicketNo: string | null;
  openStatus: string | null;
  recentPages: PageviewItem[];
}

function cut(value: string | undefined | null, max: number): string {
  return (value ?? '').toString().slice(0, max);
}

/** 心跳：写入/更新一条会话在线记录。返回是否新会话 / 页面是否发生变化（用于决定要不要广播） */
export async function upsertPresenceSession(
  input: PresenceInput,
): Promise<{ isNew: boolean; pageChanged: boolean }> {
  const prev = await query<{ id: number; page_url: string }>(
    'SELECT id, page_url FROM lc_visitor_sessions WHERE site_id = ? AND session_key = ? LIMIT 1',
    [input.siteId, cut(input.sessionKey, 64)],
  );
  const pageUrl = cut(input.pageUrl, 512);
  const isNew = prev.length === 0;
  const pageChanged = !isNew && prev[0].page_url !== pageUrl;

  await execute(
    `INSERT INTO lc_visitor_sessions
       (site_id, visitor_id, session_key, page_url, page_title, referrer, device, browser, os, ip, last_seen_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NOW())
     ON DUPLICATE KEY UPDATE
       visitor_id = VALUES(visitor_id),
       page_url = VALUES(page_url),
       page_title = VALUES(page_title),
       referrer = CASE WHEN VALUES(referrer) <> '' THEN VALUES(referrer) ELSE referrer END,
       device = VALUES(device),
       browser = VALUES(browser),
       os = VALUES(os),
       ip = VALUES(ip),
       last_seen_at = NOW()`,
    [
      input.siteId,
      input.visitorId,
      cut(input.sessionKey, 64),
      pageUrl,
      cut(input.pageTitle, 200),
      cut(input.referrer, 512),
      cut(input.device, 24),
      cut(input.browser, 48),
      cut(input.os, 48),
      cut(input.ip, 64),
    ],
  );
  return { isNew, pageChanged };
}

/** 浏览轨迹：每次页面切换记一条 */
export async function recordPageview(input: {
  siteId: number;
  visitorId: number;
  sessionKey: string;
  pageUrl: string;
  pageTitle: string;
}): Promise<void> {
  if (!input.pageUrl) return;
  await execute(
    `INSERT INTO lc_visitor_pageviews (site_id, visitor_id, session_key, page_url, page_title)
     VALUES (?, ?, ?, ?, ?)`,
    [input.siteId, input.visitorId, cut(input.sessionKey, 64), cut(input.pageUrl, 512), cut(input.pageTitle, 200)],
  );
}

/** 访客关闭页面：立刻下线 */
export async function markSessionLeft(siteId: number, sessionKey: string): Promise<void> {
  await execute(
    `UPDATE lc_visitor_sessions SET last_seen_at = (NOW() - INTERVAL ${ONLINE_WINDOW_SEC + 5} SECOND)
      WHERE site_id = ? AND session_key = ?`,
    [siteId, cut(sessionKey, 64)],
  );
}

/** Sneak peek：把访客正在输入的内容写到最近一条会话上（text 为空表示停止输入） */
export async function setSessionTyping(visitorId: number, text: string): Promise<void> {
  await execute(
    `UPDATE lc_visitor_sessions
        SET typing_text = ?, typing_at = CASE WHEN ? = '' THEN NULL ELSE NOW() END
      WHERE visitor_id = ?
      ORDER BY last_seen_at DESC
      LIMIT 1`,
    [cut(text, 500), cut(text, 500), visitorId],
  );
}

/** 清理过期数据（由心跳接口低频触发） */
export async function prunePresence(): Promise<void> {
  await execute('DELETE FROM lc_visitor_sessions WHERE last_seen_at < (NOW() - INTERVAL 2 DAY)');
  await execute('DELETE FROM lc_visitor_pageviews WHERE created_at < (NOW() - INTERVAL 30 DAY)');
}

export async function getVisitorTrail(visitorId: number, limit = 30): Promise<PageviewItem[]> {
  const rows = await query<{ page_url: string; page_title: string; created_at: string }>(
    `SELECT page_url, page_title, created_at FROM lc_visitor_pageviews
      WHERE visitor_id = ? ORDER BY id DESC LIMIT ?`,
    [visitorId, Math.max(1, Math.min(200, limit))],
  );
  return rows.map((r) => ({ url: r.page_url, title: r.page_title, at: r.created_at }));
}

/** 在线访客列表（按访客聚合，多标签页合并成一条） */
export async function listOnlineVisitors(siteId?: number): Promise<OnlineVisitor[]> {
  type Row = {
    id: number;
    site_id: number;
    visitor_id: number;
    page_url: string;
    page_title: string;
    referrer: string;
    device: string;
    browser: string;
    os: string;
    ip: string;
    typing_text: string;
    typing_at: string | null;
    started_at: string;
    last_seen_at: string;
    online_seconds: number;
    name: string;
    phone: string;
    email: string;
    external_user_id: string | null;
    avatar: string;
    site_key: string;
    site_name: string;
  };

  const params: (string | number)[] = [];
  let siteClause = '';
  if (siteId) {
    siteClause = ' AND s.site_id = ?';
    params.push(siteId);
  }

  const rows = await query<Row>(
    `SELECT s.id, s.site_id, s.visitor_id, s.page_url, s.page_title, s.referrer, s.device, s.browser, s.os, s.ip,
            CASE WHEN s.typing_at > (NOW() - INTERVAL 15 SECOND) THEN s.typing_text ELSE '' END AS typing_text,
            s.typing_at, s.started_at, s.last_seen_at,
            TIMESTAMPDIFF(SECOND, s.started_at, NOW()) AS online_seconds,
            v.name, v.phone, v.email, v.external_user_id, v.avatar,
            st.site_key, st.name AS site_name
       FROM lc_visitor_sessions s
       JOIN lc_visitors v ON v.id = s.visitor_id
       JOIN lc_sites st ON st.id = s.site_id
      WHERE s.last_seen_at > (NOW() - INTERVAL ${ONLINE_WINDOW_SEC} SECOND)${siteClause}
      ORDER BY s.last_seen_at DESC
      LIMIT 500`,
    params,
  );

  if (rows.length === 0) return [];

  const byVisitor = new Map<number, OnlineVisitor>();
  for (const r of rows) {
    const existing = byVisitor.get(r.visitor_id);
    if (existing) {
      existing.tabs += 1;
      if (r.started_at < existing.startedAt) existing.startedAt = r.started_at;
      existing.onlineSeconds = Math.max(existing.onlineSeconds, Number(r.online_seconds) || 0);
      continue;
    }
    byVisitor.set(r.visitor_id, {
      visitorId: r.visitor_id,
      siteId: r.site_id,
      siteKey: r.site_key,
      siteName: r.site_name,
      name: r.name,
      phone: r.phone,
      email: r.email,
      externalUserId: r.external_user_id,
      avatar: r.avatar,
      device: r.device,
      browser: r.browser,
      os: r.os,
      ip: r.ip,
      referrer: r.referrer,
      pageUrl: r.page_url,
      pageTitle: r.page_title,
      typingText: r.typing_text,
      typingAt: r.typing_at,
      startedAt: r.started_at,
      lastSeenAt: r.last_seen_at,
      onlineSeconds: Number(r.online_seconds) || 0,
      tabs: 1,
      openConversationId: null,
      openTicketNo: null,
      openStatus: null,
      recentPages: [],
    });
  }

  const visitorIds = [...byVisitor.keys()];
  const placeholders = visitorIds.map(() => '?').join(',');

  const convRows = await query<{ id: number; ticket_no: string; status: string; visitor_id: number }>(
    `SELECT c.id, c.ticket_no, c.status, c.visitor_id
       FROM lc_conversations c
      WHERE c.visitor_id IN (${placeholders}) AND c.status IN ('queued','active','offline')
      ORDER BY c.id DESC`,
    visitorIds,
  );
  for (const c of convRows) {
    const v = byVisitor.get(c.visitor_id);
    if (v && v.openConversationId === null) {
      v.openConversationId = c.id;
      v.openTicketNo = c.ticket_no;
      v.openStatus = c.status;
    }
  }

  const pvRows = await query<{ visitor_id: number; page_url: string; page_title: string; created_at: string }>(
    `SELECT visitor_id, page_url, page_title, created_at
       FROM lc_visitor_pageviews
      WHERE visitor_id IN (${placeholders})
      ORDER BY id DESC
      LIMIT 400`,
    visitorIds,
  );
  for (const p of pvRows) {
    const v = byVisitor.get(p.visitor_id);
    if (v && v.recentPages.length < 8) {
      v.recentPages.push({ url: p.page_url, title: p.page_title, at: p.created_at });
    }
  }

  return [...byVisitor.values()].sort((a, b) => (a.lastSeenAt < b.lastSeenAt ? 1 : -1));
}
