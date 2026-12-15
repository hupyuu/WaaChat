import { cookies } from 'next/headers';
import { signJwt, verifyJwt } from './crypto';
import { queryOne } from './db';
import { resolveSecret } from './install-config';
import { resolveAvatarUrl } from './avatars';

export const SESSION_COOKIE = 'waachat_sid';
const SESSION_TTL = 60 * 60 * 24 * 14; // 14 days

export interface AgentUser {
  id: number;
  username: string;
  displayName: string;
  role: 'owner' | 'admin' | 'agent';
  status: 'online' | 'away' | 'offline';
  maxConcurrentChats: number;
  /** V1.6：头像地址 */
  avatarUrl?: string;
  /** V1.6：是否显示头像 */
  showAvatar?: boolean;
}

function getSessionSecret(): string {
  return resolveSecret('SESSION_SECRET');
}

export function createAgentToken(agentId: number, role: string): string {
  return signJwt({ sub: agentId, role }, getSessionSecret(), SESSION_TTL);
}

export async function setAgentSessionCookie(agentId: number, role: string): Promise<void> {
  const token = createAgentToken(agentId, role);
  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.APP_URL?.startsWith('https://') ?? false,
    path: '/',
    maxAge: SESSION_TTL,
  });
}

export async function clearAgentSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, '', { httpOnly: true, path: '/', maxAge: 0 });
}

export async function getCurrentAgent(): Promise<AgentUser | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const payload = verifyJwt<{ sub: number }>(token, getSessionSecret());
  if (!payload?.sub) return null;
  const row = await queryOne<{
    id: number;
    username: string;
    display_name: string;
    role: 'owner' | 'admin' | 'agent';
    status: 'online' | 'away' | 'offline';
    max_concurrent_chats: number;
    is_active: number;
    avatar_url: string;
    show_avatar: number;
  }>(
    'SELECT id, username, display_name, role, status, max_concurrent_chats, is_active, avatar_url, show_avatar FROM lc_agents WHERE id = ? LIMIT 1',
    [payload.sub],
  );
  if (!row || !row.is_active) return null;
  return {
    id: row.id,
    username: row.username,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    maxConcurrentChats: row.max_concurrent_chats,
    avatarUrl: resolveAvatarUrl(row.avatar_url),
    showAvatar: row.show_avatar === null || row.show_avatar === undefined ? true : Boolean(row.show_avatar),
  };
}

export async function requireAgent(): Promise<AgentUser> {
  const agent = await getCurrentAgent();
  if (!agent) throw new Error('UNAUTHORIZED');
  return agent;
}

export async function requireAdmin(): Promise<AgentUser> {
  const agent = await requireAgent();
  if (agent.role !== 'owner' && agent.role !== 'admin') throw new Error('FORBIDDEN');
  return agent;
}
