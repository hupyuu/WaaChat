import { execute, query, queryOne } from '../db';

/**
 * V1.5 · 批次 5：@同事 / 多客服同会话
 * ------------------------------------------------------------
 * 「负责人」仍然是 `lc_conversations.assigned_agent_id`（决定归属、接待量、报表口径）；
 * 这里存的是**协作人**——被 @ 进来的同事可以一起回复、看到同一个会话，
 * 但不会抢走负责人、也不会改变报表归属。
 *
 * 约定：
 *  - 邀请是幂等的（主键 `(conversation_id, agent_id)`，`INSERT IGNORE`）；
 *  - 负责人在被邀请后**自动**成为参与者（方便列表筛选「与我相关」）；
 *  - 只允许邀请在职（`is_active = 1`）客服。
 */

export interface ParticipantRecord {
  conversationId: number;
  agentId: number;
  displayName: string;
  status: 'online' | 'away' | 'offline';
  invitedByAgentId: number | null;
  createdAt: string;
}

type Row = {
  conversation_id: number;
  agent_id: number;
  display_name: string;
  status: 'online' | 'away' | 'offline';
  invited_by_agent_id: number | null;
  created_at: string;
};

const BASE_SQL = `SELECT p.conversation_id, p.agent_id, a.display_name, a.status, p.invited_by_agent_id, p.created_at
                    FROM lc_conversation_participants p
                    JOIN lc_agents a ON a.id = p.agent_id`;

function map(r: Row): ParticipantRecord {
  return {
    conversationId: r.conversation_id,
    agentId: r.agent_id,
    displayName: r.display_name,
    status: r.status,
    invitedByAgentId: r.invited_by_agent_id,
    createdAt: r.created_at,
  };
}

export async function listParticipants(conversationId: number): Promise<ParticipantRecord[]> {
  const rows = await query<Row>(`${BASE_SQL} WHERE p.conversation_id = ? ORDER BY p.created_at ASC, p.agent_id ASC`, [
    conversationId,
  ]);
  return rows.map(map);
}

/** 批量取多个会话的协作人（工作台列表用，避免 N+1） */
export async function listParticipantsByConversations(
  conversationIds: number[],
): Promise<Map<number, ParticipantRecord[]>> {
  const out = new Map<number, ParticipantRecord[]>();
  if (conversationIds.length === 0) return out;
  const rows = await query<Row>(
    `${BASE_SQL} WHERE p.conversation_id IN (${conversationIds.map(() => '?').join(',')})
     ORDER BY p.created_at ASC, p.agent_id ASC`,
    conversationIds,
  );
  for (const r of rows) {
    const arr = out.get(r.conversation_id) ?? [];
    arr.push(map(r));
    out.set(r.conversation_id, arr);
  }
  return out;
}

export async function isParticipant(conversationId: number, agentId: number): Promise<boolean> {
  const row = await queryOne<{ c: number }>(
    'SELECT COUNT(*) AS c FROM lc_conversation_participants WHERE conversation_id = ? AND agent_id = ?',
    [conversationId, agentId],
  );
  return Number(row?.c ?? 0) > 0;
}

/** @returns true 表示本次真的新增了（false = 已经是协作人） */
export async function addParticipant(
  conversationId: number,
  agentId: number,
  invitedByAgentId: number | null,
): Promise<boolean> {
  const res = await execute(
    `INSERT IGNORE INTO lc_conversation_participants (conversation_id, agent_id, invited_by_agent_id)
     VALUES (?, ?, ?)`,
    [conversationId, agentId, invitedByAgentId],
  );
  return res.affectedRows > 0;
}

export async function removeParticipant(conversationId: number, agentId: number): Promise<boolean> {
  const res = await execute('DELETE FROM lc_conversation_participants WHERE conversation_id = ? AND agent_id = ?', [
    conversationId,
    agentId,
  ]);
  return res.affectedRows > 0;
}

/** 某位客服参与（负责人或协作人）的会话 id，用于「与我相关」筛选兜底 */
export async function listParticipatingConversationIds(agentId: number, limit = 500): Promise<number[]> {
  const rows = await query<{ conversation_id: number }>(
    'SELECT conversation_id FROM lc_conversation_participants WHERE agent_id = ? ORDER BY conversation_id DESC LIMIT ?',
    [agentId, Math.max(1, Math.min(1000, limit))],
  );
  return rows.map((r) => r.conversation_id);
}
