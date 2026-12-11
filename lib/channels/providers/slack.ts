import { createHmac } from 'node:crypto';
import WebSocket from 'ws';
import { safeEqual } from '../../crypto';
import type { ChannelRecord } from '../../repos/channels';
import {
  buildDefaultNoticeText,
  type ChannelAdapter,
  type ChannelRunnerHandle,
  type OutboundNotifyPayload,
  type OutboundSendResult,
} from '../types';

export function verifySlackSignature(signingSecret: string, timestamp: string, rawBody: string, signature: string): boolean {
  if (!signingSecret || !timestamp || !signature) return false;
  const expected = `v0=${createHmac('sha256', signingSecret).update(`v0:${timestamp}:${rawBody}`).digest('hex')}`;
  return safeEqual(expected, signature);
}

export async function slackPostMessage(
  botToken: string,
  channelId: string,
  text: string,
  threadTs?: string,
): Promise<{ ts?: string }> {
  const res = await fetch('https://slack.com/api/chat.postMessage', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${botToken}`,
    },
    body: JSON.stringify({
      channel: channelId,
      text: text.slice(0, 3500),
      ...(threadTs ? { thread_ts: threadTs } : {}),
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json()) as { ok?: boolean; error?: string; ts?: string };
  if (!data.ok) throw new Error(data.error || `Slack chat.postMessage HTTP ${res.status}`);
  return { ts: data.ts };
}

export const slackAdapter: ChannelAdapter = {
  provider: 'slack',

  async sendNotification(channel: ChannelRecord, payload: OutboundNotifyPayload): Promise<OutboundSendResult> {
    const text = buildDefaultNoticeText(payload);
    try {
      const targetChannel = payload.extraConfig?.channelId || channel.config.channelId;
      if (channel.config.botToken && targetChannel) {
        const out = await slackPostMessage(channel.config.botToken, targetChannel, text);
        return {
          ok: true,
          externalChatId: targetChannel,
          externalThreadId: out.ts || '',
          externalMsgId: out.ts,
        };
      }
      if (channel.config.webhookUrl) {
        const res = await fetch(channel.config.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text }),
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) throw new Error(`Slack Webhook HTTP ${res.status}`);
        return { ok: true };
      }
      return { ok: false, error: '请配置 Slack Bot Token + Channel ID 或 Incoming Webhook' };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },

  async sendTest(channel: ChannelRecord): Promise<{ ok: boolean; detail: string }> {
    try {
      if (channel.config.botToken && channel.config.channelId) {
        await slackPostMessage(
          channel.config.botToken,
          channel.config.channelId,
          `✅ WaaChat Slack 通道「${channel.name}」测试成功！`,
        );
        return { ok: true, detail: `已向 Slack 频道 ${channel.config.channelId} 发送测试消息` };
      }
      if (channel.config.webhookUrl) {
        const res = await fetch(channel.config.webhookUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text: `✅ WaaChat Slack Webhook 通道「${channel.name}」测试成功！` }),
          signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return { ok: true, detail: 'Slack Webhook 测试消息已发送' };
      }
      return { ok: false, detail: '请配置 Bot Token + Channel ID 或 Webhook URL' };
    } catch (e) {
      return { ok: false, detail: e instanceof Error ? e.message : String(e) };
    }
  },

  startReceiver(channel, callbacks): ChannelRunnerHandle | null {
    if (channel.receiveMode !== 'stream') return null;
    const appToken = channel.config.appToken?.trim();
    const botToken = channel.config.botToken?.trim();
    if (!appToken) {
      void callbacks.onStatus('error', 'Slack Socket Mode 需要 App-Level Token (xapp-...)');
      return null;
    }

    let stopped = false;
    let activeWs: WebSocket | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const runLoop = async () => {
      let attempt = 0;
      while (!stopped) {
        try {
          await callbacks.onStatus('connecting', '');
          const res = await fetch('https://slack.com/api/apps.connections.open', {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${appToken}`,
              'Content-Type': 'application/x-www-form-urlencoded',
            },
            signal: AbortSignal.timeout(10_000),
          });
          const data = (await res.json()) as { ok?: boolean; url?: string; error?: string };
          if (!data.ok || !data.url) throw new Error(data.error || 'Slack apps.connections.open 失败');

          await new Promise<void>((resolve, reject) => {
            if (stopped) {
              resolve();
              return;
            }
            const ws = new WebSocket(data.url!);
            activeWs = ws;
            let settled = false;

            ws.on('open', () => {
              attempt = 0;
              void callbacks.onStatus('online', '');
            });

            ws.on('message', (raw) => {
              try {
                const env = JSON.parse(String(raw)) as {
                  envelope_id?: string;
                  type?: string;
                  payload?: {
                    event?: {
                      type?: string;
                      subtype?: string;
                      bot_id?: string;
                      channel?: string;
                      channel_type?: string;
                      user?: string;
                      text?: string;
                      ts?: string;
                      thread_ts?: string;
                    };
                  };
                };
                if (env.envelope_id) {
                  ws.send(JSON.stringify({ envelope_id: env.envelope_id }));
                }
                const ev = env.payload?.event;
                if (
                  env.type === 'events_api' &&
                  ev &&
                  ev.type === 'message' &&
                  !ev.bot_id &&
                  !ev.subtype &&
                  ev.text &&
                  ev.channel
                ) {
                  const replyFn = botToken
                    ? async (replyText: string) => {
                        await slackPostMessage(botToken, ev.channel!, replyText, ev.thread_ts || ev.ts).catch(() => {});
                      }
                    : undefined;
                  void callbacks.onInbound({
                    channelId: channel.id,
                    provider: 'slack',
                    externalMsgId: `slack_${ev.channel}_${ev.ts}`,
                    externalChatId: ev.channel,
                    externalThreadId: ev.thread_ts || '',
                    isDirectChat: ev.channel_type === 'im',
                    senderName: ev.user ? `Slack(${ev.user})` : 'Slack客服',
                    senderId: ev.user,
                    text: ev.text.trim(),
                    replyFn,
                  });
                }
              } catch {
                // ignore
              }
            });

            ws.on('error', (err) => {
              if (!settled) {
                settled = true;
                reject(err);
              }
            });
            ws.on('close', () => {
              activeWs = null;
              if (!settled) {
                settled = true;
                resolve();
              }
            });
          });
        } catch (e) {
          if (!stopped) await callbacks.onStatus('error', e instanceof Error ? e.message : String(e));
        }
        if (stopped) break;
        const delay = Math.min(5_000 * 2 ** attempt, 60_000);
        attempt += 1;
        await new Promise<void>((r) => {
          timer = setTimeout(r, delay);
        });
      }
      await callbacks.onStatus('offline', '');
    };

    void runLoop();
    return {
      stop() {
        stopped = true;
        if (timer) clearTimeout(timer);
        if (activeWs) {
          try {
            activeWs.close();
          } catch {
            // ignore
          }
        }
      },
    };
  },
};
