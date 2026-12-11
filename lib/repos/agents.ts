import { hashPassword, verifyPassword } from '../crypto';
import { execute, query, queryOne } from '../db';

export interface AgentRow {
  id: number;
  username: string;
  password_hash: string;
  display_name: string;
  role: 'owner' | 'admin' | 'agent';
  status: 'online' | 'away' | 'offline';
  max_concurrent_chats: number;
  is_active: number;
  im_identities_json: Record<string, string> | string | null;
  created_at: string;
  updated_at: string;
}

export interface AgentPublic {
  id: number;
  username: string;
  displayName: string;
  role: 'owner' | 'admin' | 'agent';
  status: 'online' | 'away' | 'offline';
  maxConcurrentChats: number;
  isActive: boolean;
  imIdentities: Record<string, string>;
  createdAt: string;
}

function parseJsonObj(raw: unknown): Record<string, string> {
  if (!raw) return {};
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as Record<string, string>;
    } catch {
      return {};
    }
  }
  if (typeof raw === 'object') return raw as Record<string, string>;
  return {};
}

export function toAgentPublic(row: AgentRow): AgentPublic {
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    maxConcurrentChats: row.max_concurrent_chats,
    isActive: Boolean(row.is_active),
    imIdentities: parseJsonObj(row.im_identities_json),
    createdAt: row.created_at,
  };
}

export async function countAgents(): Promise<number> {
  const row = await queryOne<{ cnt: number }>('SELECT COUNT(*) AS cnt FROM lc_agents');
  return Number(row?.cnt ?? 0);
}

export async function listAgents(): Promise<AgentPublic[]> {
  const rows = await query<AgentRow>('SELECT * FROM lc_agents ORDER BY id ASC');
  return rows.map(toAgentPublic);
}

export async function findAgentById(id: number): Promise<AgentPublic | null> {
  const row = await queryOne<AgentRow>('SELECT * FROM lc_agents WHERE id = ? LIMIT 1', [id]);
  return row ? toAgentPublic(row) : null;
}

export async function authenticateAgent(username: string, password: string): Promise<AgentPublic | null> {
  const row = await queryOne<AgentRow>('SELECT * FROM lc_agents WHERE username = ? LIMIT 1', [username.trim()]);
  if (!row || !row.is_active) return null;
  if (!verifyPassword(password, row.password_hash)) return null;
  return toAgentPublic(row);
}

export async function createAgent(input: {
  username: string;
  password: string;
  displayName: string;
  role: 'owner' | 'admin' | 'agent';
  maxConcurrentChats?: number;
  imIdentities?: Record<string, string>;
}): Promise<AgentPublic> {
  const username = input.username.trim();
  if (!/^[a-zA-Z0-9_.-]{3,40}$/.test(username)) {
    throw new Error('用户名须为 3-40 位字母、数字或 _.-');
  }
  if (input.password.length < 6) {
    throw new Error('密码至少 6 位');
  }
  const existing = await queryOne<{ id: number }>('SELECT id FROM lc_agents WHERE username = ? LIMIT 1', [username]);
  if (existing) throw new Error('用户名已存在');

  const res = await execute(
    `INSERT INTO lc_agents (username, password_hash, display_name, role, max_concurrent_chats, im_identities_json)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      username,
      hashPassword(input.password),
      input.displayName.trim() || username,
      input.role,
      input.maxConcurrentChats ?? 10,
      JSON.stringify(input.imIdentities ?? {}),
    ],
  );
  const created = await findAgentById(res.insertId);
  if (!created) throw new Error('创建客服失败');
  return created;
}

export async function updateAgent(
  id: number,
  input: {
    displayName?: string;
    role?: 'owner' | 'admin' | 'agent';
    status?: 'online' | 'away' | 'offline';
    maxConcurrentChats?: number;
    isActive?: boolean;
    password?: string;
    imIdentities?: Record<string, string>;
  },
): Promise<AgentPublic> {
  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (input.displayName !== undefined) {
    sets.push('display_name = ?');
    params.push(input.displayName.trim());
  }
  if (input.role !== undefined) {
    sets.push('role = ?');
    params.push(input.role);
  }
  if (input.status !== undefined) {
    sets.push('status = ?');
    params.push(input.status);
  }
  if (input.maxConcurrentChats !== undefined) {
    sets.push('max_concurrent_chats = ?');
    params.push(Math.max(1, Math.min(100, input.maxConcurrentChats)));
  }
  if (input.isActive !== undefined) {
    sets.push('is_active = ?');
    params.push(input.isActive ? 1 : 0);
  }
  if (input.password && input.password.length >= 6) {
    sets.push('password_hash = ?');
    params.push(hashPassword(input.password));
  }
  if (input.imIdentities !== undefined) {
    sets.push('im_identities_json = ?');
    params.push(JSON.stringify(input.imIdentities));
  }
  if (sets.length > 0) {
    params.push(id);
    await execute(`UPDATE lc_agents SET ${sets.join(', ')} WHERE id = ?`, params);
  }
  const updated = await findAgentById(id);
  if (!updated) throw new Error('客服不存在');
  return updated;
}

export async function deleteAgent(id: number): Promise<void> {
  await execute('DELETE FROM lc_agents WHERE id = ?', [id]);
}
