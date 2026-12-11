import { publishDeskEvent } from '../realtime';
import {
  getChannelById,
  listChannels,
  setChannelRuntimeStatus,
  type ChannelRecord,
  type ChannelRuntimeStatus,
} from '../repos/channels';
import { getChannelAdapter } from './index';
import { handleInboundImMessage } from './router';
import type { ChannelRunnerHandle } from './types';

const globalForPool = globalThis as unknown as {
  __waachatChannelPool?: Map<number, ChannelRunnerHandle>;
  __waachatPoolStarted?: boolean;
};

function getRunners(): Map<number, ChannelRunnerHandle> {
  if (!globalForPool.__waachatChannelPool) {
    globalForPool.__waachatChannelPool = new Map();
  }
  return globalForPool.__waachatChannelPool;
}

export async function startChannelRunner(channel: ChannelRecord): Promise<void> {
  stopChannelRunner(channel.id);

  if (!channel.enabled) {
    await setChannelRuntimeStatus(channel.id, 'offline', '');
    return;
  }

  const adapter = getChannelAdapter(channel.provider);
  if (!adapter.startReceiver) {
    // Webhook or outbound-only channel
    await setChannelRuntimeStatus(channel.id, 'online', '');
    return;
  }

  const handle = adapter.startReceiver(channel, {
    onStatus: async (status: ChannelRuntimeStatus, error = '') => {
      await setChannelRuntimeStatus(channel.id, status, error).catch(() => {});
      await publishDeskEvent({
        type: 'channel.status',
        payload: { channelId: channel.id, status, error },
      }).catch(() => {});
    },
    onInbound: async (msg) => {
      await handleInboundImMessage(msg);
    },
  });

  if (handle) {
    getRunners().set(channel.id, handle);
  } else if (channel.receiveMode === 'webhook' || channel.receiveMode === 'outbound_only') {
    await setChannelRuntimeStatus(channel.id, 'online', '');
  }
}

export function stopChannelRunner(channelId: number): void {
  const runners = getRunners();
  const existing = runners.get(channelId);
  if (existing) {
    try {
      existing.stop();
    } catch {
      // ignore
    }
    runners.delete(channelId);
  }
}

export async function reloadChannel(channelId: number): Promise<void> {
  const ch = await getChannelById(channelId);
  if (!ch) {
    stopChannelRunner(channelId);
    return;
  }
  await startChannelRunner(ch);
}

export async function startChannelPool(): Promise<void> {
  if (globalForPool.__waachatPoolStarted) return;
  globalForPool.__waachatPoolStarted = true;
  try {
    const channels = await listChannels();
    console.log(`[waachat-pool] 正在加载 ${channels.length} 个 IM 通道…`);
    for (const ch of channels) {
      await startChannelRunner(ch);
    }
  } catch (e) {
    globalForPool.__waachatPoolStarted = false;
    console.error('[waachat-pool] 启动失败:', e instanceof Error ? e.message : e);
  }
}
