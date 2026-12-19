import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { publishChatEvent, publishDeskEvent, publishVisitorEvent } from '@/lib/realtime';
import {
  addMessage,
  claimConversation,
  getConversationById,
  type AttachmentItem,
} from '@/lib/repos/conversations';
import { isParticipant } from '@/lib/repos/participants';
import { markTicketReplied } from '@/lib/repos/tickets';
import { normalizeProductImageRatioOverride } from '@/lib/product-card';

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);

    const body = (await req.json()) as {
      content?: string;
      attachments?: AttachmentItem[];
      isInternalNote?: boolean;
    };
    const content = (body.content ?? '').trim();
    const safeUrl = (raw?: string) => {
      const s = (raw || '').trim();
      if (!s) return '';
      if (/^https?:\/\//i.test(s) || (s.startsWith('/') && !s.startsWith('//'))) return s.slice(0, 512);
      return '';
    };
    const attachments: AttachmentItem[] = (Array.isArray(body.attachments) ? body.attachments.slice(0, 5) : []).map((a) => {
      if (a.productCard) {
        return {
          url: safeUrl(a.productCard.productUrl),
          name: String(a.productCard.title || '商品卡片').slice(0, 160),
          mime: 'application/vnd.waachat.product-card',
          size: 0,
          productCard: {
            id: a.productCard.id,
            sku: a.productCard.sku ? String(a.productCard.sku).slice(0, 64) : undefined,
            title: String(a.productCard.title || '').trim().slice(0, 160),
            description: a.productCard.description ? String(a.productCard.description).trim().slice(0, 400) : undefined,
            price: String(a.productCard.price ?? '0').slice(0, 32),
            originalPrice: a.productCard.originalPrice ? String(a.productCard.originalPrice).slice(0, 32) : undefined,
            currency: a.productCard.currency ? String(a.productCard.currency).slice(0, 12) : 'CNY',
            imageUrl: safeUrl(a.productCard.imageUrl) || undefined,
            imageRatio: normalizeProductImageRatioOverride(a.productCard.imageRatio) || undefined,
            productUrl: safeUrl(a.productCard.productUrl) || undefined,
            ctaLabel: a.productCard.ctaLabel ? String(a.productCard.ctaLabel).trim().slice(0, 40) : '立即查看',
          },
        };
      }
      if (Array.isArray(a.quickReplies)) {
        const opts = a.quickReplies
          .map((q) => String(q || '').trim().slice(0, 40))
          .filter(Boolean)
          .slice(0, 6);
        return {
          url: '',
          name: 'quick-replies',
          mime: 'application/vnd.waachat.quick-replies',
          size: 0,
          quickReplies: opts,
        };
      }
      return a;
    });
    const isInternalNote = Boolean(body.isInternalNote);
    if (!content && attachments.length === 0) return fail('消息内容不能为空');

    if (!conv.assignedAgentId && !isInternalNote) {
      // V1.5 · 批次 5：被 @ 进来的协作人可以直接回复，但**不能抢走负责人**（否则报表归属会被改掉）
      const collaborator = await isParticipant(id, me.id);
      if (!collaborator) await claimConversation(id, me.id);
    }

    const { message } = await addMessage({
      conversationId: id,
      senderType: 'agent',
      senderId: String(me.id),
      senderName: me.displayName,
      isInternalNote,
      content,
      attachments,
      source: 'desk',
    });

    if (!isInternalNote) {
      // V1.5 · 批次 7：客服回复离线留言 → 工单自动转「处理中」并记录最后回复时间
      void markTicketReplied(id).catch(() => {});
      await publishChatEvent(id, { type: 'message.created', payload: { message } });
      // 访客侧通道：让**折叠状态**下的 widget.js 也能弹出未读角标 / 邀请气泡
      await publishVisitorEvent(conv.visitorId, {
        type: 'message.created',
        conversationId: id,
        siteId: conv.siteId,
        payload: { message, ticketNo: conv.ticketNo },
      });
    }
    await publishDeskEvent({
      type: 'message.created',
      conversationId: id,
      siteId: conv.siteId,
      payload: { message },
    });

    return ok({ message }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
