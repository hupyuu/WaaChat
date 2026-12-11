import { decryptSecret, encryptSecret } from '../crypto';
import { execute, query, queryOne } from '../db';

export type ChannelProvider = 'dingtalk' | 'wecom' | 'telegram' | 'feishu' | 'slack';
export type ChannelReceiveMode = 'stream' | 'polling' | 'webhook' | 'outbound_only';
export type ChannelRuntimeStatus = 'online' | 'connecting' | 'offline' | 'error';

export interface ChannelRecord {
  id: number;
  name: string;
  provider: ChannelProvider;
  receiveMode: ChannelReceiveMode;
  config: Record<string, string>;
  enabled: boolean;
  runtimeStatus: ChannelRuntimeStatus;
  lastError: string;
  lastHeartbeatAt: string | null;
  createdAt: string;
  updatedAt: string;
}

interface ChannelRow {
  id: number;
  name: string;
  provider: ChannelProvider;
  receive_mode: ChannelReceiveMode;
  config_enc: string;
  enabled: number;
  runtime_status: ChannelRuntimeStatus;
  last_error: string;
  last_heartbeat_at: string | null;
  created_at: string;
  updated_at: string;
}

const SECRET_KEYS = new Set([
  'clientSecret',
  'webhookSecret',
  'corpSecret',
  'encodingAesKey',
  'token',
  'botToken',
  'webhookSecretToken',
  'appSecret',
  'encryptKey',
  'verificationToken',
  'appToken',
  'signingSecret',
]);

function mapRow(row: ChannelRow): ChannelRecord {
  let config: Record<string, string> = {};
  try {
    const plain = decryptSecret(row.config_enc);
    if (plain) config = JSON.parse(plain) as Record<string, string>;
  } catch {
    config = {};
  }
  return {
    id: row.id,
    name: row.name,
    provider: row.provider,
    receiveMode: row.receive_mode,
    config,
    enabled: Boolean(row.enabled),
    runtimeStatus: row.runtime_status,
    lastError: row.last_error || '',
    lastHeartbeatAt: row.last_heartbeat_at,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function maskChannelConfig(config: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(config)) {
    if (!v) {
      out[k] = '';
    } else if (SECRET_KEYS.has(k)) {
      out[k] = v.length <= 8 ? '****' : `${v.slice(0, 4)}****${v.slice(-4)}`;
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function sanitizeChannelForAdmin(ch: ChannelRecord) {
  return {
    id: ch.id,
    name: ch.name,
    provider: ch.provider,
    receiveMode: ch.receiveMode,
    configMasked: maskChannelConfig(ch.config),
    enabled: ch.enabled,
    runtimeStatus: ch.runtimeStatus,
    lastError: ch.lastError,
    lastHeartbeatAt: ch.lastHeartbeatAt,
    createdAt: ch.createdAt,
    updatedAt: ch.updatedAt,
  };
}

export async function listChannels(): Promise<ChannelRecord[]> {
  const rows = await query<ChannelRow>('SELECT * FROM lc_channels ORDER BY id ASC');
  return rows.map(mapRow);
}

export async function getChannelById(id: number): Promise<ChannelRecord | null> {
  const row = await queryOne<ChannelRow>('SELECT * FROM lc_channels WHERE id = ? LIMIT 1', [id]);
  return row ? mapRow(row) : null;
}

export async function createChannel(input: {
  name: string;
  provider: ChannelProvider;
  receiveMode: ChannelReceiveMode;
  config: Record<string, string>;
  enabled?: boolean;
}): Promise<ChannelRecord> {
  const cleanConfig: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.config || {})) {
    if (typeof v === 'string') cleanConfig[k] = v.trim();
  }
  const res = await execute(
    `INSERT INTO lc_channels (name, provider, receive_mode, config_enc, enabled)
     VALUES (?, ?, ?, ?, ?)`,
    [
      input.name.trim() || `${input.provider} 通道`,
      input.provider,
      input.receiveMode,
      encryptSecret(JSON.stringify(cleanConfig)),
      input.enabled === false ? 0 : 1,
    ],
  );
  const created = await getChannelById(res.insertId);
  if (!created) throw new Error('创建通道失败');
  return created;
}

export async function updateChannel(
  id: number,
  input: {
    name?: string;
    receiveMode?: ChannelReceiveMode;
    config?: Record<string, string>;
    enabled?: boolean;
  },
): Promise<ChannelRecord> {
  const current = await getChannelById(id);
  if (!current) throw new Error('通道不存在');

  const sets: string[] = [];
  const params: (string | number)[] = [];
  if (input.name !== undefined) {
    sets.push('name = ?');
    params.push(input.name.trim());
  }
  if (input.receiveMode !== undefined) {
    sets.push('receive_mode = ?');
    params.push(input.receiveMode);
  }
  if (input.enabled !== undefined) {
    sets.push('enabled = ?');
    params.push(input.enabled ? 1 : 0);
  }
  if (input.config !== undefined) {
    const merged: Record<string, string> = { ...current.config };
    for (const [k, v] of Object.entries(input.config)) {
      if (typeof v !== 'string') continue;
      const trimmed = v.trim();
      if (SECRET_KEYS.has(k) && (trimmed === '' || trimmed.includes('****'))) {
        continue;
      }
      merged[k] = trimmed;
    }
    sets.push('config_enc = ?');
    params.push(encryptSecret(JSON.stringify(merged)));
  }
  if (sets.length > 0) {
    params.push(id);
    await execute(`UPDATE lc_channels SET ${sets.join(', ')} WHERE id = ?`, params);
  }
  const updated = await getChannelById(id);
  if (!updated) throw new Error('通道不存在');
  return updated;
}

/**
 * 往通道 config 的某个「逗号分隔列表」字段里追加一个值（幂等、去重、限量）。
 * 用于钉钉自动登记「带单号回复过的客服 UserID」等场景。
 */
export async function appendChannelConfigList(
  id: number,
  key: string,
  value: string,
  maxItems = 20,
): Promise<boolean> {
  const v = (value || '').trim();
  if (!v || v.length > 128) return false;
  const current = await getChannelById(id);
  if (!current) return false;
  const list = (current.config[key] || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.includes(v) || list.length >= maxItems) return false;
  list.push(v);
  const next = { ...current.config, [key]: list.join(',') };
  await execute('UPDATE lc_channels SET config_enc = ? WHERE id = ?', [
    encryptSecret(JSON.stringify(next)),
    id,
  ]);
  return true;
}

export async function setChannelRuntimeStatus(
  id: number,
  status: ChannelRuntimeStatus,
  lastError = '',
): Promise<void> {
  await execute(
    `UPDATE lc_channels
     SET runtime_status = ?, last_error = ?, last_heartbeat_at = CASE WHEN ? = 'online' THEN NOW() ELSE last_heartbeat_at END
     WHERE id = ?`,
    [status, lastError.slice(0, 480), status, id],
  );
}

export async function deleteChannel(id: number): Promise<void> {
  await execute('DELETE FROM lc_channels WHERE id = ?', [id]);
}

export async function listChannelsForSite(siteId: number): Promise<
  Array<{
    channel: ChannelRecord;
    notifyOnNew: boolean;
    unreadTimeoutSec: number;
    extraConfig: Record<string, string>;
  }>
> {
  const rows = await query<
    ChannelRow & {
      notify_on_new: number;
      unread_timeout_sec: number;
      extra_config_json: Record<string, string> | string | null;
    }
  >(
    `SELECT c.*, sc.notify_on_new, sc.unread_timeout_sec, sc.extra_config_json
     FROM lc_site_channels sc
     JOIN lc_channels c ON c.id = sc.channel_id
     WHERE sc.site_id = ? AND c.enabled = 1
     ORDER BY c.id ASC`,
    [siteId],
  );
  return rows.map((r) => {
    let extra: Record<string, string> = {};
    if (typeof r.extra_config_json === 'string') {
      try {
        extra = JSON.parse(r.extra_config_json) as Record<string, string>;
      } catch {
        extra = {};
      }
    } else if (r.extra_config_json) {
      extra = r.extra_config_json;
    }
    return {
      channel: mapRow(r),
      notifyOnNew: Boolean(r.notify_on_new),
      unreadTimeoutSec: r.unread_timeout_sec,
      extraConfig: extra,
    };
  });
}
