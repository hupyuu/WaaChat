import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import {
  deleteSite,
  getSiteById,
  sanitizeSiteForAdmin,
  updateSite,
  type SiteChannelBinding,
  type WidgetConfig,
} from '@/lib/repos/sites';

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    const site = await getSiteById(id);
    if (!site) return fail('站点不存在', 404);
    const reveal = new URL(req.url).searchParams.get('reveal') === '1';
    return ok({ site: sanitizeSiteForAdmin(site, reveal) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    const body = (await req.json()) as {
      name?: string;
      allowedOrigins?: string[];
      contextWebhookUrl?: string;
      widgetConfig?: Partial<WidgetConfig>;
      routingMode?: 'manual' | 'round_robin' | 'least_busy';
      isActive?: boolean;
      rotateSecret?: boolean;
      channelBindings?: SiteChannelBinding[];
    };
    const site = await updateSite(id, body);
    return ok({ site: sanitizeSiteForAdmin(site, Boolean(body.rotateSecret)) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAdmin();
    const id = parseIntId((await ctx.params).id);
    await deleteSite(id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
