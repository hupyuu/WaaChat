import { createDecipheriv, createHash } from 'node:crypto';
import { redisGet, redisSet } from '../../redis';
import type { ChannelRecord } from '../../repos/channels';
import {
  buildDefaultNoticeText,
  type ChannelAdapter,
  type OutboundNotifyPayload,
  type OutboundSendResult,
} from '../types';

export function verifyWeComSignature(token: string, timestamp: string, nonce: string, encrypt: string, signature: string): boolean {
  const raw = [token, timestamp, nonce, encrypt].sort().join('');
  const expected = createHash('sha1').update(raw).digest('hex');
  return expected === signature;
}

export function decryptWeComMessage(encodingAesKey: string, encryptedB64: string): { xml: string; corpId: string } {
  const aesKey = Buffer.from(`${encodingAesKey}=`, 'base64');
  const iv = aesKey.subarray(0, 16);
  const decipher = createDecipheriv('aes-256-cbc', aesKey, iv);
  decipher.setAutoPadding(false);
  const decrypted = Buffer.concat([decipher.update(Buffer.from(encryptedB64, 'base64')), decipher.final()]);
  const pad = decrypted[decrypted.length - 1];
  const unpadded = decrypted.subarray(0, decrypted.length - (pad > 0 && pad <= 32 ? pad : 0));
  const msgLen = unpadded.readUInt32BE(16);
  const xml = unpadded.subarray(20, 20 + msgLen).toString('utf8');
  const corpId = unpadded.subarray(20 + msgLen).toString('utf8');
  return { xml, corpId };
}

export function extractXmlTag(xml: string, tag: string): string {
  const cdata = new RegExp(`<${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${tag}>`, 'i').exec(xml);
  if (cdata) return cdata[1];
  const plain = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i').exec(xml);
  return plain ? plain[1].trim() : '';
}

export async function getWeComAccessToken(corpId: string, corpSecret: string): Promise<string> {
  const key = `wecom_token:${corpId}:${corpSecret.slice(-6)}`;
  const cached = await redisGet(key);
  if (cached) return cached;
  const url = `https://qyapi.weixin.qq.com/cgi-bin/gettoken?corpid=${encodeURIComponent(corpId)}&corpsecret=${encodeURIComponent(corpSecret)}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000), cache: 'no-store' });
  const data = (await res.json()) as { errcode?: number; errmsg?: string; access_token?: string; expires_in?: number };
  if (!data.access_token) throw new Error(data.errmsg || `企微 gettoken errcode=${data.errcode}`);
  await redisSet(key, data.access_token, Math.max(60, (data.expires_in ?? 7200) - 200));
  return data.access_token;
}

export async function sendWeComAppText(
  channel: ChannelRecord,
  toUser: string,
  content: string,
): Promise<void> {
  const { corpId, corpSecret, agentId } = channel.config;
  if (!corpId || !corpSecret || !agentId) throw new Error('企微自建应用缺少 corpId / corpSecret / agentId');
  const token = await getWeComAccessToken(corpId, corpSecret);
  const res = await fetch(`https://qyapi.weixin.qq.com/cgi-bin/message/send?access_token=${encodeURIComponent(token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      touser: toUser || '@all',
      msgtype: 'text',
      agentid: Number(agentId),
      text: { content: content.slice(0, 2000) },
    }),
    signal: AbortSignal.timeout(8_000),
  });
  const data = (await res.json()) as { errcode?: number; errmsg?: string };
  if (data.errcode && data.errcode !== 0) throw new Error(data.errmsg || `企微发送失败 errcode=${data.errcode}`);
}

async function sendWeComWebhook(webhookUrl: string, content: string): Promise<void> {
  const u = new URL(webhookUrl);
  if (!/(^|\.)weixin\.qq\.com$/i.test(u.hostname) || u.protocol !== 'https:') {
    throw new Error('企微 Webhook 必须为 https://qyapi.weixin.qq.com/...');
  }
  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ msgtype: 'markdown', markdown: { content: content.slice(0, 4000) } }),
    signal: AbortSignal.timeout(8_000),
  });
  const data = (await res.json()) as { errcode?: number; errmsg?: string };
  if (data.errcode && data.errcode !== 0) throw new Error(data.errmsg || `企微 Webhook 失败 errcode=${data.errcode}`);
}

export const wecomAdapter: ChannelAdapter = {
  provider: 'wecom',

  async sendNotification(channel: ChannelRecord, payload: OutboundNotifyPayload): Promise<OutboundSendResult> {
    const text = buildDefaultNoticeText(payload);
    try {
      if (channel.config.corpId && channel.config.corpSecret && channel.config.agentId) {
        const toUser = payload.extraConfig?.toUser || channel.config.toUser || '@all';
        await sendWeComAppText(channel, toUser, text);
        return { ok: true };
      }
      if (channel.config.webhookUrl) {
        await sendWeComWebhook(channel.config.webhookUrl, text);
        return { ok: true };
      }
      return { ok: false, error: '未配置企微自建应用凭据或群 Webhook' };
    } catch (e) {
      return { ok: false, error: e instanceof Error ? e.message : String(e) };
    }
  },

  async sendTest(channel: ChannelRecord): Promise<{ ok: boolean; detail: string }> {
    try {
      if (channel.config.corpId && channel.config.corpSecret && channel.config.agentId) {
        await sendWeComAppText(
          channel,
          channel.config.toUser || '@all',
          `✅ WaaChat 企业微信自建应用通道「${channel.name}」测试成功！`,
        );
        return { ok: true, detail: '企微自建应用测试消息已发送' };
      }
      if (channel.config.webhookUrl) {
        await sendWeComWebhook(channel.config.webhookUrl, `✅ WaaChat 企业微信群通道「${channel.name}」测试成功！`);
        return { ok: true, detail: '企微群 Webhook 测试消息已发送' };
      }
      return { ok: false, detail: '请配置自建应用（CorpID/AgentID/CorpSecret）或群 Webhook' };
    } catch (e) {
      return { ok: false, detail: e instanceof Error ? e.message : String(e) };
    }
  },
};
