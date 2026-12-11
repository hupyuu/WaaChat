import type { ChannelRecord } from '../../repos/channels';
import {
  buildDefaultNoticeText,
  type ChannelAdapter,
  type ChannelRunnerHandle,
  type OutboundNotifyPayload,
  type OutboundSendResult,
} from '../types';

function tgApiUrl(channel: ChannelRecord, method: string): string {
  const base = (channel.config.apiBaseUrl || 'https://api.telegram.org').replace(/\/+$/, '');
  return `${base}/bot${channel.config.botToken}/${method}`;
}

export async function tgCall<T = unknown>(
  channel: ChannelRecord,
  method: string,
  body?: Record<string, unknown>,
  timeoutMs = 15_000,
): Promise<T> {
  if (!channel.config.botToken) throw new Error('缺少 Telegram Bot Token');
  const res = await fetch(tgApiUrl(channel, method), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });
  const data = (await res.json()) as { ok?: boolean; result?: T; description?: string };
  if (!res.ok || !data.ok) {
    throw new Error(data.description || `Telegram API HTTP ${res.status}`);
  }
  return data.result as T;
}

export interface TgUpdate {
  update_id: number;
  message?: {
    message_id: number;
    message_thread_id?: number;
    chat: { id: number; type: string };
    from?: { id: number; first_name?: string; last_name?: string; username?: string; is_bot?: boolean };
    text?: string;
    reply_to_message?: { message_id: number };
  };
}

export const telegramAdapter: ChannelAdapter = {
  provider: 'telegram',

  async sendNotification(channel: ChannelRecord, payload: OutboundNotifyPayload): Promise<OutboundSendResult> {
    const chatId = payload.extraConfig?.chatId || channel.config.chatId;
    if (!chatId) return { ok: false, error: '未配置 Telegram Chat ID' };
    try {
      const threadId = payload.extraConfig?.threadId || channel.config.threadId;
      const body: Record<string, unknown> = {
        chat_id: chatId,
        text: buildDefaultNoticeText(payload),
        disable_web_page_preview: true,
        reply_markup: {
          inline_keyboard: [[{ text: '进入工作台回复', url: payload.deskUrl }]],
        },
      };
      if (threadId) body.message_thread_id = Number(threadId);
      const sent = await tgCall<{ message_id?: number }>(channel, 'sendMessage', body);
      return {
        ok: true,
        externalChatId: String(chatId),
        externalThreadId: threadId ? String(threadId) : '',
        externalMsgId: sent?.message_id ? String(sent.message_id) : undefined,
      };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },

  async sendTest(channel: ChannelRecord): Promise<{ ok: boolean; detail: string }> {
    try {
      const me = await tgCall<{ username?: string }>(channel, 'getMe');
      if (channel.config.chatId) {
        await tgCall(channel, 'sendMessage', {
          chat_id: channel.config.chatId,
          text: `✅ WaaChat Telegram 通道「${channel.name}」(@${me.username || 'bot'}) 测试成功！`,
        });
        return { ok: true, detail: `机器人 @${me.username || 'bot'} 校验通过，已向 Chat ${channel.config.chatId} 发送测试消息` };
      }
      return { ok: true, detail: `机器人 @${me.username || 'bot'} 校验通过（未填 Chat ID，跳过群推测试）` };
    } catch (e) {
      return { ok: false, detail: e instanceof Error ? e.message : String(e) };
    }
  },

  startReceiver(channel, callbacks): ChannelRunnerHandle | null {
    if (channel.receiveMode !== 'polling') return null;
    if (!channel.config.botToken) {
      void callbacks.onStatus('error', '缺少 Bot Token');
      return null;
    }

    let stopped = false;
    let offset = 0;

    const loop = async () => {
      await callbacks.onStatus('connecting', '');
      while (!stopped) {
        try {
          const updates = await tgCall<TgUpdate[]>(
            channel,
            'getUpdates',
            { offset, timeout: 25, allowed_updates: ['message'] },
            35_000,
          );
          await callbacks.onStatus('online', '');
          for (const u of updates) {
            offset = Math.max(offset, u.update_id + 1);
            const m = u.message;
            if (!m || !m.text || m.from?.is_bot) continue;
            const senderName =
              [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || m.from?.username || 'TG客服';
            await callbacks.onInbound({
              channelId: channel.id,
              provider: 'telegram',
              externalMsgId: `tg_${m.chat.id}_${m.message_id}`,
              externalChatId: String(m.chat.id),
              externalThreadId: m.message_thread_id ? String(m.message_thread_id) : '',
              replyToMsgId: m.reply_to_message?.message_id ? String(m.reply_to_message.message_id) : undefined,
              isDirectChat: m.chat.type === 'private',
              senderName,
              senderId: m.from?.id ? String(m.from.id) : undefined,
              text: m.text.trim(),
              replyFn: async (replyText: string) => {
                await tgCall(channel, 'sendMessage', {
                  chat_id: m.chat.id,
                  reply_to_message_id: m.message_id,
                  message_thread_id: m.message_thread_id,
                  text: replyText.slice(0, 4000),
                }).catch(() => {});
              },
            });
          }
        } catch (e) {
          if (stopped) break;
          await callbacks.onStatus('error', e instanceof Error ? e.message : String(e));
          await new Promise((r) => setTimeout(r, 5000));
        }
      }
      await callbacks.onStatus('offline', '');
    };

    void loop();
    return {
      stop() {
        stopped = true;
      },
    };
  },
};
