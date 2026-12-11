import { createHmac } from 'node:crypto';
import WebSocket from 'ws';
import { redisGet, redisSet } from '../../redis';
import { appendChannelConfigList, type ChannelRecord } from '../../repos/channels';
import {
  buildDefaultNoticeText,
  type ChannelAdapter,
  type ChannelRunnerHandle,
  type OutboundNotifyPayload,
  type OutboundSendResult,
} from '../types';

const GATEWAY_URL = 'https://api.dingtalk.com/v1.0/gateway/connections/open';
const TOPIC_ROBOT = '/v1.0/im/bot/messages/get';

interface DingTalkDownstream {
  type?: 'SYSTEM' | 'EVENT' | 'CALLBACK';
  headers?: {
    contentType?: string;
    messageId?: string;
    topic?: string;
  };
  data?: unknown;
}

interface DingTalkRobotPayload {
  conversationId?: string;
  conversationType?: string;
  msgId?: string;
  senderNick?: string;
  senderStaffId?: string;
  sessionWebhook?: string;
  msgtype?: string;
  text?: { content?: string };
}

export async function getDingTalkAccessToken(clientId: string, clientSecret: string): Promise<string> {
  const cacheKey = `dt_token:${clientId}`;
  const cached = await redisGet(cacheKey);
  if (cached) return cached;

  const res = await fetch('https://api.dingtalk.com/v1.0/oauth2/accessToken', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ appKey: clientId, appSecret: clientSecret }),
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  });
  if (!res.ok) throw new Error(`钉钉 accessToken HTTP ${res.status}`);
  const data = (await res.json()) as { accessToken?: string; expireIn?: number; message?: string };
  if (!data.accessToken) throw new Error(data.message || '获取钉钉 accessToken 失败');
  await redisSet(cacheKey, data.accessToken, Math.max(60, (data.expireIn ?? 7200) - 200));
  return data.accessToken;
}

function buildSignedWebhookUrl(webhookUrl: string, secret?: string): string {
  const u = new URL(webhookUrl);
  if (!/(^|\.)dingtalk\.com$/i.test(u.hostname) || u.protocol !== 'https:') {
    throw new Error('钉钉 Webhook 必须为 https://*.dingtalk.com');
  }
  if (secret?.trim()) {
    const ts = String(Date.now());
    const sign = createHmac('sha256', secret.trim()).update(`${ts}\n${secret.trim()}`).digest('base64');
    u.searchParams.set('timestamp', ts);
    u.searchParams.set('sign', sign);
  }
  return u.toString();
}

async function postWebhookMarkdown(webhookUrl: string, secret: string, title: string, text: string): Promise<void> {
  const signed = buildSignedWebhookUrl(webhookUrl, secret);
  const res = await fetch(signed, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      msgtype: 'markdown',
      markdown: { title: title.slice(0, 64), text },
    }),
    signal: AbortSignal.timeout(8_000),
  });
  const data = (await res.json().catch(() => ({}))) as { errcode?: number; errmsg?: string };
  if (!res.ok || (data.errcode !== undefined && data.errcode !== 0)) {
    throw new Error(data.errmsg || `Webhook HTTP ${res.status}`);
  }
}

function parseUserIds(raw: string | undefined): string[] {
  return (raw || '')
    .split(/[,，\s]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 100);
}

/**
 * 企业内部机器人单聊推送（不需要群 Webhook）。
 * https://open.dingtalk.com/document/orgapp/send-robot-message
 */
async function postRobotDirectMarkdown(
  channel: ChannelRecord,
  userIds: string[],
  title: string,
  text: string,
): Promise<void> {
  const clientId = channel.config.clientId?.trim();
  const clientSecret = channel.config.clientSecret?.trim();
  const robotCode = channel.config.robotCode?.trim() || clientId;
  if (!clientId || !clientSecret) throw new Error('缺少 Client ID / Client Secret');
  if (!robotCode) throw new Error('缺少 robotCode');
  const token = await getDingTalkAccessToken(clientId, clientSecret);
  const res = await fetch('https://api.dingtalk.com/v1.0/robot/oToMessages/batchSend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-acs-dingtalk-access-token': token },
    body: JSON.stringify({
      robotCode,
      userIds,
      msgKey: 'sampleMarkdown',
      msgParam: JSON.stringify({ title: title.slice(0, 64), text }),
    }),
    signal: AbortSignal.timeout(8_000),
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as { message?: string };
  if (!res.ok) throw new Error(data.message || `机器人单聊 HTTP ${res.status}`);
}

export const dingtalkAdapter: ChannelAdapter = {
  provider: 'dingtalk',

  async sendNotification(channel: ChannelRecord, payload: OutboundNotifyPayload): Promise<OutboundSendResult> {
    const webhookUrl = payload.extraConfig?.webhookUrl || channel.config.webhookUrl || '';
    const webhookSecret = payload.extraConfig?.webhookSecret || channel.config.webhookSecret || '';
    const userIds = parseUserIds(payload.extraConfig?.notifyUserIds || channel.config.notifyUserIds);
    if (!webhookUrl && userIds.length === 0) {
      return {
        ok: false,
        error:
          '未配置通知出口：请在通道里填「群 Webhook」或「通知接收人 UserID」；' +
          '也可以让客服在钉钉里 @机器人 发一条带 #单号 的消息，系统会自动登记该客服。',
      };
    }
    const title = `${payload.isNewConversation ? '新会话' : '访客消息'} [${payload.siteName}] #${payload.ticketNo}`;
    const md = [
      `### ${payload.isNewConversation ? '💬 新客服会话' : '📩 访客追问'} · ${payload.siteName}`,
      `- **会话单号**：\`#${payload.ticketNo}\``,
      `- **访客**：${payload.visitorName}${payload.visitorContact ? ` (${payload.visitorContact})` : ''}`,
      `- **消息**：${payload.messageText.slice(0, 400)}`,
      '',
      `[👉 进入客服工作台回复](${payload.deskUrl})`,
      '',
      `> 钉钉兜底回复：\`@${channel.name} #${payload.ticketNo} 回复内容\`（单聊首次带单号后免输）`,
    ].join('\n');
    const errors: string[] = [];
    let sent = 0;
    if (webhookUrl) {
      try {
        await postWebhookMarkdown(webhookUrl, webhookSecret, title, md);
        sent += 1;
      } catch (e) {
        errors.push(`群 Webhook：${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (userIds.length > 0) {
      try {
        await postRobotDirectMarkdown(channel, userIds, title, md);
        sent += 1;
      } catch (e) {
        errors.push(`机器人单聊：${e instanceof Error ? e.message : String(e)}`);
      }
    }
    if (sent === 0) return { ok: false, error: errors.join('；') };
    if (errors.length > 0) {
      console.warn(`[waachat][dingtalk#${channel.id}] 部分通知出口失败：${errors.join('；')}`);
    }
    return { ok: true };
  },

  async sendTest(channel: ChannelRecord): Promise<{ ok: boolean; detail: string }> {
    const results: string[] = [];
    if (channel.config.clientId && channel.config.clientSecret) {
      try {
        await getDingTalkAccessToken(channel.config.clientId, channel.config.clientSecret);
        results.push('Stream/企业应用凭据校验通过');
      } catch (e) {
        return { ok: false, detail: `企业应用凭据校验失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    if (channel.config.webhookUrl) {
      try {
        await postWebhookMarkdown(
          channel.config.webhookUrl,
          channel.config.webhookSecret || '',
          'WaaChat 钉钉测试通知',
          `### ✅ WaaChat 通道测试成功\n\n通道：**${channel.name}**\n\n${buildDefaultNoticeText({
            ticketNo: 'TEST001',
            conversationId: 0,
            siteName: '测试站点',
            siteKey: 'test',
            visitorName: '测试访客',
            visitorContact: '',
            messageText: '这是一条来自 WaaChat 的连通性测试消息。',
            deskUrl: `${process.env.APP_URL || 'http://127.0.0.1:3003'}/desk`,
            isNewConversation: true,
          })}`,
        );
        results.push('群 Webhook 测试消息已发送');
      } catch (e) {
        return { ok: false, detail: `群 Webhook 发送失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    const testUserIds = parseUserIds(channel.config.notifyUserIds);
    if (testUserIds.length > 0) {
      try {
        await postRobotDirectMarkdown(
          channel,
          testUserIds,
          'WaaChat 钉钉测试通知',
          `### ✅ WaaChat 通道测试成功\n\n通道：**${channel.name}**\n\n接收人：${testUserIds.join('、')}`,
        );
        results.push(`机器人单聊测试消息已发送给 ${testUserIds.length} 人`);
      } catch (e) {
        return { ok: false, detail: `机器人单聊发送失败：${e instanceof Error ? e.message : String(e)}` };
      }
    }
    if (results.length === 0) {
      return { ok: false, detail: '请至少配置 Client ID/Secret、群 Webhook 或通知接收人 UserID' };
    }
    return { ok: true, detail: results.join('；') };
  },

  startReceiver(channel, callbacks): ChannelRunnerHandle | null {
    if (channel.receiveMode !== 'stream') return null;
    const clientId = channel.config.clientId?.trim();
    const clientSecret = channel.config.clientSecret?.trim();
    if (!clientId || !clientSecret) {
      void callbacks.onStatus('error', '缺少 Client ID 或 Client Secret');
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
          const res = await fetch(GATEWAY_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify({
              clientId,
              clientSecret,
              ua: 'waachat/1.0',
              subscriptions: [{ type: 'CALLBACK', topic: TOPIC_ROBOT }],
            }),
            signal: AbortSignal.timeout(12_000),
            cache: 'no-store',
          });
          if (!res.ok) throw new Error(`gateway HTTP ${res.status}`);
          const gw = (await res.json()) as { endpoint?: string; ticket?: string };
          if (!gw.endpoint || !gw.ticket) throw new Error('gateway 未返回 endpoint/ticket');

          await new Promise<void>((resolve, reject) => {
            if (stopped) {
              resolve();
              return;
            }
            const ws = new WebSocket(`${gw.endpoint}?ticket=${encodeURIComponent(gw.ticket!)}`);
            activeWs = ws;
            let settled = false;

            ws.on('open', () => {
              attempt = 0;
              void callbacks.onStatus('online', '');
            });

            ws.on('message', (raw) => {
              let msg: DingTalkDownstream;
              try {
                msg = JSON.parse(String(raw)) as DingTalkDownstream;
              } catch {
                return;
              }
              if (msg.type === 'SYSTEM') {
                const topic = msg.headers?.topic ?? '';
                if (topic === 'ping') {
                  try {
                    ws.send(
                      JSON.stringify({
                        code: 200,
                        headers: msg.headers,
                        message: 'OK',
                        data: msg.data ?? '',
                      }),
                    );
                  } catch {
                    // ignore
                  }
                }
                if (topic === 'REGISTERED' || topic === 'CONNECTED' || topic === 'ping') {
                  void callbacks.onStatus('online', '');
                }
                return;
              }

              if (msg.type === 'CALLBACK' && msg.headers?.topic === TOPIC_ROBOT) {
                if (msg.headers?.messageId) {
                  try {
                    ws.send(
                      JSON.stringify({
                        code: 200,
                        headers: { contentType: 'application/json', messageId: msg.headers.messageId },
                        message: 'OK',
                        data: JSON.stringify({ response: { status: 'SUCCESS', message: 'OK' } }),
                      }),
                    );
                  } catch {
                    // ignore
                  }
                }
                void (async () => {
                  const payload = JSON.parse(typeof msg.data === 'string' ? msg.data : '{}') as DingTalkRobotPayload;
                  const text = (payload.text?.content ?? '').trim();
                  const sessionWebhook = payload.sessionWebhook;
                  const replyFn = sessionWebhook
                    ? async (replyText: string) => {
                        await fetch(sessionWebhook, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({ msgtype: 'text', text: { content: replyText.slice(0, 2000) } }),
                          signal: AbortSignal.timeout(5_000),
                        }).catch(() => {});
                      }
                    : undefined;
                  if (payload.msgtype !== 'text' || !text) {
                    if (replyFn) await replyFn('目前钉钉兜底回复仅支持文字消息，图片/文件请在 WaaChat 工作台发送。');
                    return;
                  }
                  // 自动登记：凡是带 #单号 来回复的钉钉成员，都视为客服，纳入单聊通知接收人
                  const staffId = payload.senderStaffId?.trim();
                  if (staffId && /#[A-Z0-9]{2,4}\d{8,14}/i.test(text)) {
                    void appendChannelConfigList(channel.id, 'notifyUserIds', staffId)
                      .then((added) => {
                        if (added) {
                          console.log(`[waachat][dingtalk#${channel.id}] 已自动登记通知接收人 ${staffId}`);
                        }
                      })
                      .catch(() => {});
                  }
                  await callbacks.onInbound({
                    channelId: channel.id,
                    provider: 'dingtalk',
                    externalMsgId: payload.msgId,
                    externalChatId: payload.conversationId || `dt_${payload.senderStaffId || 'unknown'}`,
                    isDirectChat: payload.conversationType === '1',
                    senderName: payload.senderNick || '钉钉客服',
                    senderId: payload.senderStaffId,
                    text,
                    replyFn,
                  });
                })().catch((e) => {
                  console.error(`[waachat][dingtalk#${channel.id}] inbound error:`, e);
                });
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
          const msg = e instanceof Error ? e.message : String(e);
          if (!stopped) await callbacks.onStatus('error', msg);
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
