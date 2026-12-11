import { getConversationById, getVisitorById, type ConversationSummary, type VisitorRecord } from './repos/conversations';

/**
 * 访客侧鉴权：请求头 `x-visitor-token` 或 query `?visitorToken=`，必须与会话所属访客的 token 一致。
 * 失败抛 `Error('UNAUTHORIZED')`（`handleApiError` 会映射成 401）。
 * ⚠️ 访客 token **不能**只放在 body 里 —— body 只在有 body 的请求里才读得到。
 */
export async function authorizeVisitor(
  req: Request,
  conversationId: number,
): Promise<{ conv: ConversationSummary; visitor: VisitorRecord }> {
  const conv = await getConversationById(conversationId);
  if (!conv) throw new Error('会话不存在');
  const visitor = await getVisitorById(conv.visitorId);
  if (!visitor) throw new Error('访客不存在');
  const token =
    req.headers.get('x-visitor-token') || new URL(req.url).searchParams.get('visitorToken') || '';
  if (!token || token !== visitor.visitorToken) {
    throw new Error('UNAUTHORIZED');
  }
  return { conv, visitor };
}
