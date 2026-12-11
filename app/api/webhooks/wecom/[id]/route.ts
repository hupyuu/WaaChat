import {
  decryptWeComMessage,
  extractXmlTag,
  sendWeComAppText,
  verifyWeComSignature,
} from '@/lib/channels/providers/wecom';
import { handleInboundImMessage } from '@/lib/channels/router';
import { parseIntId } from '@/lib/http';
import { getChannelById } from '@/lib/repos/channels';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = parseIntId((await ctx.params).id);
    const ch = await getChannelById(id);
    if (!ch || ch.provider !== 'wecom') return new Response('Not Found', { status: 404 });

    const sp = new URL(req.url).searchParams;
    const msgSignature = sp.get('msg_signature') || '';
    const timestamp = sp.get('timestamp') || '';
    const nonce = sp.get('nonce') || '';
    const echostr = sp.get('echostr') || '';
    const { token, encodingAesKey } = ch.config;
    if (!token || !encodingAesKey) return new Response('Missing token/aesKey', { status: 400 });
    if (!verifyWeComSignature(token, timestamp, nonce, echostr, msgSignature)) {
      return new Response('Invalid signature', { status: 403 });
    }
    const { xml } = decryptWeComMessage(encodingAesKey, echostr);
    return new Response(xml, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  } catch {
    return new Response('Bad Request', { status: 400 });
  }
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = parseIntId((await ctx.params).id);
    const ch = await getChannelById(id);
    if (!ch || ch.provider !== 'wecom' || !ch.enabled) return new Response('Not Found', { status: 404 });

    const sp = new URL(req.url).searchParams;
    const msgSignature = sp.get('msg_signature') || '';
    const timestamp = sp.get('timestamp') || '';
    const nonce = sp.get('nonce') || '';
    const rawXml = await req.text();
    const encrypt = extractXmlTag(rawXml, 'Encrypt');
    const { token, encodingAesKey } = ch.config;
    if (!token || !encodingAesKey || !encrypt) return new Response('Invalid payload', { status: 400 });
    if (!verifyWeComSignature(token, timestamp, nonce, encrypt, msgSignature)) {
      return new Response('Invalid signature', { status: 403 });
    }
    const { xml } = decryptWeComMessage(encodingAesKey, encrypt);
    const msgType = extractXmlTag(xml, 'MsgType');
    const fromUser = extractXmlTag(xml, 'FromUserName');
    const msgId = extractXmlTag(xml, 'MsgId');
    const content = extractXmlTag(xml, 'Content');

    if (msgType === 'text' && content && fromUser) {
      await handleInboundImMessage({
        channelId: ch.id,
        provider: 'wecom',
        externalMsgId: msgId || undefined,
        externalChatId: fromUser,
        isDirectChat: true,
        senderName: `企微(${fromUser})`,
        senderId: fromUser,
        text: content,
        replyFn: async (replyText) => {
          await sendWeComAppText(ch, fromUser, replyText).catch(() => {});
        },
      });
    }
    return new Response('success', { status: 200 });
  } catch {
    return new Response('error', { status: 500 });
  }
}
