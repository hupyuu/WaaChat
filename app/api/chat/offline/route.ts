import { getBusinessState } from '@/lib/business-hours';
import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import { handleOfflineCapture } from '@/lib/offline';
import { publishChatEvent, publishDeskEvent } from '@/lib/realtime';
import {
  addMessage,
  getConversationById,
  getOrCreateVisitorConversation,
  upsertVisitor,
} from '@/lib/repos/conversations';
import { resolveVisitorIdentity } from '@/lib/visitor-identity';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * V1.5 · 批次 7：离线留言表单提交
 * ------------------------------------------------------------
 * 访客在非营业时间填写「留言 + 联系方式」→ 落一条访客消息 → 转成离线会话并建工单。
 * 只在**营业时间开关开启且当前不在营业时间**时可用。
 */
export async function POST(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const body = (await req.json()) as {
      siteKey?: string;
      token?: string;
      visitorToken?: string;
      pageUrl?: string;
      name?: string;
      email?: string;
      phone?: string;
      content?: string;
    };

    const content = (body.content ?? '').trim();
    if (!content) return fail('请填写留言内容', 400, undefined, headers);
    if (content.length > 2000) return fail('留言内容不能超过 2000 字', 400, undefined, headers);

    const identity = await resolveVisitorIdentity({
      siteKey: body.siteKey,
      token: body.token,
      visitorToken: body.visitorToken,
      pageUrl: body.pageUrl,
    });
    if (!identity.ok) return fail(identity.message, identity.status, undefined, headers);
    const { site, visitor } = identity;

    const state = await getBusinessState(site.businessHours);
    if (!state.offline) {
      return fail('当前为营业时间，请直接发起对话', 409, 'NOT_OFFLINE', headers);
    }

    const name = (body.name ?? '').trim().slice(0, 80);
    const email = (body.email ?? '').trim().slice(0, 128);
    const phone = (body.phone ?? '').trim().slice(0, 48);
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return fail('邮箱格式不正确', 400, undefined, headers);
    }
    if (!email && !phone) {
      return fail('请填写手机号或邮箱，方便我们联系您', 400, undefined, headers);
    }

    const updated = await upsertVisitor({
      siteId: site.id,
      visitorToken: visitor.visitorToken,
      externalUserId: visitor.externalUserId,
      name: name || visitor.name,
      email: email || visitor.email,
      phone: phone || visitor.phone,
      lastPageUrl: body.pageUrl,
    });

    const convRef = await getOrCreateVisitorConversation({
      siteId: site.id,
      visitorId: updated.id,
      ticketPrefix: site.widgetConfig.ticketPrefix,
    });

    const { message } = await addMessage({
      conversationId: convRef.id,
      senderType: 'visitor',
      senderId: String(updated.id),
      senderName: updated.name || '访客',
      content,
      source: 'web',
    });

    await Promise.all([
      publishChatEvent(convRef.id, { type: 'message.created', payload: { message } }),
      publishDeskEvent({
        type: 'message.created',
        conversationId: convRef.id,
        siteId: site.id,
        payload: { message },
      }),
    ]);

    const capture = await handleOfflineCapture({
      conversationId: convRef.id,
      siteId: site.id,
      visitorId: updated.id,
      visitorName: updated.name,
      visitorContact: updated.phone || updated.email || '',
      content,
    });

    const conversation = await getConversationById(convRef.id);
    return ok(
      {
        conversation,
        message,
        offline: capture.captured,
        ticket: capture.ticket,
        ticketCreated: capture.ticketCreated,
      },
      201,
      headers,
    );
  } catch (err) {
    return handleApiError(err, headers);
  }
}
