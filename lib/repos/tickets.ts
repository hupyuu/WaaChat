import { execute, query, queryOne } from '../db';

/**
 * V1.5 · 批次 7：离线留言工单
 * ------------------------------------------------------------
 * 访客在非营业时间留言 → 生成一条工单（lc_tickets），工单与会话 **1:1**
 * （`uq_ticket_conv`），所以「同一个会话只会有一张工单」，重复调用天然幂等。
 *
 * ⚠️ 时间一律用 MySQL 时钟（NOW() / TIMESTAMPDIFF），不要用 Node 的 Date ——
 * 应用进程是 UTC，MySQL 是 +08。
 */

export type TicketStatus = 'open' | 'processing' | 'resolved' | 'closed';
export type TicketPriority = 'low' | 'normal' | 'high';
export type TicketSource = 'offline' | 'desk' | 'channel';

export const TICKET_STATUSES: TicketStatus[] = ['open', 'processing', 'resolved', 'closed'];
export const TICKET_PRIORITIES: TicketPriority[] = ['low', 'normal', 'high'];
export const TICKET_SOURCES: TicketSource[] = ['offline', 'desk', 'channel'];

export const TICKET_STATUS_LABELS: Record<TicketStatus, string> = {
  open: '待处理',
  processing: '处理中',
  resolved: '已解决',
  closed: '已关闭',
};

export const TICKET_PRIORITY_LABELS: Record<TicketPriority, string> = {
  low: '低',
  normal: '普通',
  high: '高',
};

export const TICKET_SOURCE_LABELS: Record<TicketSource, string> = {
  offline: '离线留言',
  desk: '工作台',
  channel: '渠道',
};

export interface TicketRecord {
  id: number;
  ticketNo: string;
  conversationId: number;
  conversationTicketNo: string;
  conversationStatus: string;
  siteId: number;
  siteKey: string;
  siteName: string;
  visitorId: number;
  visitorName: string;
  subject: string;
  content: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  status: TicketStatus;
  priority: TicketPriority;
  source: TicketSource;
  assignedAgentId: number | null;
  assignedAgentName: string | null;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  lastReplyAt: string | null;
  /** 距创建多少分钟（MySQL 时钟） */
  ageMinutes: number;
}

export interface TicketNoteRecord {
  id: number;
  ticketId: number;
  agentId: number | null;
  agentName: string;
  content: string;
  createdAt: string;
}

interface TicketRow {
  id: number;
  ticket_no: string;
  conversation_id: number;
  site_id: number;
  visitor_id: number;
  subject: string;
  content: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  status: TicketStatus;
  priority: TicketPriority;
  source: TicketSource;
  assigned_agent_id: number | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  last_reply_at: string | null;
  age_minutes: string;
  conv_ticket_no: string;
  conv_status: string;
  site_key: string;
  site_name: string;
  visitor_name: string;
  agent_name: string | null;
}

const TICKET_SELECT = `
  SELECT t.*,
         TIMESTAMPDIFF(MINUTE, t.created_at, NOW()) AS age_minutes,
         c.ticket_no AS conv_ticket_no,
         c.status AS conv_status,
         s.site_key, s.name AS site_name,
         v.name AS visitor_name,
         a.display_name AS agent_name
    FROM lc_tickets t
    JOIN lc_conversations c ON c.id = t.conversation_id
    JOIN lc_sites s ON s.id = t.site_id
    JOIN lc_visitors v ON v.id = t.visitor_id
    LEFT JOIN lc_agents a ON a.id = t.assigned_agent_id`;

const num = (v: unknown): number => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

function mapTicket(row: TicketRow): TicketRecord {
  return {
    id: row.id,
    ticketNo: row.ticket_no,
    conversationId: row.conversation_id,
    conversationTicketNo: row.conv_ticket_no,
    conversationStatus: row.conv_status,
    siteId: row.site_id,
    siteKey: row.site_key,
    siteName: row.site_name,
    visitorId: row.visitor_id,
    visitorName: row.visitor_name,
    subject: row.subject,
    content: row.content,
    contactName: row.contact_name ?? '',
    contactEmail: row.contact_email ?? '',
    contactPhone: row.contact_phone ?? '',
    status: row.status,
    priority: row.priority,
    source: row.source,
    assignedAgentId: row.assigned_agent_id,
    assignedAgentName: row.agent_name ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
    lastReplyAt: row.last_reply_at,
    ageMinutes: Math.max(0, num(row.age_minutes)),
  };
}

function generateTicketNo(): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `WT${ymd}${rand}`;
}

/**
 * 为某个会话建工单（幂等：同一会话只会有一张）。
 * 已存在时返回既有工单且 `created=false`。
 */
export async function createTicketForConversation(input: {
  conversationId: number;
  siteId: number;
  visitorId: number;
  subject?: string;
  content: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  source?: TicketSource;
  priority?: TicketPriority;
}): Promise<{ ticket: TicketRecord; created: boolean }> {
  const existing = await getTicketByConversationId(input.conversationId);
  if (existing) return { ticket: existing, created: false };

  const subject = (input.subject ?? '').trim() || input.content.trim().slice(0, 60);
  const res = await execute(
    `INSERT INTO lc_tickets
       (ticket_no, conversation_id, site_id, visitor_id, subject, content,
        contact_name, contact_email, contact_phone, status, priority, source)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', ?, ?)
     ON DUPLICATE KEY UPDATE updated_at = updated_at`,
    [
      generateTicketNo(),
      input.conversationId,
      input.siteId,
      input.visitorId,
      subject.slice(0, 200),
      input.content,
      (input.contactName ?? '').slice(0, 80),
      (input.contactEmail ?? '').slice(0, 128),
      (input.contactPhone ?? '').slice(0, 48),
      input.priority ?? 'normal',
      input.source ?? 'offline',
    ],
  );

  const ticket = await getTicketByConversationId(input.conversationId);
  if (!ticket) throw new Error('工单创建失败');
  return { ticket, created: res.affectedRows > 0 };
}

export async function getTicketById(id: number): Promise<TicketRecord | null> {
  const row = await queryOne<TicketRow>(`${TICKET_SELECT} WHERE t.id = ? LIMIT 1`, [id]);
  return row ? mapTicket(row) : null;
}

export async function getTicketByConversationId(conversationId: number): Promise<TicketRecord | null> {
  const row = await queryOne<TicketRow>(`${TICKET_SELECT} WHERE t.conversation_id = ? LIMIT 1`, [
    conversationId,
  ]);
  return row ? mapTicket(row) : null;
}

export async function listTickets(opts: {
  siteId?: number;
  status?: 'all' | TicketStatus;
  assignedMode?: 'all' | 'mine' | 'unassigned';
  agentId?: number;
  limit?: number;
}): Promise<TicketRecord[]> {
  const where: string[] = ['1=1'];
  const params: (string | number)[] = [];

  if (opts.siteId) {
    where.push('t.site_id = ?');
    params.push(opts.siteId);
  }
  if (opts.status && opts.status !== 'all') {
    where.push('t.status = ?');
    params.push(opts.status);
  }
  if (opts.assignedMode === 'mine') {
    where.push('t.assigned_agent_id = ?');
    params.push(opts.agentId ?? 0);
  } else if (opts.assignedMode === 'unassigned') {
    where.push('t.assigned_agent_id IS NULL');
  }

  const limit = Math.min(100, Math.max(1, Math.floor(opts.limit ?? 50)));
  const rows = await query<TicketRow>(
    `${TICKET_SELECT}
      WHERE ${where.join(' AND ')}
      ORDER BY (t.status IN ('resolved','closed')) ASC, t.created_at DESC
      LIMIT ?`,
    [...params, limit],
  );
  return rows.map(mapTicket);
}

/**
 * 客服首次回复离线留言 → 工单从「待处理」进入「处理中」。
 * 只在 open 状态下生效，避免把已解决/已关闭的工单又改回去。
 */
export async function markTicketReplied(conversationId: number): Promise<boolean> {
  const res = await execute(
    `UPDATE lc_tickets
        SET status = CASE WHEN status = 'open' THEN 'processing' ELSE status END,
            last_reply_at = NOW()
      WHERE conversation_id = ?`,
    [conversationId],
  );
  return res.affectedRows > 0;
}

/**
 * 更新工单（状态 / 优先级 / 负责人 / 标题）。
 * `resolved` / `closed` 会单向把会话同步成已解决（不会反向把会话改回未解决）。
 */
export async function updateTicket(
  id: number,
  input: {
    status?: TicketStatus;
    priority?: TicketPriority;
    assignedAgentId?: number | null;
    subject?: string;
  },
): Promise<TicketRecord | null> {
  const sets: string[] = [];
  const params: (string | number | null)[] = [];

  if (input.status !== undefined) {
    sets.push('status = ?');
    params.push(input.status);
    if (input.status === 'resolved' || input.status === 'closed') {
      sets.push('resolved_at = COALESCE(resolved_at, NOW())');
    } else {
      sets.push('resolved_at = NULL');
    }
  }
  if (input.priority !== undefined) {
    sets.push('priority = ?');
    params.push(input.priority);
  }
  if (input.assignedAgentId !== undefined) {
    sets.push('assigned_agent_id = ?');
    params.push(input.assignedAgentId);
  }
  if (input.subject !== undefined) {
    sets.push('subject = ?');
    params.push(input.subject.slice(0, 200));
  }
  if (sets.length === 0) return getTicketById(id);

  params.push(id);
  await execute(`UPDATE lc_tickets SET ${sets.join(', ')} WHERE id = ?`, params);

  if (input.status === 'resolved' || input.status === 'closed') {
    await execute(
      `UPDATE lc_conversations
          SET status = 'resolved', resolved_at = COALESCE(resolved_at, NOW())
        WHERE id = (SELECT conversation_id FROM (SELECT conversation_id FROM lc_tickets WHERE id = ?) AS x)
          AND status <> 'resolved'`,
      [id],
    );
  }
  return getTicketById(id);
}

export async function addTicketNote(
  ticketId: number,
  input: { agentId: number | null; agentName: string; content: string },
): Promise<TicketNoteRecord> {
  const res = await execute(
    `INSERT INTO lc_ticket_notes (ticket_id, agent_id, agent_name, content) VALUES (?, ?, ?, ?)`,
    [ticketId, input.agentId, input.agentName.slice(0, 64), input.content],
  );
  const row = await queryOne<{
    id: number;
    ticket_id: number;
    agent_id: number | null;
    agent_name: string;
    content: string;
    created_at: string;
  }>(`SELECT * FROM lc_ticket_notes WHERE id = ? LIMIT 1`, [res.insertId]);
  if (!row) throw new Error('备注写入失败');
  return {
    id: row.id,
    ticketId: row.ticket_id,
    agentId: row.agent_id,
    agentName: row.agent_name,
    content: row.content,
    createdAt: row.created_at,
  };
}

export async function listTicketNotes(ticketId: number): Promise<TicketNoteRecord[]> {
  const rows = await query<{
    id: number;
    ticket_id: number;
    agent_id: number | null;
    agent_name: string;
    content: string;
    created_at: string;
  }>(`SELECT * FROM lc_ticket_notes WHERE ticket_id = ? ORDER BY id ASC LIMIT 200`, [ticketId]);
  return rows.map((r) => ({
    id: r.id,
    ticketId: r.ticket_id,
    agentId: r.agent_id,
    agentName: r.agent_name,
    content: r.content,
    createdAt: r.created_at,
  }));
}
