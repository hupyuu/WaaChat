import { NextResponse } from 'next/server';
import { tgCall, type TgUpdate } from '@/lib/channels/providers/telegram';
import { handleInboundImMessage } from '@/lib/channels/router';
import { safeEqual } from '@/lib/crypto';
import { parseIntId } from '@/lib/http';
import { getChannelById } from '@/lib/repos/channels';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = parseIntId((await ctx.params).id);
    const ch = await getChannelById(id);
    if (!ch || ch.provider !== 'telegram' || !ch.enabled) {
      return NextResponse.json({ ok: false }, { status: 404 });
    }
    if (ch.config.webhookSecretToken) {
      const hdr = req.headers.get('x-telegram-bot-api-secret-token') || '';
      if (!safeEqual(hdr, ch.config.webhookSecretToken)) {
        return NextResponse.json({ ok: false }, { status: 403 });
      }
    }
    const update = (await req.json()) as TgUpdate;
    const m = update.message;
    if (m && m.text && !m.from?.is_bot) {
      const senderName =
        [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' ') || m.from?.username || 'TG客服';
      await handleInboundImMessage({
        channelId: ch.id,
        provider: 'telegram',
        externalMsgId: `tg_${m.chat.id}_${m.message_id}`,
        externalChatId: String(m.chat.id),
        externalThreadId: m.message_thread_id ? String(m.message_thread_id) : '',
        replyToMsgId: m.reply_to_message?.message_id ? String(m.reply_to_message.message_id) : undefined,
        isDirectChat: m.chat.type === 'private',
        senderName,
        senderId: m.from?.id ? String(m.from.id) : undefined,
        text: m.text.trim(),
        replyFn: async (replyText) => {
          await tgCall(ch, 'sendMessage', {
            chat_id: m.chat.id,
            reply_to_message_id: m.message_id,
            message_thread_id: m.message_thread_id,
            text: replyText.slice(0, 4000),
          }).catch(() => {});
        },
      });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
