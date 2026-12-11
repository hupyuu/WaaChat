import { corsHeaders, fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { VISITOR_RECALL_WINDOW_SEC, applyMessageAction } from '@/lib/message-actions';
import { getMessageAgeSeconds, getMessageById } from '@/lib/repos/conversations';
import { authorizeVisitor } from '@/lib/visitor-auth';

export const dynamic = 'force-dynamic';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * V1.5 · 批次 5：访客撤回**自己刚发的**消息。
 *  - 只允许 `sender_type='visitor'` 且 `sender_id = 自己`、`source='web'`；
 *  - 时间窗 2 分钟（和主流 IM 一致，避免事后赖账）；
 *  - 访客不能编辑。
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string; msgId: string }> }) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const { id: rawId, msgId: rawMsgId } = await ctx.params;
    const id = parseIntId(rawId);
    const msgId = parseIntId(rawMsgId);

    const { conv, visitor } = await authorizeVisitor(req, id);

    const msg = await getMessageById(msgId);
    if (!msg || msg.conversationId !== conv.id) return fail('消息不存在', 404, undefined, headers);

    const body = (await req.json().catch(() => ({}))) as { action?: string };
    if (body.action !== 'recall') return fail('不支持的操作', 400, undefined, headers);

    if (msg.senderType !== 'visitor' || msg.senderId !== String(visitor.id)) {
      return fail('只能撤回自己发送的消息', 403, undefined, headers);
    }
    if (msg.recalledAt) return fail('消息已撤回', 400, undefined, headers);
    if (msg.source !== 'web') return fail('该消息不支持撤回', 400, undefined, headers);

    const age = await getMessageAgeSeconds(msgId);
    if (age === null) return fail('消息不存在', 404, undefined, headers);
    if (age > VISITOR_RECALL_WINDOW_SEC) {
      return fail('超过 2 分钟的消息不能撤回', 400, undefined, headers);
    }

    const message = await applyMessageAction(conv, msgId, 'recall');
    return ok({ message }, 200, headers);
  } catch (err) {
    return handleApiError(err, headers);
  }
}
