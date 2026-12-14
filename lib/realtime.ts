import { EventEmitter } from 'node:events';
import { createRedisSubscriber, getRedis, redisPrefix } from './redis';

export interface RealtimeEvent {
  type:
    | 'conversation.created'
    | 'conversation.updated'
    | 'message.created'
    // V1.5 · 批次 5：消息编辑 / 撤回
    | 'message.updated'
    // V1.5 · 批次 5：@同事 / 协作人变化
    | 'participants.updated'
    | 'channel.status'
    | 'typing'
    // V1.5 · 访客实时追踪 / 主动邀请
    | 'visitor.presence'
    | 'visitor.pageview'
    | 'visitor.typing'
    | 'visitor.left'
    | 'invite'
    | 'agent.typing'
    // V1.5 · 客服状态 / 智能分配
    | 'agent.status'
    | 'queue.updated';
  conversationId?: number;
  siteId?: number;
  visitorId?: number;
  payload?: Record<string, unknown>;
  ts: number;
}

// V1.6：前缀来自安装配置（可能是动态的），所以频道名改成函数
const deskChannel = () => `${redisPrefix()}rt:desk`;
const chatChannel = (convId: number) => `${redisPrefix()}rt:chat:${convId}`;
const visitorChannel = (visitorId: number) => `${redisPrefix()}rt:visitor:${visitorId}`;

const globalForRt = globalThis as unknown as {
  __waachatBus?: EventEmitter;
  __waachatSubStarted?: boolean;
};

function getBus(): EventEmitter {
  if (!globalForRt.__waachatBus) {
    const bus = new EventEmitter();
    bus.setMaxListeners(5000);
    globalForRt.__waachatBus = bus;
  }
  if (!globalForRt.__waachatSubStarted) {
    globalForRt.__waachatSubStarted = true;
    try {
      const sub = createRedisSubscriber();
      void sub.psubscribe(`${redisPrefix()}rt:*`).catch(() => {});
      sub.on('pmessage', (_pattern, channel, message) => {
        try {
          const ev = JSON.parse(message) as RealtimeEvent;
          globalForRt.__waachatBus?.emit(channel, ev);
        } catch {
          // ignore malformed payload
        }
      });
    } catch {
      // fallback to local emitter
    }
  }
  return globalForRt.__waachatBus;
}

export async function publishDeskEvent(ev: Omit<RealtimeEvent, 'ts'>): Promise<void> {
  const full: RealtimeEvent = { ...ev, ts: Date.now() };
  try {
    await getRedis().publish(deskChannel(), JSON.stringify(full));
  } catch {
    getBus().emit(deskChannel(), full);
  }
}

export async function publishChatEvent(convId: number, ev: Omit<RealtimeEvent, 'ts'>): Promise<void> {
  const full: RealtimeEvent = { ...ev, conversationId: convId, ts: Date.now() };
  const ch = chatChannel(convId);
  try {
    await getRedis().publish(ch, JSON.stringify(full));
  } catch {
    getBus().emit(ch, full);
  }
}

export function subscribeDeskEvents(listener: (ev: RealtimeEvent) => void): () => void {
  const bus = getBus();
  bus.on(deskChannel(), listener);
  return () => bus.off(deskChannel(), listener);
}

export function subscribeChatEvents(convId: number, listener: (ev: RealtimeEvent) => void): () => void {
  const bus = getBus();
  const ch = chatChannel(convId);
  bus.on(ch, listener);
  return () => bus.off(ch, listener);
}

/** 访客维度的事件（客服主动邀请等），供 /api/stream/visitor 使用 */
export async function publishVisitorEvent(
  visitorId: number,
  ev: Omit<RealtimeEvent, 'ts'>,
): Promise<void> {
  const full: RealtimeEvent = { ...ev, visitorId, ts: Date.now() };
  const ch = visitorChannel(visitorId);
  try {
    await getRedis().publish(ch, JSON.stringify(full));
  } catch {
    getBus().emit(ch, full);
  }
}

export function subscribeVisitorEvents(visitorId: number, listener: (ev: RealtimeEvent) => void): () => void {
  const bus = getBus();
  const ch = visitorChannel(visitorId);
  bus.on(ch, listener);
  return () => bus.off(ch, listener);
}
