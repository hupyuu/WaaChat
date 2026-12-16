import { corsHeaders, fail, handleApiError, ok } from '@/lib/http';
import { getSiteByKey } from '@/lib/repos/sites';
import { listAgents } from '@/lib/repos/agents';
import { describeBusinessHours, getBusinessState } from '@/lib/business-hours';

export async function OPTIONS(req: Request) {
  return new Response(null, { status: 204, headers: corsHeaders(req.headers.get('origin')) });
}

/**
 * 公开接口：挂件（widget.js）初始化时拉取站点外观主题、在线客服头像与营业状态。
 * 只返回公开字段，不包含任何密钥。
 */
export async function GET(req: Request) {
  const headers = corsHeaders(req.headers.get('origin'));
  try {
    const { searchParams } = new URL(req.url);
    const siteKey = (searchParams.get('siteKey') || '').trim();
    if (!siteKey) return fail('缺少 siteKey', 400, undefined, headers);

    const site = await getSiteByKey(siteKey);
    if (!site || !site.isActive) return fail('站点不存在或已停用', 404, undefined, headers);

    const [allAgents, business] = await Promise.all([
      listAgents(),
      getBusinessState(site.businessHours),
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

    return ok(
      {
        siteKey: site.siteKey,
        name: site.name,
        widgetConfig: site.widgetConfig,
        agents: displayAgents,
        onlineCount: onlineAgents.length,
        business: { ...business, summary: describeBusinessHours(site.businessHours) },
      },
      200,
      headers,
    );
  } catch (err) {
    return handleApiError(err, headers);
  }
}
