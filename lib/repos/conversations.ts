import { randomHex } from '../crypto';
import { execute, query, queryOne } from '../db';
import { listParticipantsByConversations, type ParticipantRecord } from './participants';
import { resolveAvatarUrl } from '../avatars';
import type { ProductImageRatio } from '../product-card';

export type MessageSource = 'web' | 'desk' | 'dingtalk' | 'wecom' | 'telegram' | 'feishu' | 'slack';

export interface VisitorRecord {
  id: number;
  siteId: number;
  visitorToken: string;
  externalUserId: string | null;
  name: string;
  email: string;
  phone: string;
  avatar: string;
  meta: Record<string, unknown>;
  lastPageUrl: string;
  isBanned: boolean;
  lastSeenAt: string;
}

export interface ProductCardAttachment {
  id?: number;
  sku?: string;
  title: string;
  description?: string;
  price: string;
  originalPrice?: string;
  currency?: string;
  imageUrl?: string;
  imageRatio?: ProductImageRatio;
  productUrl?: string;
  ctaLabel?: string;
}

export interface AttachmentItem {
  url: string;
  name: string;
  mime: string;
  size: number;
  /** 批次 C：富媒体商品卡片 */
  productCard?: ProductCardAttachment;
  /** 批次 C：快捷回复按钮选项 */
  quickReplies?: string[];
  /** 批次 F：机器人兜底回复里的「转人工客服」动作按钮 */
  handoff?: boolean;
}

export type MessageSenderType = 'visitor' | 'agent' | 'system' | 'bot';
export type ConversationStatus = 'queued' | 'active' | 'resolved' | 'offline' | 'bot';

export interface MessageRecord {
  id: number;
  conversationId: number;
  senderType: MessageSenderType;
  senderId: string;
  senderName: string;
  isInternalNote: boolean;
  msgType: 'text' | 'image' | 'file' | 'system';
  content: string;
  attachments: AttachmentItem[];
  source: MessageSource;
  /** V1.5 · 批次 5：编辑 / 撤回时间（NULL = 未改过） */
  editedAt: string | null;
  recalledAt: string | null;
  createdAt: string;
  /** 客服头像（V1.6）：仅 senderType='agent' 且该客服开启「显示头像」时有值 */
  senderAvatarUrl?: string | null;
  /** 该客服是否开启了「显示头像」 */
  senderShowAvatar?: boolean;
}

export interface TagRecord {
  id: number;
  name: string;
  color: string;
}

export interface CannedResponseRecord {
  id: number;
  siteId: number | null;
  shortcut: string;
  title: string;
  content: string;
  category: string;
  sortOrder: number;
}

export interface ConversationSummary {
  id: number;
  ticketNo: string;
  siteId: number;
  siteKey: string;
  siteName: string;
  siteColor: string;
  visitorId: number;
  visitorName: string;
  visitorPhone: string;
  visitorEmail: string;
  visitorExternalId: string | null;
  status: ConversationStatus;
  assignedAgentId: number | null;
  assignedAgentName: string | null;
  unreadAgentCount: number;
  unreadVisitorCount: number;
  lastMessagePreview: string;
  lastMessageAt: string;
  csatScore: number | null;
  csatComment: string;
  tags: TagRecord[];
  /** V1.5 · 批次 5：协作人（@进来的同事，不含负责人） */
  participants: ParticipantRecord[];
  createdAt: string;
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

export async function upsertVisitor(input: {
  siteId: number;
  visitorToken?: string;
  externalUserId?: string | null;
  name?: string;
  email?: string;
  phone?: string;
  avatar?: string;
  meta?: Record<string, unknown>;
  lastPageUrl?: string;
}): Promise<VisitorRecord> {
  type VRow = {
    id: number;
    site_id: number;
    visitor_token: string;
    external_user_id: string | null;
    name: string;
    email: string;
    phone: string;
    avatar: string;
    meta_json: unknown;
    last_page_url: string;
    is_banned: number;
    last_seen_at: string;
  };

  let row: VRow | null = null;
  if (input.externalUserId) {
    row = await queryOne<VRow>(
      'SELECT * FROM lc_visitors WHERE site_id = ? AND external_user_id = ? LIMIT 1',
      [input.siteId, input.externalUserId],
    );
  }
  if (!row && input.visitorToken) {
    row = await queryOne<VRow>(
      'SELECT * FROM lc_visitors WHERE site_id = ? AND visitor_token = ? LIMIT 1',
      [input.siteId, input.visitorToken],
    );
  }

  if (row) {
    await execute(
      `UPDATE lc_visitors
       SET external_user_id = COALESCE(?, external_user_id),
           name = CASE WHEN ? <> '' THEN ? ELSE name END,
           email = CASE WHEN ? <> '' THEN ? ELSE email END,
           phone = CASE WHEN ? <> '' THEN ? ELSE phone END,
           avatar = CASE WHEN ? <> '' THEN ? ELSE avatar END,
           meta_json = CASE WHEN ? IS NOT NULL THEN ? ELSE meta_json END,
           last_page_url = CASE WHEN ? <> '' THEN ? ELSE last_page_url END,
           last_seen_at = NOW()
       WHERE id = ?`,
      [
        input.externalUserId ?? null,
        input.name ?? '',
        input.name ?? '',
        input.email ?? '',
        input.email ?? '',
        input.phone ?? '',
        input.phone ?? '',
        input.avatar ?? '',
        input.avatar ?? '',
        input.meta ? 1 : null,
        input.meta ? JSON.stringify(input.meta) : null,
        input.lastPageUrl ?? '',
        input.lastPageUrl ?? '',
        row.id,
      ],
    );
    const updated = await queryOne<VRow>('SELECT * FROM lc_visitors WHERE id = ? LIMIT 1', [row.id]);
    row = updated ?? row;
  } else {
    const token = input.visitorToken?.trim() || `v_${randomHex(16)}`;
    const res = await execute(
      `INSERT INTO lc_visitors (site_id, visitor_token, external_user_id, name, email, phone, avatar, meta_json, last_page_url)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.siteId,
        token,
        input.externalUserId ?? null,
        input.name?.trim() || '访客',
        input.email?.trim() || '',
        input.phone?.trim() || '',
        input.avatar?.trim() || '',
        JSON.stringify(input.meta ?? {}),
        input.lastPageUrl?.trim() || '',
      ],
    );
    row = await queryOne<VRow>('SELECT * FROM lc_visitors WHERE id = ? LIMIT 1', [res.insertId]);
  }
  if (!row) throw new Error('访客初始化失败');
  return {
    id: row.id,
    siteId: row.site_id,
    visitorToken: row.visitor_token,
    externalUserId: row.external_user_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    avatar: row.avatar,
    meta: parseJson<Record<string, unknown>>(row.meta_json, {}),
    lastPageUrl: row.last_page_url,
    isBanned: Boolean(row.is_banned),
    lastSeenAt: row.last_seen_at,
  };
}

export async function getVisitorById(id: number): Promise<VisitorRecord | null> {
  const row = await queryOne<{
    id: number;
    site_id: number;
    visitor_token: string;
    external_user_id: string | null;
    name: string;
    email: string;
    phone: string;
    avatar: string;
    meta_json: unknown;
    last_page_url: string;
    is_banned: number;
    last_seen_at: string;
  }>('SELECT * FROM lc_visitors WHERE id = ? LIMIT 1', [id]);
  if (!row) return null;
  return {
    id: row.id,
    siteId: row.site_id,
    visitorToken: row.visitor_token,
    externalUserId: row.external_user_id,
    name: row.name,
    email: row.email,
    phone: row.phone,
    avatar: row.avatar,
    meta: parseJson<Record<string, unknown>>(row.meta_json, {}),
    lastPageUrl: row.last_page_url,
    isBanned: Boolean(row.is_banned),
    lastSeenAt: row.last_seen_at,
  };
}

function generateTicketNo(prefix: string): string {
  const d = new Date();
  const ymd = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  const clean = (prefix || 'WC').replace(/[^A-Z0-9]/gi, '').slice(0, 4).toUpperCase() || 'WC';
  return `${clean}${ymd}${rand}`;
}

export async function getOrCreateVisitorConversation(params: {
  siteId: number;
  visitorId: number;
  ticketPrefix: string;
  forceNew?: boolean;
  /** 知识库机器人（批次 F）：新会话默认 status='bot'；只有访客开聊入口传 true */
  botMode?: boolean;
}): Promise<{ id: number; ticketNo: string; isNew: boolean }> {
  if (!params.forceNew) {
    const existing = await queryOne<{ id: number; ticket_no: string }>(
      `SELECT id, ticket_no FROM lc_conversations
       WHERE site_id = ? AND visitor_id = ? AND status IN ('queued','active','offline','bot')
       ORDER BY id DESC LIMIT 1`,
      [params.siteId, params.visitorId],
    );
    if (existing) return { id: existing.id, ticketNo: existing.ticket_no, isNew: false };
  }
  const ticketNo = generateTicketNo(params.ticketPrefix);
  const res = await execute(
    `INSERT INTO lc_conversations (ticket_no, site_id, visitor_id, status, last_message_preview, queued_at)
     VALUES (?, ?, ?, ?, '', NOW())`,
    [ticketNo, params.siteId, params.visitorId, params.botMode ? 'bot' : 'queued'],
  );
  return { id: res.insertId, ticketNo, isNew: true };
}

export async function getConversationById(id: number): Promise<ConversationSummary | null> {
  const list = await queryConversations({ conversationId: id, limit: 1 });
  return list[0] ?? null;
}

export async function getConversationByTicketNo(ticketNo: string): Promise<ConversationSummary | null> {
  const list = await queryConversations({ ticketNo: ticketNo.trim().toUpperCase(), limit: 1 });
  return list[0] ?? null;
}

export async function queryConversations(opts: {
  conversationId?: number;
  ticketNo?: string;
  siteId?: number;
  /** V1.5 · 批次 6：访客档案用——只看这个访客的全部会话 */
  visitorId?: number;
  status?: 'all' | 'open' | 'queued' | 'active' | 'resolved' | 'offline' | 'bot';
  assignedMode?: 'all' | 'mine' | 'unassigned';
  agentId?: number;
  search?: string;
  limit?: number;
}): Promise<ConversationSummary[]> {
  const where: string[] = ['1=1'];
  const params: (string | number)[] = [];

  if (opts.conversationId) {
    where.push('c.id = ?');
    params.push(opts.conversationId);
  }
  if (opts.ticketNo) {
    where.push('UPPER(c.ticket_no) = ?');
    params.push(opts.ticketNo.toUpperCase());
  }
  if (opts.siteId) {
    where.push('c.site_id = ?');
    params.push(opts.siteId);
  }
  if (opts.visitorId) {
    where.push('c.visitor_id = ?');
    params.push(opts.visitorId);
  }
  if (opts.status && opts.status !== 'all') {
    if (opts.status === 'open') {
      // 人工进行中 + 「转人工过、又回到机器人」的会话（后台仍可介入）
      where.push(
        "(c.status IN ('queued','active','offline') OR (c.status = 'bot' AND c.human_handoff_at IS NOT NULL))",
      );
    } else {
      where.push('c.status = ?');
      params.push(opts.status);
    }
  }
  if (opts.assignedMode === 'mine' && opts.agentId) {
    // V1.5 · 批次 5：「与我相关」= 我负责的 + 我被 @ 进来协作的
    where.push(
      '(c.assigned_agent_id = ? OR EXISTS (SELECT 1 FROM lc_conversation_participants p WHERE p.conversation_id = c.id AND p.agent_id = ?))',
    );
    params.push(opts.agentId, opts.agentId);
  } else if (opts.assignedMode === 'unassigned') {
    where.push('c.assigned_agent_id IS NULL');
  }
  if (opts.search?.trim()) {
    const q = `%${opts.search.trim()}%`;
    where.push('(c.ticket_no LIKE ? OR v.name LIKE ? OR v.phone LIKE ? OR v.email LIKE ? OR c.last_message_preview LIKE ?)');
    params.push(q, q, q, q, q);
  }

  const limit = Math.min(Math.max(opts.limit ?? 60, 1), 200);
  const rows = await query<{
    id: number;
    ticket_no: string;
    site_id: number;
    site_key: string;
    site_name: string;
    widget_config_json: unknown;
    visitor_id: number;
    visitor_name: string;
    visitor_phone: string;
    visitor_email: string;
    visitor_external_id: string | null;
    status: ConversationStatus;
    assigned_agent_id: number | null;
    assigned_agent_name: string | null;
    unread_agent_count: number;
    unread_visitor_count: number;
    last_message_preview: string;
    last_message_at: string;
    csat_score: number | null;
    csat_comment: string;
    created_at: string;
  }>(
    `SELECT c.*, s.site_key, s.name AS site_name, s.widget_config_json,
            v.name AS visitor_name, v.phone AS visitor_phone, v.email AS visitor_email, v.external_user_id AS visitor_external_id,
            a.display_name AS assigned_agent_name
     FROM lc_conversations c
     JOIN lc_sites s ON s.id = c.site_id
     JOIN lc_visitors v ON v.id = c.visitor_id
     LEFT JOIN lc_agents a ON a.id = c.assigned_agent_id
     WHERE ${where.join(' AND ')}
     ORDER BY c.last_message_at DESC, c.id DESC
     LIMIT ${limit}`,
    params,
  );

  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const tagRows = await query<{ conversation_id: number; id: number; name: string; color: string }>(
    `SELECT ct.conversation_id, t.id, t.name, t.color
     FROM lc_conversation_tags ct
     JOIN lc_tags t ON t.id = ct.tag_id
     WHERE ct.conversation_id IN (${ids.map(() => '?').join(',')})`,
    ids,
  );
  const tagsByConv = new Map<number, TagRecord[]>();
  for (const t of tagRows) {
    const arr = tagsByConv.get(t.conversation_id) ?? [];
    arr.push({ id: t.id, name: t.name, color: t.color });
    tagsByConv.set(t.conversation_id, arr);
  }
  const participantsByConv = await listParticipantsByConversations(ids);

  return rows.map((r) => {
    const wc = parseJson<{ primaryColor?: string }>(r.widget_config_json, {});
    return {
      id: r.id,
      ticketNo: r.ticket_no,
      siteId: r.site_id,
      siteKey: r.site_key,
      siteName: r.site_name,
      siteColor: wc.primaryColor || '#2563eb',
      visitorId: r.visitor_id,
      visitorName: r.visitor_name,
      visitorPhone: r.visitor_phone,
      visitorEmail: r.visitor_email,
      visitorExternalId: r.visitor_external_id,
      status: r.status,
      assignedAgentId: r.assigned_agent_id,
      assignedAgentName: r.assigned_agent_name,
      unreadAgentCount: r.unread_agent_count,
      unreadVisitorCount: r.unread_visitor_count,
      lastMessagePreview: r.last_message_preview,
      lastMessageAt: r.last_message_at,
      csatScore: r.csat_score,
      csatComment: r.csat_comment,
      tags: tagsByConv.get(r.id) ?? [],
      participants: participantsByConv.get(r.id) ?? [],
      createdAt: r.created_at,
    };
  });
}

export async function listMessages(conversationId: number, includeInternal = false): Promise<MessageRecord[]> {
  // V1.6：LEFT JOIN lc_agents 带出客服头像与「显示头像」开关
  const rows = await query<MessageRow>(
    `SELECT m.*, a.avatar_url AS sender_avatar_url, a.show_avatar AS sender_show_avatar
     FROM lc_messages m
     LEFT JOIN lc_agents a
       ON m.sender_type = 'agent' AND a.id = CAST(m.sender_id AS UNSIGNED)
     WHERE m.conversation_id = ? ${includeInternal ? '' : 'AND m.is_internal_note = 0'}
     ORDER BY m.id ASC
     LIMIT 500`,
    [conversationId],
  );
  return rows.map(mapMessageRow);
}

type MessageRow = {
  id: number;
  conversation_id: number;
  sender_type: MessageSenderType;
  sender_id: string;
  sender_name: string;
  is_internal_note: number;
  msg_type: 'text' | 'image' | 'file' | 'system';
  content: string;
  attachments_json: unknown;
  source: MessageSource;
  edited_at: string | null;
  recalled_at: string | null;
  created_at: string;
  sender_avatar_url?: string | null;
  sender_show_avatar?: number | null;
};

function mapMessageRow(r: MessageRow): MessageRecord {
  const recalled = Boolean(r.recalled_at);
  return {
    id: r.id,
    conversationId: r.conversation_id,
    senderType: r.sender_type,
    senderId: r.sender_id,
    senderName: r.sender_name,
    isInternalNote: Boolean(r.is_internal_note),
    msgType: r.msg_type,
    // 已撤回的消息不下发原文与附件（库里仍然保留，便于审计）
    content: recalled ? '' : r.content,
    attachments: recalled ? [] : parseJson<AttachmentItem[]>(r.attachments_json, []),
    source: r.source,
    editedAt: r.edited_at ?? null,
    recalledAt: r.recalled_at ?? null,
    createdAt: r.created_at,
    // 只有客服消息带头像；空值 → 默认头像（本站 LOGO）
    senderAvatarUrl: r.sender_type === 'agent' ? resolveAvatarUrl(r.sender_avatar_url) : null,
    senderShowAvatar: r.sender_show_avatar === null || r.sender_show_avatar === undefined
      ? true
      : Boolean(r.sender_show_avatar),
  };
}

/** V1.5 · 批次 5：按 id 取单条消息（编辑 / 撤回鉴权用） */
export async function getMessageById(messageId: number): Promise<MessageRecord | null> {
  const row = await queryOne<MessageRow>('SELECT * FROM lc_messages WHERE id = ? LIMIT 1', [messageId]);
  return row ? mapMessageRow(row) : null;
}

/**
 * V1.5 · 批次 5：消息距今多少秒。
 * ⚠️ 用数据库时钟算（MySQL 是 +08 的「记录时钟」，Node 侧是 UTC），不要用 JS 的 Date 去减。
 */
export async function getMessageAgeSeconds(messageId: number): Promise<number | null> {
  const row = await queryOne<{ age: number | string | null }>(
    'SELECT TIMESTAMPDIFF(SECOND, created_at, NOW()) AS age FROM lc_messages WHERE id = ? LIMIT 1',
    [messageId],
  );
  if (!row) return null;
  return Number(row.age ?? 0);
}

/**
 * V1.5 · 批次 5：按「最后一条对访客可见的消息」重算会话预览。
 * 编辑 / 撤回后调用；返回新的预览文本。
 */
export async function refreshConversationPreview(conversationId: number): Promise<string> {
  const row = await queryOne<{
    content: string;
    msg_type: 'text' | 'image' | 'file' | 'system';
    recalled_at: string | null;
  }>(
    `SELECT content, msg_type, recalled_at FROM lc_messages
      WHERE conversation_id = ? AND is_internal_note = 0
      ORDER BY id DESC LIMIT 1`,
    [conversationId],
  );
  let preview = '';
  if (row) {
    preview = row.recalled_at
      ? '消息已撤回'
      : (row.content || (row.msg_type === 'image' ? '[图片]' : '[文件]')).replace(/\s+/g, ' ').slice(0, 200);
  }
  await execute('UPDATE lc_conversations SET last_message_preview = ? WHERE id = ?', [preview, conversationId]);
  return preview;
}

/** V1.5 · 批次 5：编辑消息正文（调用方负责鉴权与时间窗校验） */
export async function editMessageContent(messageId: number, content: string): Promise<MessageRecord> {
  await execute('UPDATE lc_messages SET content = ?, edited_at = NOW() WHERE id = ? AND recalled_at IS NULL', [
    content,
    messageId,
  ]);
  const updated = await getMessageById(messageId);
  if (!updated) throw new Error('消息不存在');
  return updated;
}

/**
 * V1.5 · 批次 5：撤回消息。
 * 正文与附件**保留在库里**（审计可查），只是打上 `recalled_at`，
 * 前端统一渲染成「该消息已撤回」，不再下发原文。
 */
export async function recallMessageById(messageId: number): Promise<MessageRecord> {
  await execute('UPDATE lc_messages SET recalled_at = NOW() WHERE id = ? AND recalled_at IS NULL', [messageId]);
  const updated = await getMessageById(messageId);
  if (!updated) throw new Error('消息不存在');
  return updated;
}

export async function addMessage(input: {
  conversationId: number;
  senderType: MessageSenderType;
  senderId?: string;
  senderName: string;
  isInternalNote?: boolean;
  msgType?: 'text' | 'image' | 'file' | 'system';
  content: string;
  attachments?: AttachmentItem[];
  source: MessageSource;
  externalMsgId?: string | null;
}): Promise<{ message: MessageRecord; duplicate: boolean }> {
  if (input.externalMsgId) {
    const dup = await queryOne<{ id: number }>(
      'SELECT id FROM lc_messages WHERE source = ? AND external_msg_id = ? LIMIT 1',
      [input.source, input.externalMsgId],
    );
    if (dup) {
      const msgs = await listMessages(input.conversationId, true);
      const found = msgs.find((m) => m.id === dup.id);
      if (found) return { message: found, duplicate: true };
    }
  }

  const msgType = input.msgType ?? (input.attachments?.length ? 'image' : 'text');
  const res = await execute(
    `INSERT INTO lc_messages
      (conversation_id, sender_type, sender_id, sender_name, is_internal_note, msg_type, content, attachments_json, source, external_msg_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      input.conversationId,
      input.senderType,
      input.senderId ?? '',
      input.senderName.slice(0, 80),
      input.isInternalNote ? 1 : 0,
      msgType,
      input.content,
      JSON.stringify(input.attachments ?? []),
      input.source,
      input.externalMsgId ?? null,
    ],
  );

  if (!input.isInternalNote && input.senderType !== 'system') {
    const productAtt = input.attachments?.find((a) => a.productCard);
    const fallbackPreview = productAtt?.productCard
      ? `[商品卡片] ${productAtt.productCard.title}`
      : msgType === 'image'
        ? '[图片]'
        : '[文件]';
    const preview = (input.content || fallbackPreview).replace(/\s+/g, ' ').slice(0, 200);
    if (input.senderType === 'visitor') {
      await execute(
        `UPDATE lc_conversations
         SET unread_agent_count = CASE WHEN status = 'bot' THEN unread_agent_count ELSE unread_agent_count + 1 END,
             last_message_preview = ?,
             last_message_at = NOW(),
             queued_at = CASE WHEN status = 'resolved' THEN NOW() ELSE queued_at END,
             status = CASE WHEN status = 'resolved' THEN 'queued' ELSE status END
         WHERE id = ?`,
        [preview, input.conversationId],
      );
    } else if (input.senderType === 'agent') {
      await execute(
        `UPDATE lc_conversations
         SET unread_agent_count = 0,
             unread_visitor_count = unread_visitor_count + 1,
             last_message_preview = ?,
             last_message_at = NOW(),
             first_response_at = COALESCE(first_response_at, NOW()),
             status = CASE WHEN status IN ('queued','offline','bot') THEN 'active' ELSE status END
         WHERE id = ?`,
        [preview, input.conversationId],
      );
    } else if (input.senderType === 'bot') {
      // 机器人回复：只更新预览 / 访客未读，不动人工未读、首响时间与会话状态
      await execute(
        `UPDATE lc_conversations
         SET unread_visitor_count = unread_visitor_count + 1,
             last_message_preview = ?,
             last_message_at = NOW()
         WHERE id = ?`,
        [preview, input.conversationId],
      );
    }
  }

  const row = await queryOne<MessageRow>('SELECT * FROM lc_messages WHERE id = ? LIMIT 1', [res.insertId]);

  if (!row) throw new Error('消息保存失败');
  return {
    duplicate: false,
    message: mapMessageRow(row),
  };
}

/** 机器人会话转人工：原子地 bot → queued，并让人工未读至少为 1（提醒工作台） */
export async function handoffBotConversation(conversationId: number): Promise<boolean> {
  const res = await execute(
    `UPDATE lc_conversations
        SET status = 'queued', queued_at = NOW(), assigned_agent_id = NULL, assigned_at = NULL,
            unread_agent_count = GREATEST(unread_agent_count, 1),
            human_handoff_at = COALESCE(human_handoff_at, NOW())
      WHERE id = ? AND status = 'bot'`,
    [conversationId],
  );
  return res.affectedRows > 0;
}

/**
 * 访客结束人工客服 → 回到机器人。
 * 保留 human_handoff_at（desk 的「进行中」据此仍显示这类 bot 会话，人工可继续后台介入）。
 */
export async function resumeBotConversation(conversationId: number): Promise<boolean> {
  const res = await execute(
    `UPDATE lc_conversations
        SET status = 'bot', queued_at = NULL, assigned_agent_id = NULL, assigned_at = NULL,
            unread_agent_count = 0,
            human_handoff_at = COALESCE(human_handoff_at, NOW())
      WHERE id = ? AND status IN ('queued','active','offline')`,
    [conversationId],
  );
  return res.affectedRows > 0;
}

/** 最近一条访客消息（转人工通知 / 离线工单内容用） */
export async function getLastVisitorMessage(conversationId: number): Promise<MessageRecord | null> {
  const row = await queryOne<MessageRow>(
    `SELECT * FROM lc_messages
      WHERE conversation_id = ? AND sender_type = 'visitor' AND is_internal_note = 0
      ORDER BY id DESC LIMIT 1`,
    [conversationId],
  );
  return row ? mapMessageRow(row) : null;
}

export async function claimConversation(conversationId: number, agentId: number): Promise<void> {
  await execute(
    `UPDATE lc_conversations
     SET assigned_agent_id = ?, assigned_at = NOW(),
         status = CASE WHEN status IN ('queued','bot') THEN 'active' ELSE status END
     WHERE id = ?`,
    [agentId, conversationId],
  );
}

export async function markAgentRead(conversationId: number): Promise<void> {
  await execute('UPDATE lc_conversations SET unread_agent_count = 0 WHERE id = ?', [conversationId]);
}

export async function markVisitorRead(conversationId: number): Promise<void> {
  await execute('UPDATE lc_conversations SET unread_visitor_count = 0 WHERE id = ?', [conversationId]);
}

export async function setConversationStatus(
  conversationId: number,
  status: ConversationStatus,
): Promise<void> {
  await execute(
    `UPDATE lc_conversations
     SET status = ?, resolved_at = CASE WHEN ? = 'resolved' THEN NOW() ELSE resolved_at END
     WHERE id = ?`,
    [status, status, conversationId],
  );
}

export async function saveCsat(conversationId: number, score: number, comment: string): Promise<void> {
  const s = Math.max(1, Math.min(5, Math.round(score)));
  await execute('UPDATE lc_conversations SET csat_score = ?, csat_comment = ? WHERE id = ?', [
    s,
    comment.slice(0, 500),
    conversationId,
  ]);
}

export async function upsertConversationBinding(input: {
  conversationId: number;
  channelId: number;
  externalChatId: string;
  externalThreadId?: string;
  externalMsgId?: string;
}): Promise<void> {
  await execute(
    `INSERT INTO lc_conversation_bindings (conversation_id, channel_id, external_chat_id, external_thread_id, external_msg_id)
     VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE conversation_id = VALUES(conversation_id), external_msg_id = IF(VALUES(external_msg_id) <> '', VALUES(external_msg_id), external_msg_id)`,
    [
      input.conversationId,
      input.channelId,
      input.externalChatId.slice(0, 191),
      (input.externalThreadId ?? '').slice(0, 191),
      (input.externalMsgId ?? '').slice(0, 191),
    ],
  );
}

export async function findConversationIdByBinding(params: {
  channelId: number;
  externalChatId?: string;
  externalThreadId?: string;
  replyToMsgId?: string;
}): Promise<number | null> {
  if (params.replyToMsgId) {
    const byMsg = await queryOne<{ conversation_id: number }>(
      'SELECT conversation_id FROM lc_conversation_bindings WHERE channel_id = ? AND external_msg_id = ? ORDER BY updated_at DESC LIMIT 1',
      [params.channelId, params.replyToMsgId],
    );
    if (byMsg) return byMsg.conversation_id;
  }
  if (params.externalChatId && params.externalThreadId) {
    const byThread = await queryOne<{ conversation_id: number }>(
      'SELECT conversation_id FROM lc_conversation_bindings WHERE channel_id = ? AND external_chat_id = ? AND external_thread_id = ? LIMIT 1',
      [params.channelId, params.externalChatId, params.externalThreadId],
    );
    if (byThread) return byThread.conversation_id;
  }
  if (params.externalChatId) {
    const byChat = await queryOne<{ conversation_id: number }>(
      `SELECT b.conversation_id
       FROM lc_conversation_bindings b
       JOIN lc_conversations c ON c.id = b.conversation_id
       WHERE b.channel_id = ? AND b.external_chat_id = ? AND b.external_thread_id = '' AND c.status <> 'resolved'
       ORDER BY b.updated_at DESC LIMIT 1`,
      [params.channelId, params.externalChatId],
    );
    if (byChat) return byChat.conversation_id;
  }
  return null;
}

export async function listTags(): Promise<TagRecord[]> {
  return query<TagRecord>('SELECT id, name, color FROM lc_tags ORDER BY id ASC');
}

export async function createTag(name: string, color = '#3b82f6'): Promise<TagRecord> {
  const clean = name.trim().slice(0, 40);
  if (!clean) throw new Error('标签名不能为空');
  const res = await execute('INSERT INTO lc_tags (name, color) VALUES (?, ?)', [clean, color]);
  return { id: res.insertId, name: clean, color };
}

export async function deleteTag(id: number): Promise<void> {
  await execute('DELETE FROM lc_tags WHERE id = ?', [id]);
}

export async function toggleConversationTag(conversationId: number, tagId: number, attach: boolean): Promise<void> {
  if (attach) {
    await execute('INSERT IGNORE INTO lc_conversation_tags (conversation_id, tag_id) VALUES (?, ?)', [
      conversationId,
      tagId,
    ]);
  } else {
    await execute('DELETE FROM lc_conversation_tags WHERE conversation_id = ? AND tag_id = ?', [
      conversationId,
      tagId,
    ]);
  }
}

export async function listCannedResponses(siteId?: number | null): Promise<CannedResponseRecord[]> {
  const rows = siteId
    ? await query<{
        id: number;
        site_id: number | null;
        shortcut: string;
        title: string;
        content: string;
        category: string;
        sort_order: number;
      }>('SELECT * FROM lc_canned_responses WHERE site_id IS NULL OR site_id = ? ORDER BY sort_order ASC, id ASC', [
        siteId,
      ])
    : await query<{
        id: number;
        site_id: number | null;
        shortcut: string;
        title: string;
        content: string;
        category: string;
        sort_order: number;
      }>('SELECT * FROM lc_canned_responses ORDER BY sort_order ASC, id ASC');

  return rows.map((r) => ({
    id: r.id,
    siteId: r.site_id,
    shortcut: r.shortcut,
    title: r.title,
    content: r.content,
    category: r.category,
    sortOrder: r.sort_order,
  }));
}

export async function createCannedResponse(input: {
  siteId?: number | null;
  shortcut: string;
  title: string;
  content: string;
  category?: string;
}): Promise<CannedResponseRecord> {
  const res = await execute(
    `INSERT INTO lc_canned_responses (site_id, shortcut, title, content, category)
     VALUES (?, ?, ?, ?, ?)`,
    [
      input.siteId ?? null,
      input.shortcut.trim().replace(/^[#/]+/, '').slice(0, 40),
      input.title.trim().slice(0, 80),
      input.content.trim(),
      (input.category || '通用').trim().slice(0, 40),
    ],
  );
  return {
    id: res.insertId,
    siteId: input.siteId ?? null,
    shortcut: input.shortcut.trim(),
    title: input.title.trim(),
    content: input.content.trim(),
    category: input.category || '通用',
    sortOrder: 0,
  };
}

export async function deleteCannedResponse(id: number): Promise<void> {
  await execute('DELETE FROM lc_canned_responses WHERE id = ?', [id]);
}
