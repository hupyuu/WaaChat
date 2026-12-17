import { requireAdmin } from '@/lib/auth';
import { triggerRoutingSweep } from '@/lib/repos/routing';
import { validateBusinessHours } from '@/lib/business-hours';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import {
  deleteSite,
  getSiteById,
  sanitizeSiteForAdmin,
  updateSite,
  validateWidgetDisplayRules,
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
      autoTransferSec?: number;
      isActive?: boolean;
      rotateSecret?: boolean;
      businessHours?: unknown;
      channelBindings?: SiteChannelBinding[];
    };
    let businessHours;
    if (body.businessHours !== undefined) {
      const checked = validateBusinessHours(body.businessHours);
      if (!checked.ok) return fail(checked.message, 400);
      businessHours = checked.value;
    }
    let widgetConfig = body.widgetConfig;
    if (widgetConfig?.displayRules !== undefined) {
      const checked = validateWidgetDisplayRules(widgetConfig.displayRules);
      if (!checked.ok) return fail(checked.message, 400);
      widgetConfig = { ...widgetConfig, displayRules: checked.value };
    }
    const site = await updateSite(id, {
      name: body.name,
      allowedOrigins: body.allowedOrigins,
      contextWebhookUrl: body.contextWebhookUrl,
      widgetConfig,      isActive: body.isActive,
      rotateSecret: body.rotateSecret,
      channelBindings: body.channelBindings,
      businessHours,
      routingMode:
        body.routingMode === 'manual' || body.routingMode === 'round_robin' || body.routingMode === 'least_busy'
          ? body.routingMode
          : undefined,
      autoTransferSec: typeof body.autoTransferSec === 'number' ? body.autoTransferSec : undefined,
    });
    // 分配策略变更后立刻跑一轮，让新策略对现有排队会话生效
    if (body.routingMode !== undefined || body.autoTransferSec !== undefined) {
      void triggerRoutingSweep().catch(() => {});
    }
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
