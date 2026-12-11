import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import {
  AGENT_EDIT_WINDOW_SEC,
  AGENT_RECALL_WINDOW_SEC,
  applyMessageAction,
} from '@/lib/message-actions';
import { getConversationById, getMessageAgeSeconds, getMessageById } from '@/lib/repos/conversations';

export const dynamic = 'force-dynamic';

/**
 * V1.5 · 批次 5：客服编辑 / 撤回**自己发的**消息。
 *
 * 规则（都是有意为之，别顺手放宽）：
 *  - 只能动自己的消息（`sender_type='agent'` 且 `sender_id = 我`）；
 *  - 只允许 `source='desk'` 的消息 —— 来自钉钉/企微/TG/飞书/Slack 的消息
 *    要保持 `external_msg_id` 幂等与渠道侧顺序一致，**只读**；
 *  - 编辑仅限纯文本消息（图片/文件消息没有可编辑的正文）；
 *  - 时间窗：编辑 / 撤回均 15 分钟。
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string; msgId: string }> }) {
  try {
    const me = await requireAgent();
    const { id: rawId, msgId: rawMsgId } = await ctx.params;
    const id = parseIntId(rawId);
    const msgId = parseIntId(rawMsgId);

    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);

    const msg = await getMessageById(msgId);
    if (!msg || msg.conversationId !== conv.id) return fail('消息不存在', 404);

    const body = (await req.json().catch(() => ({}))) as { action?: string; content?: string };
    const action = body.action === 'recall' ? 'recall' : body.action === 'edit' ? 'edit' : null;
    if (!action) return fail('不支持的操作', 400);

    if (msg.senderType !== 'agent' || msg.senderId !== String(me.id)) {
      return fail('只能编辑或撤回自己发送的消息', 403);
    }
    if (msg.recalledAt) return fail('消息已撤回', 400);
    if (msg.source !== 'desk') {
      return fail('来自 IM 渠道的消息不支持编辑或撤回', 400);
    }

    const age = await getMessageAgeSeconds(msgId);
    if (age === null) return fail('消息不存在', 404);

    if (action === 'edit') {
      if (msg.msgType !== 'text' || msg.attachments.length > 0) {
        return fail('只有纯文本消息可以编辑', 400);
      }
      if (age > AGENT_EDIT_WINDOW_SEC) {
        return fail('超过 15 分钟的消息不能编辑', 400);
      }
      const content = (body.content ?? '').trim();
      if (!content) return fail('消息内容不能为空', 400);
      if (content.length > 5000) return fail('消息内容过长', 400);
      const message = await applyMessageAction(conv, msgId, 'edit', content);
      return ok({ message });
    }

    if (age > AGENT_RECALL_WINDOW_SEC) {
      return fail('超过 15 分钟的消息不能撤回', 400);
    }
    const message = await applyMessageAction(conv, msgId, 'recall');
    return ok({ message });
  } catch (err) {
    return handleApiError(err);
  }
}
