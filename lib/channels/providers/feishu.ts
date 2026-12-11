import { createDecipheriv, createHash, createHmac } from 'node:crypto';
import { redisGet, redisSet } from '../../redis';
import type { ChannelRecord } from '../../repos/channels';
import {
  buildDefaultNoticeText,
  type ChannelAdapter,
  type OutboundNotifyPayload,
  type OutboundSendResult,
} from '../types';

function feishuHost(channel: ChannelRecord): string {
  return channel.config.domain === 'lark' ? 'https://open.larksuite.com' : 'https://open.feishu.cn';
}

export function decryptFeishuEvent(encryptKey: string, encryptedB64: string): string {
  const key = createHash('sha256').update(encryptKey).digest();
  const buf = Buffer.from(encryptedB64, 'base64');
  const iv = buf.subarray(0, 16);
  const cipherText = buf.subarray(16);
  const decipher = createDecipheriv('aes-256-cbc', key, iv);
  return Buffer.concat([decipher.update(cipherText), decipher.final()]).toString('utf8');
}

export async function getFeishuTenantToken(channel: ChannelRecord): Promise<string> {
  const { appId, appSecret } = channel.config;
  if (!appId || !appSecret) throw new Error('飞书缺少 App ID / App Secret');
  const cacheKey = `feishu_token:${appId}`;
  const cached = await redisGet(cacheKey);
  if (cached) return cached;

  const res = await fetch(`${feishuHost(channel)}/open-apis/auth/v3/tenant_access_token/internal`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ app_id: appId, app_secret: appSecret }),
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  });
  const data = (await res.json()) as { code?: number; msg?: string; tenant_access_token?: string; expire?: number };
  if (data.code !== 0 || !data.tenant_access_token) {
    throw new Error(data.msg || `飞书鉴权失败 code=${data.code}`);
  }
  await redisSet(cacheKey, data.tenant_access_token, Math.max(60, (data.expire ?? 7200) - 200));
  return data.tenant_access_token;
}

export async function replyFeishuMessage(channel: ChannelRecord, messageId: string, text: string): Promise<void> {
  const token = await getFeishuTenantToken(channel);
  await fetch(`${feishuHost(channel)}/open-apis/im/v1/messages/${encodeURIComponent(messageId)}/reply`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      msg_type: 'text',
      content: JSON.stringify({ text: text.slice(0, 2000) }),
    }),
    signal: AbortSignal.timeout(8_000),
  }).catch(() => {});
}

async function sendFeishuWebhook(webhookUrl: string, secret: string, text: string): Promise<void> {
  const body: Record<string, unknown> = {
    msg_type: 'text',
    content: { text },
  };
  if (secret.trim()) {
    const ts = String(Math.floor(Date.now() / 1000));
    const sign = createHmac('sha256', `${ts}\n${secret.trim()}`).update('').digest('base64');
    body.timestamp = ts;
    body.sign = sign;
  }
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(8_000),
  });
  const data = (await res.json().catch(() => ({}))) as { code?: number; StatusCode?: number; msg?: string };
  const code = data.code ?? data.StatusCode ?? 0;
  if (!res.ok || code !== 0) throw new Error(data.msg || `飞书 Webhook 失败 HTTP ${res.status}`);
}

export const feishuAdapter: ChannelAdapter = {
  provider: 'feishu',

  async sendNotification(channel: ChannelRecord, payload: OutboundNotifyPayload): Promise<OutboundSendResult> {
    const text = buildDefaultNoticeText(payload);
    try {
      const receiveId = payload.extraConfig?.chatId || channel.config.chatId;
      if (channel.config.appId && channel.config.appSecret && receiveId) {
        const token = await getFeishuTenantToken(channel);
        const receiveIdType = receiveId.startsWith('oc_') ? 'chat_id' : 'open_id';
        const res = await fetch(
          `${feishuHost(channel)}/open-apis/im/v1/messages?receive_id_type=${receiveIdType}`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              receive_id: receiveId,
              msg_type: 'text',
              content: JSON.stringify({ text }),
            }),
            signal: AbortSignal.timeout(8_000),
          },
        );
        const data = (await res.json()) as { code?: number; msg?: string; data?: { message_id?: string } };
        if (data.code !== 0) throw new Error(data.msg || `飞书发消息失败 code=${data.code}`);
        return {
          ok: true,
          externalChatId: receiveId,
          externalMsgId: data.data?.message_id,
        };
      }
      if (channel.config.webhookUrl) {
        await sendFeishuWebhook(channel.config.webhookUrl, channel.config.webhookSecret || '', text);
        return { ok: true };
      }
      return { ok: false, error: '请配置飞书应用（App ID/Secret + Chat ID）或自定义机器人 Webhook' };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },

  async sendTest(channel: ChannelRecord): Promise<{ ok: boolean; detail: string }> {
    try {
      if (channel.config.appId && channel.config.appSecret) {
        await getFeishuTenantToken(channel);
        if (channel.config.chatId) {
          const out = await feishuAdapter.sendNotification(channel, {
            ticketNo: 'TEST001',
            conversationId: 0,
            siteName: '测试站点',
            siteKey: 'test',
            visitorName: '测试访客',
            visitorContact: '',
            messageText: `WaaChat 飞书通道「${channel.name}」连通性测试成功！`,
            deskUrl: `${process.env.APP_URL || 'http://127.0.0.1:3003'}/desk`,
            isNewConversation: true,
          });
          if (!out.ok) return { ok: false, detail: out.error || '发送失败' };
          return { ok: true, detail: '飞书应用鉴权通过，已向指定会话发送测试消息' };
        }
        return { ok: true, detail: '飞书应用鉴权通过（未填 Chat ID，跳过发消息测试）' };
      }
      if (channel.config.webhookUrl) {
        await sendFeishuWebhook(
          channel.config.webhookUrl,
          channel.config.webhookSecret || '',
          `✅ WaaChat 飞书自定义机器人「${channel.name}」测试成功！`,
        );
        return { ok: true, detail: '飞书群 Webhook 测试消息已发送' };
      }
      return { ok: false, detail: '请填写飞书 App ID/Secret 或群 Webhook' };
    } catch (e) {
      return { ok: false, detail: e instanceof Error ? e.message : String(e) };
    }
  },
};
