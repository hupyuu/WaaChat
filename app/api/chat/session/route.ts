import { verifyJwt } from '@/lib/crypto';
import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import {
  getConversationById,
  getOrCreateVisitorConversation,
  listMessages,
  upsertVisitor,
} from '@/lib/repos/conversations';
import { getSiteByKey } from '@/lib/repos/sites';
import { listAgents } from '@/lib/repos/agents';
import { getQueueInfo } from '@/lib/repos/routing';
import { describeBusinessHours, getBusinessState } from '@/lib/business-hours';
import { transferBotToHuman } from '@/lib/bot';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

export async function POST(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const body = (await req.json()) as {
      siteKey?: string;
      token?: string;
      visitorToken?: string;
      name?: string;
      email?: string;
      phone?: string;
      pageUrl?: string;
      forceNew?: boolean;
    };
    if (!body.siteKey?.trim()) return fail('缺少 siteKey', 400, undefined, headers);
    const site = await getSiteByKey(body.siteKey);
    if (!site || !site.isActive) return fail('站点不存在或已停用', 404, undefined, headers);

    let externalUserId: string | null = null;
    let name = body.name || '';
    let email = body.email || '';
    let phone = body.phone || '';
    let avatar = '';
    let meta: Record<string, unknown> | undefined;

    if (body.token?.trim()) {
      const claims = verifyJwt<{
        sub?: string | number;
        name?: string;
        email?: string;
        phone?: string;
        avatar?: string;
        meta?: Record<string, unknown>;
      }>(body.token.trim(), site.siteSecret);
      if (claims?.sub !== undefined) {
        externalUserId = String(claims.sub);
        if (claims.name) name = claims.name;
        if (claims.email) email = claims.email;
        if (claims.phone) phone = claims.phone;
        if (claims.avatar) avatar = claims.avatar;
        if (claims.meta) meta = claims.meta;
      }
    }

    const visitor = await upsertVisitor({
      siteId: site.id,
      visitorToken: body.visitorToken,
      externalUserId,
      name,
      email,
      phone,
      avatar,
      meta,
      lastPageUrl: body.pageUrl,
    });
    if (visitor.isBanned) return fail('当前访客已被限制发起对话', 403, undefined, headers);

    const convRef = await getOrCreateVisitorConversation({
      siteId: site.id,
      visitorId: visitor.id,
      ticketPrefix: site.widgetConfig.ticketPrefix,
      forceNew: body.forceNew,
      // 默认由知识库机器人先接待（后台可按站点关闭）
      botMode: site.widgetConfig.botEnabled !== false,
    });
    // 后台关掉机器人后，已经处于机器人模式的会话在访客下次进入时自动转人工
    if (!convRef.isNew && site.widgetConfig.botEnabled === false) {
      const existingConv = await getConversationById(convRef.id);
      if (existingConv?.status === 'bot') {
        await transferBotToHuman({
          conversationId: existingConv.id,
          siteId: site.id,
          visitorId: visitor.id,
          visitorName: visitor.name || '访客',
          visitorContact: visitor.phone || visitor.email || '',
        });
      }
    }
    const [conversation, messages, allAgents] = await Promise.all([
      getConversationById(convRef.id),
      listMessages(convRef.id, false),
      listAgents(),
    ]);
    const activeAgents = allAgents.filter((a) => a.isActive);
    const onlineAgents = activeAgents.filter((a) => a.status === 'online');
    const displayAgents = (onlineAgents.length > 0 ? onlineAgents : activeAgents).slice(0, 3).map((a) => ({
      id: a.id,
      displayName: a.displayName,
      avatarUrl: a.avatarUrl,
      showAvatar: a.showAvatar,
      status: a.status,
    }));
    // V1.5 · 批次 3：访客侧排队信息（只读）
    const queue = await getQueueInfo(convRef.id, site.id);
    // V1.5 · 批次 7：营业时间 / 是否走离线留言流程（数据库时钟）
    const business = await getBusinessState(site.businessHours);

    return ok(
      {
        site: {
          id: site.id,
          siteKey: site.siteKey,
          name: site.name,
          widgetConfig: site.widgetConfig,
          businessHours: site.businessHours,
          business: { ...business, summary: describeBusinessHours(site.businessHours) },
          agents: displayAgents,
          onlineCount: onlineAgents.length,
        },
        visitor: {
          id: visitor.id,
          visitorToken: visitor.visitorToken,
          name: visitor.name,
          email: visitor.email,
          phone: visitor.phone,
          externalUserId: visitor.externalUserId,
          preChatCompleted: Boolean((visitor.meta as Record<string, unknown> | null)?.preChatCompleted),
        },
        conversation,
        messages,
        queue,
      },
      200,
      headers,
    );
  } catch (err) {
    return handleApiError(err, headers);
  }
}
