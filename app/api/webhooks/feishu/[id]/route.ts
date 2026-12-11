import { NextResponse } from 'next/server';
import { decryptFeishuEvent, replyFeishuMessage } from '@/lib/channels/providers/feishu';
import { handleInboundImMessage } from '@/lib/channels/router';
import { parseIntId } from '@/lib/http';
import { getChannelById } from '@/lib/repos/channels';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = parseIntId((await ctx.params).id);
    const ch = await getChannelById(id);
    if (!ch || ch.provider !== 'feishu' || !ch.enabled) {
      return NextResponse.json({ ok: false }, { status: 404 });
    }
    let body = (await req.json()) as Record<string, unknown>;
    if (typeof body.encrypt === 'string' && ch.config.encryptKey) {
      const plain = decryptFeishuEvent(ch.config.encryptKey, body.encrypt);
      body = JSON.parse(plain) as Record<string, unknown>;
    }
    if (body.type === 'url_verification' && typeof body.challenge === 'string') {
      return NextResponse.json({ challenge: body.challenge });
    }

    const header = body.header as { event_type?: string; token?: string } | undefined;
    if (ch.config.verificationToken && header?.token && header.token !== ch.config.verificationToken) {
      return NextResponse.json({ ok: false }, { status: 403 });
    }

    if (header?.event_type === 'im.message.receive_v1') {
      const ev = body.event as {
        sender?: { sender_type?: string; sender_id?: { open_id?: string } };
        message?: {
          message_id?: string;
          root_id?: string;
          parent_id?: string;
          chat_id?: string;
          chat_type?: string;
          message_type?: string;
          content?: string;
        };
      };
      const m = ev?.message;
      if (m && m.message_type === 'text' && ev.sender?.sender_type !== 'app' && m.content) {
        let text = '';
        try {
          text = ((JSON.parse(m.content) as { text?: string }).text || '').trim();
        } catch {
          text = '';
        }
        // Strip Feishu @_user_1 mention placeholders
        text = text.replace(/@_user_\d+\s*/g, '').trim();
        if (text && m.chat_id) {
          await handleInboundImMessage({
            channelId: ch.id,
            provider: 'feishu',
            externalMsgId: m.message_id,
            externalChatId: m.chat_id,
            externalThreadId: m.root_id || '',
            replyToMsgId: m.parent_id || m.root_id || undefined,
            isDirectChat: m.chat_type === 'p2p',
            senderName: '飞书客服',
            senderId: ev.sender?.sender_id?.open_id,
            text,
            replyFn: m.message_id
              ? async (replyText) => {
                  await replyFeishuMessage(ch, m.message_id!, replyText);
                }
              : undefined,
          });
        }
      }
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
