import { NextResponse } from 'next/server';
import { slackPostMessage, verifySlackSignature } from '@/lib/channels/providers/slack';
import { handleInboundImMessage } from '@/lib/channels/router';
import { parseIntId } from '@/lib/http';
import { getChannelById } from '@/lib/repos/channels';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const id = parseIntId((await ctx.params).id);
    const ch = await getChannelById(id);
    if (!ch || ch.provider !== 'slack' || !ch.enabled) {
      return NextResponse.json({ ok: false }, { status: 404 });
    }
    const rawBody = await req.text();
    if (ch.config.signingSecret) {
      const ts = req.headers.get('x-slack-request-timestamp') || '';
      const sig = req.headers.get('x-slack-signature') || '';
      if (!verifySlackSignature(ch.config.signingSecret, ts, rawBody, sig)) {
        return NextResponse.json({ ok: false }, { status: 403 });
      }
    }
    const body = JSON.parse(rawBody) as {
      type?: string;
      challenge?: string;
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
    if (body.type === 'url_verification' && body.challenge) {
      return NextResponse.json({ challenge: body.challenge });
    }
    const ev = body.event;
    if (body.type === 'event_callback' && ev?.type === 'message' && !ev.bot_id && !ev.subtype && ev.text && ev.channel) {
      await handleInboundImMessage({
        channelId: ch.id,
        provider: 'slack',
        externalMsgId: `slack_${ev.channel}_${ev.ts}`,
        externalChatId: ev.channel,
        externalThreadId: ev.thread_ts || '',
        isDirectChat: ev.channel_type === 'im',
        senderName: ev.user ? `Slack(${ev.user})` : 'Slack客服',
        senderId: ev.user,
        text: ev.text.trim(),
        replyFn: ch.config.botToken
          ? async (replyText) => {
              await slackPostMessage(ch.config.botToken, ev.channel!, replyText, ev.thread_ts || ev.ts).catch(() => {});
            }
          : undefined,
      });
    }
    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 400 });
  }
}
