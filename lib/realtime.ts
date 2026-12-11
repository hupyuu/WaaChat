import { EventEmitter } from 'node:events';
import { createRedisSubscriber, getRedis, REDIS_PREFIX } from './redis';

export interface RealtimeEvent {
  type:
    | 'conversation.created'
    | 'conversation.updated'
    | 'message.created'
    | 'channel.status'
    | 'typing';
  conversationId?: number;
  siteId?: number;
  payload?: Record<string, unknown>;
  ts: number;
}

const DESK_CHANNEL = `${REDIS_PREFIX}rt:desk`;
const chatChannel = (convId: number) => `${REDIS_PREFIX}rt:chat:${convId}`;

const globalForRt = globalThis as unknown as {
  __waachatBus?: EventEmitter;
  __waachatSubStarted?: boolean;
};

function getBus(): EventEmitter {
  if (!globalForRt.__waachatBus) {
    const bus = new EventEmitter();
    bus.setMaxListeners(500);
    globalForRt.__waachatBus = bus;
  }
  if (!globalForRt.__waachatSubStarted) {
    globalForRt.__waachatSubStarted = true;
    try {
      const sub = createRedisSubscriber();
      void sub.psubscribe(`${REDIS_PREFIX}rt:*`).catch(() => {});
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
    await getRedis().publish(DESK_CHANNEL, JSON.stringify(full));
  } catch {
    getBus().emit(DESK_CHANNEL, full);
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
  bus.on(DESK_CHANNEL, listener);
  return () => bus.off(DESK_CHANNEL, listener);
}

export function subscribeChatEvents(convId: number, listener: (ev: RealtimeEvent) => void): () => void {
  const bus = getBus();
  const ch = chatChannel(convId);
  bus.on(ch, listener);
  return () => bus.off(ch, listener);
}
