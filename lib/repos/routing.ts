import { execute, query, queryOne } from '../db';
import { publishChatEvent, publishDeskEvent } from '../realtime';
import { addMessage } from './conversations';

/**
 * V1.5 · 批次 3：客服状态 + 智能分配
 * ------------------------------------------------------------
 * - `listAgentLoads` / `pickAgent`：按站点统计每位客服的当前接待量并挑人；
 * - `assignQueuedConversation` / `transferConversation` / `requeueConversation`：
 *   全部走「带前置条件的原子 UPDATE」，多实例并发也不会把同一会话分给两个人；
 * - `runRoutingSweep`：定时任务（instrumentation.ts 里每 15 秒跑一次），
 *   做三件事：① 离线/离开客服的未响应会话转走或退回队列；② 超时未首响转走或退回队列；
 *   ③ 按站点 routing_mode 把排队会话自动分给可用客服；
 * - `getQueueInfo`：访客侧「当前排队第 N 位」。
 *
 * 约定：
 *  - `lc_agent_sites` 里**没有任何行**的客服视为「可接待所有站点」（兼容老数据）；
 *  - 只有**访客发过至少一条消息**的会话才会被自动分配 / 超时转接，避免访客只是打开了
 *    聊天窗就占用客服名额、也避免系统消息刷屏；
 *  - `reassign_count` 是防乒乓阀门：达到上限（MAX_REASSIGN）后不再自动流转，留在队列里等人工接单。
 */

export type RoutingMode = 'manual' | 'round_robin' | 'least_busy';

export const MAX_REASSIGN = 3;

/** 读回数据库里真实写入的 assigned_at（避免 Node 时区与 MySQL NOW() 不一致导致轮询顺序错乱） */
async function readAssignedAt(conversationId: number): Promise<string | null> {
  const row = await queryOne<{ assigned_at: string | null }>(
    'SELECT assigned_at FROM lc_conversations WHERE id = ? LIMIT 1',
    [conversationId],
  );
  return row?.assigned_at ?? null;
}

export interface AgentLoad {
  id: number;
  username: string;
  displayName: string;
  role: 'owner' | 'admin' | 'agent';
  status: 'online' | 'away' | 'offline';
  isActive: boolean;
  maxConcurrentChats: number;
  /** 当前未结束（queued / active）的会话数 */
  openCount: number;
  lastAssignedAt: string | null;
}

interface AgentLoadRow {
  id: number;
  username: string;
  display_name: string;
  role: 'owner' | 'admin' | 'agent';
  status: 'online' | 'away' | 'offline';
  is_active: number;
  max_concurrent_chats: number;
  open_count: number | string;
  last_assigned_at: string | null;
}

function mapLoad(row: AgentLoadRow): AgentLoad {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    isActive: Boolean(row.is_active),
    maxConcurrentChats: Number(row.max_concurrent_chats) || 10,
    openCount: Number(row.open_count) || 0,
    lastAssignedAt: row.last_assigned_at ?? null,
  };
}

/** 客服实时接待量（可按站点过滤；站点过滤遵循「无 lc_agent_sites 行 = 全站点」） */
export async function listAgentLoads(siteId?: number): Promise<AgentLoad[]> {
  const params: (string | number)[] = [];
  let siteClause = '';
  if (siteId) {
    siteClause = ` AND (
        NOT EXISTS (SELECT 1 FROM lc_agent_sites s WHERE s.agent_id = a.id)
        OR EXISTS (SELECT 1 FROM lc_agent_sites s2 WHERE s2.agent_id = a.id AND s2.site_id = ?)
      )`;
    params.push(siteId);
  }
  const rows = await query<AgentLoadRow>(
    `SELECT a.id, a.username, a.display_name, a.role, a.status, a.is_active, a.max_concurrent_chats,
            (SELECT COUNT(*) FROM lc_conversations c
              WHERE c.assigned_agent_id = a.id AND c.status IN ('queued','active')) AS open_count,
            (SELECT MAX(c2.assigned_at) FROM lc_conversations c2
              WHERE c2.assigned_agent_id = a.id) AS last_assigned_at
       FROM lc_agents a
      WHERE 1 = 1${siteClause}
      ORDER BY a.id ASC`,
    params,
  );
  return rows.map(mapLoad);
}

/** 某位客服当前是否还能再接一单 */
export function isAgentEligible(a: AgentLoad): boolean {
  return a.isActive && a.status === 'online' && a.openCount < a.maxConcurrentChats;
}

function byLastAssigned(a: AgentLoad, b: AgentLoad): number {
  const av = a.lastAssignedAt;
  const bv = b.lastAssignedAt;
  if (av === bv) return a.id - b.id;
  if (av === null) return -1; // 从未接过单的人优先
  if (bv === null) return 1;
  return av < bv ? -1 : 1;
}

/**
 * 挑一位可用客服：
 * - round_robin：最久没接单的优先（从未接单的最优先），同级按 id；
 * - least_busy：当前接待量最少的优先，同级按「最久没接单」，再按 id。
 */
export function pickAgent(mode: RoutingMode, loads: AgentLoad[], excludeIds: number[] = []): AgentLoad | null {
  if (mode === 'manual') return null;
  const exclude = new Set(excludeIds);
  const eligible = loads.filter((a) => isAgentEligible(a) && !exclude.has(a.id));
  if (eligible.length === 0) return null;
  eligible.sort((a, b) => {
    if (mode === 'least_busy' && a.openCount !== b.openCount) return a.openCount - b.openCount;
    return byLastAssigned(a, b);
  });
  return eligible[0];
}

/** 队列 → 客服：只有「仍在排队且无人接手」时才成功 */
export async function assignQueuedConversation(conversationId: number, agentId: number): Promise<boolean> {
  const res = await execute(
    `UPDATE lc_conversations
        SET assigned_agent_id = ?, assigned_at = NOW(),
            status = CASE WHEN status = 'queued' THEN 'active' ELSE status END
      WHERE id = ? AND assigned_agent_id IS NULL AND status IN ('queued','active')`,
    [agentId, conversationId],
  );
  return res.affectedRows > 0;
}

/** 客服 A → 客服 B：只有「当前仍归 A」时才成功 */
export async function transferConversation(
  conversationId: number,
  fromAgentId: number,
  toAgentId: number,
): Promise<boolean> {
  const res = await execute(
    `UPDATE lc_conversations
        SET assigned_agent_id = ?, assigned_at = NOW(),
            reassign_count = reassign_count + 1,
            status = CASE WHEN status IN ('queued','offline') THEN 'active' ELSE status END
      WHERE id = ? AND assigned_agent_id = ? AND status IN ('queued','active')`,
    [toAgentId, conversationId, fromAgentId],
  );
  return res.affectedRows > 0;
}

/** 客服 → 退回队列：只有「当前仍归该客服」时才成功 */
export async function requeueConversation(conversationId: number, fromAgentId: number): Promise<boolean> {
  const res = await execute(
    `UPDATE lc_conversations
        SET assigned_agent_id = NULL, assigned_at = NULL, queued_at = NOW(),
            reassign_count = reassign_count + 1,
            status = 'queued'
      WHERE id = ? AND assigned_agent_id = ? AND status IN ('queued','active')`,
    [conversationId, fromAgentId],
  );
  return res.affectedRows > 0;
}

/** 写一条系统消息并把「消息 + 会话变更」推给聊天窗和工作台 */
export async function publishAssignmentNotice(
  conversationId: number,
  siteId: number,
  content: string,
  payload: Record<string, unknown>,
): Promise<void> {
  const { message } = await addMessage({
    conversationId,
    senderType: 'system',
    senderName: '系统',
    msgType: 'system',
    content,
    source: 'desk',
  });
  await publishChatEvent(conversationId, { type: 'message.created', siteId, payload: { message } });
  await publishChatEvent(conversationId, { type: 'conversation.updated', siteId, payload });
  await publishDeskEvent({ type: 'conversation.updated', conversationId, siteId, payload });
}

export interface QueueInfo {
  status: string;
  queued: boolean;
  /** 在队列中的位置（1 = 下一个被接待）；不在队列时为 0 */
  position: number;
  /** 该站点排队总人数 */
  waitingCount: number;
  assignedAgentName: string | null;
}

/** 访客侧排队信息 */
export async function getQueueInfo(conversationId: number, siteId: number): Promise<QueueInfo | null> {
  const conv = await queryOne<{
    id: number;
    status: string;
    assigned_agent_id: number | null;
    queue_key: string | null;
    agent_name: string | null;
  }>(
    `SELECT c.id, c.status, c.assigned_agent_id,
            COALESCE(c.queued_at, c.created_at) AS queue_key,
            a.display_name AS agent_name
       FROM lc_conversations c
       LEFT JOIN lc_agents a ON a.id = c.assigned_agent_id
      WHERE c.id = ? AND c.site_id = ?
      LIMIT 1`,
    [conversationId, siteId],
  );
  if (!conv) return null;

  const waitingCountRow = await queryOne<{ c: number | string }>(
    `SELECT COUNT(*) AS c FROM lc_conversations
      WHERE site_id = ? AND status = 'queued' AND assigned_agent_id IS NULL`,
    [siteId],
  );
  const waitingCount = Number(waitingCountRow?.c ?? 0);

  let position = 0;
  if (conv.status === 'queued' && conv.assigned_agent_id === null && conv.queue_key) {
    const posRow = await queryOne<{ c: number | string }>(
      `SELECT COUNT(*) AS c FROM lc_conversations
        WHERE site_id = ? AND status = 'queued' AND assigned_agent_id IS NULL
          AND ( COALESCE(queued_at, created_at) < ?
                OR (COALESCE(queued_at, created_at) = ? AND id <= ?) )`,
      [siteId, conv.queue_key, conv.queue_key, conv.id],
    );
    position = Number(posRow?.c ?? 0);
  }

  return {
    status: conv.status,
    queued: conv.status === 'queued' && conv.assigned_agent_id === null,
    position,
    waitingCount,
    assignedAgentName: conv.agent_name ?? null,
  };
}

interface SiteRoutingRow {
  id: number;
  routing_mode: RoutingMode;
  auto_transfer_sec: number | null;
}

interface StaleRow {
  id: number;
  ticket_no: string;
  assigned_agent_id: number;
  reassign_count: number;
  agent_name: string;
  agent_status: string;
  agent_active: number;
}

interface QueuedRow {
  id: number;
  ticket_no: string;
}

export interface SweepResult {
  assigned: number;
  transferred: number;
  requeued: number;
}

/**
 * 定时清扫：超时/离线转接 + 排队自动分配。幂等、可重复执行。
 * 单个站点出错不影响其它站点（整轮 try/catch 兜底）。
 */
export async function runRoutingSweep(): Promise<SweepResult> {
  const result: SweepResult = { assigned: 0, transferred: 0, requeued: 0 };
  const sites = await query<SiteRoutingRow>(
    `SELECT id, routing_mode, auto_transfer_sec FROM lc_sites WHERE is_active = 1 ORDER BY id ASC`,
  );

  for (const site of sites) {
    try {
      const autoTransferSec = Math.max(0, Number(site.auto_transfer_sec ?? 120) || 0);
      const loads = await listAgentLoads(site.id);
      // 注意：必须直接引用 loads 里的对象，这样下面的增减会立刻影响后续 pickAgent 的判断
      const loadById = new Map<number, AgentLoad>(loads.map((l) => [l.id, l]));

      // ① + ② 已分配但「客服不在线」或「超时未首响」的会话
      const stale = await query<StaleRow>(
        `SELECT c.id, c.ticket_no, c.assigned_agent_id, c.reassign_count,
                a.display_name AS agent_name, a.status AS agent_status, a.is_active AS agent_active
           FROM lc_conversations c
           JOIN lc_agents a ON a.id = c.assigned_agent_id
          WHERE c.site_id = ?
            AND c.status IN ('queued','active')
            AND c.assigned_agent_id IS NOT NULL
            AND c.first_response_at IS NULL
            AND c.reassign_count < ${MAX_REASSIGN}
            AND EXISTS (SELECT 1 FROM lc_messages m
                         WHERE m.conversation_id = c.id AND m.sender_type = 'visitor')
            AND ( a.status <> 'online' OR a.is_active = 0
                  ${
                    autoTransferSec > 0
                      ? `OR (c.assigned_at IS NOT NULL AND c.assigned_at < DATE_SUB(NOW(), INTERVAL ${Math.floor(
                          autoTransferSec,
                        )} SECOND))`
                      : ''
                  } )
          ORDER BY c.assigned_at ASC, c.id ASC
          LIMIT 50`,
        [site.id],
      );

      for (const row of stale) {
        const current = loadById.get(row.assigned_agent_id);
        const offline = row.agent_status !== 'online' || !row.agent_active;
        // 离线 / 超时都优先「直接转给另一位在线客服」；没人可接（或 manual 模式）才退回队列，
        // 否则会出现「重新排队 + 立刻又被分配」两条系统消息，访客体验割裂。
        const target = pickAgent(site.routing_mode, loads, [row.assigned_agent_id]);

        if (target && (await transferConversation(row.id, row.assigned_agent_id, target.id))) {
          result.transferred += 1;
          if (current) current.openCount = Math.max(0, current.openCount - 1);
          target.openCount += 1;
          // 必须读「转接之后」落库的 assigned_at（MySQL NOW()），否则轮询顺序会错乱
          target.lastAssignedAt = (await readAssignedAt(row.id)) ?? target.lastAssignedAt;
          await publishAssignmentNotice(
            row.id,
            site.id,
            offline
              ? `客服「${row.agent_name}」暂时无法接待，已为您转接客服「${target.displayName}」。`
              : `客服「${row.agent_name}」超时未响应，已为您转接客服「${target.displayName}」。`,
            { assignedAgentId: target.id, assignedAgentName: target.displayName, reason: 'transfer' },
          );
          continue;
        }

        if (await requeueConversation(row.id, row.assigned_agent_id)) {
          result.requeued += 1;
          if (current) current.openCount = Math.max(0, current.openCount - 1);
          await publishAssignmentNotice(
            row.id,
            site.id,
            offline
              ? `客服「${row.agent_name}」暂时离线，已为您重新排队，其他客服将尽快接入。`
              : `等待超时，已为您重新排队，其他客服将尽快接入。`,
            { assignedAgentId: null, assignedAgentName: null, reason: 'requeue' },
          );
        }
      }

      // ③ 排队会话自动分配（manual 模式不做）
      if (site.routing_mode === 'manual') continue;

      const queued = await query<QueuedRow>(
        `SELECT c.id, c.ticket_no
           FROM lc_conversations c
          WHERE c.site_id = ?
            AND c.status = 'queued'
            AND c.assigned_agent_id IS NULL
            AND c.reassign_count < ${MAX_REASSIGN}
            AND EXISTS (SELECT 1 FROM lc_messages m
                         WHERE m.conversation_id = c.id AND m.sender_type = 'visitor')
          ORDER BY COALESCE(c.queued_at, c.created_at) ASC, c.id ASC
          LIMIT 50`,
        [site.id],
      );

      for (const row of queued) {
        const agent = pickAgent(site.routing_mode, loads);
        if (!agent) break; // 没有可用客服了，剩下的继续排队
        if (!(await assignQueuedConversation(row.id, agent.id))) continue;
        result.assigned += 1;
        agent.openCount += 1;
        agent.lastAssignedAt = (await readAssignedAt(row.id)) ?? agent.lastAssignedAt;
        await publishAssignmentNotice(
          row.id,
          site.id,
          `已为您分配客服「${agent.displayName}」，正在为您接入。`,
          { assignedAgentId: agent.id, assignedAgentName: agent.displayName, reason: 'assign' },
        );
      }
    } catch (err) {
      console.error(`[waachat] routing sweep failed site#${site.id}:`, err);
    }
  }

  // 让工作台立刻刷新排队/接待量（客服状态变化、分配结果）
  if (result.assigned + result.transferred + result.requeued > 0) {
    void publishDeskEvent({ type: 'queue.updated', payload: { ...result } }).catch(() => {});
  }

  return result;
}

export interface ClaimResult {
  ok: boolean;
  message?: string;
  /** 是否发生了归属变化（用于决定要不要写系统消息） */
  changed?: boolean;
  previousAgentId?: number | null;
  previousAgentName?: string | null;
  siteId?: number;
}

/**
 * 工作台手动接单 / 转接：
 *  - 校验目标客服存在、启用、未超接待上限；
 *  - 原子 UPDATE（带上「之前归属」前置条件），与定时清扫并发时不会互相覆盖。
 */
export async function claimForAgent(conversationId: number, agentId: number): Promise<ClaimResult> {
  const conv = await queryOne<{
    id: number;
    site_id: number;
    status: string;
    assigned_agent_id: number | null;
    agent_name: string | null;
  }>(
    `SELECT c.id, c.site_id, c.status, c.assigned_agent_id, a.display_name AS agent_name
       FROM lc_conversations c
       LEFT JOIN lc_agents a ON a.id = c.assigned_agent_id
      WHERE c.id = ? LIMIT 1`,
    [conversationId],
  );
  if (!conv) return { ok: false, message: '会话不存在' };
  if (conv.status === 'resolved') return { ok: false, message: '会话已结束，无法接单' };
  if (conv.assigned_agent_id === agentId) {
    return { ok: true, changed: false, siteId: conv.site_id };
  }

  const loads = await listAgentLoads();
  const target = loads.find((a) => a.id === agentId);
  if (!target) return { ok: false, message: '客服不存在或已停用' };
  if (!target.isActive) return { ok: false, message: '该客服已停用' };
  if (target.openCount >= target.maxConcurrentChats) {
    return {
      ok: false,
      message: `「${target.displayName}」当前接待量已达上限（${target.openCount}/${target.maxConcurrentChats}）`,
    };
  }

  const res = await execute(
    `UPDATE lc_conversations
        SET assigned_agent_id = ?, assigned_at = NOW(),
            status = CASE WHEN status IN ('queued','offline','bot') THEN 'active' ELSE status END
      WHERE id = ? AND status IN ('queued','active','offline','bot')
        AND (assigned_agent_id IS NULL OR assigned_agent_id = ?)`,
    [agentId, conversationId, conv.assigned_agent_id ?? -1],
  );
  if (res.affectedRows === 0) {
    return { ok: false, message: '会话刚被分配给其他客服，请刷新后重试' };
  }

  return {
    ok: true,
    changed: true,
    previousAgentId: conv.assigned_agent_id,
    previousAgentName: conv.agent_name,
    siteId: conv.site_id,
  };
}

const globalForRouting = globalThis as unknown as {
  __waachatRoutingTimer?: ReturnType<typeof setInterval>;
  __waachatRoutingRunning?: boolean;
};

export const ROUTING_SWEEP_INTERVAL_MS = 15_000;

/** 启动定时清扫（幂等；多实例各自跑，数据库层有原子条件保护） */
export function startRoutingWorker(): void {
  if (globalForRouting.__waachatRoutingTimer) return;
  globalForRouting.__waachatRoutingTimer = setInterval(() => {
    if (globalForRouting.__waachatRoutingRunning) return;
    globalForRouting.__waachatRoutingRunning = true;
    void runRoutingSweep()
      .catch((err) => console.error('[waachat] routing sweep error:', err))
      .finally(() => {
        globalForRouting.__waachatRoutingRunning = false;
      });
  }, ROUTING_SWEEP_INTERVAL_MS);
  if (typeof globalForRouting.__waachatRoutingTimer.unref === 'function') {
    globalForRouting.__waachatRoutingTimer.unref();
  }
}

/** 立刻跑一轮（客服状态变化、管理员改了分配策略后调用） */
export async function triggerRoutingSweep(): Promise<SweepResult> {
  return runRoutingSweep();
}
