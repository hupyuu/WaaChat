import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { MailNotConfiguredError, MailSendError, sendMail } from '@/lib/mailer';
import { publishDeskEvent } from '@/lib/realtime';
import { addMessage } from '@/lib/repos/conversations';
import { renderTranscript, transcriptFilename } from '@/lib/transcript';
import { buildTranscript } from '@/lib/transcript-server';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const MAX_RECIPIENTS = 5;

function parseRecipients(raw: unknown): string[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? raw.split(/[,;\s，；]+/) : [];
  const out: string[] = [];
  for (const item of list) {
    const email = String(item ?? '').trim().slice(0, 128);
    if (!email) continue;
    if (!EMAIL_RE.test(email)) return [];
    if (!out.includes(email)) out.push(email);
  }
  return out;
}

/**
 * V1.5 · 批次 6：把聊天记录邮件发给客户 / 同事
 *
 * POST /api/desk/conversations/:id/export/email
 *   { to: "a@b.com, c@d.com", format?: "txt"|"csv", internal?: boolean, note?: string }
 *
 * - 正文 = HTML 聊天记录（可选附言）
 * - 附件 = TXT / CSV 版本
 * - internal 默认 **false**（对访客可见的版本）
 * - 发送成功后写一条**内部备注**留痕（访客看不到）
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const body = (await req.json().catch(() => ({}))) as {
      to?: string | string[];
      format?: string;
      internal?: boolean;
      note?: string;
    };

    const to = parseRecipients(body.to);
    if (to.length === 0) return fail('请填写正确的收件邮箱');
    if (to.length > MAX_RECIPIENTS) return fail(`一次最多发送给 ${MAX_RECIPIENTS} 个邮箱`);

    const attachmentFormat = body.format === 'csv' ? 'csv' : 'txt';
    const includeInternal = body.internal === true;
    const intro = typeof body.note === 'string' ? body.note.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim().slice(0, 500) : '';

    const data = await buildTranscript(id, { includeInternal, exportedBy: me.displayName, intro: intro || undefined });
    if (!data) return fail('会话不存在', 404);

    const conv = data.conversation;
    const subject = `[${conv.siteName}] 聊天记录 ${conv.ticketNo}`;
    const html = renderTranscript('html', data);
    const attachment = renderTranscript(attachmentFormat, data);

    const result = await sendMail({
      to,
      subject,
      text: `聊天记录 ${conv.ticketNo}（${conv.siteName}），详见附件或 HTML 正文。`,
      html,
      attachments: [
        {
          filename: transcriptFilename(conv, attachmentFormat),
          content: attachment,
          contentType: attachmentFormat === 'csv' ? 'text/csv; charset=utf-8' : 'text/plain; charset=utf-8',
        },
      ],
    });

    // 留痕：内部备注（访客不可见），并实时推给工作台
    const { message } = await addMessage({
      conversationId: id,
      senderType: 'agent',
      senderId: String(me.id),
      senderName: me.displayName,
      isInternalNote: true,
      content: `聊天记录已发送至 ${to.join('、')}（${attachmentFormat.toUpperCase()} 附件${includeInternal ? '，含内部备注' : ''}）`,
      source: 'desk',
    });
    await publishDeskEvent({
      type: 'message.created',
      conversationId: id,
      siteId: conv.siteId,
      payload: { message },
    });

    return ok({ sent: true, to, messageId: result.messageId, attachment: transcriptFilename(conv, attachmentFormat) });
  } catch (err) {
    if (err instanceof MailNotConfiguredError) return fail(err.message, 400, 'MAIL_NOT_CONFIGURED');
    if (err instanceof MailSendError) return fail(err.message, 502, 'MAIL_SEND_FAILED');
    return handleApiError(err);
  }
}
