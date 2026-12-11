import { requireAgent } from '@/lib/auth';
import { fetchSiteContext } from '@/lib/context-webhook';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { getConversationById, getVisitorById } from '@/lib/repos/conversations';
import { getSiteById } from '@/lib/repos/sites';

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const conv = await getConversationById(id);
    if (!conv) return fail('会话不存在', 404);
    const [site, visitor] = await Promise.all([getSiteById(conv.siteId), getVisitorById(conv.visitorId)]);
    if (!site || !visitor) return fail('数据不完整', 404);

    const sections = site.contextWebhookUrl
      ? await fetchSiteContext({
          url: site.contextWebhookUrl,
          siteKey: site.siteKey,
          siteSecret: site.siteSecret,
          externalUserId: visitor.externalUserId,
          visitorName: visitor.name,
          email: visitor.email,
          phone: visitor.phone,
        })
      : null;

    return ok({
      visitor,
      sections: sections ?? [],
      hasWebhook: Boolean(site.contextWebhookUrl),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
