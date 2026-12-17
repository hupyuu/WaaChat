import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { validateBusinessHours } from '@/lib/business-hours';
import {
  createSite,
  listSites,
  sanitizeSiteForAdmin,
  validateWidgetDisplayRules,
  type SiteChannelBinding,
  type WidgetConfig,
} from '@/lib/repos/sites';

function normalizeRoutingMode(raw?: string): 'manual' | 'round_robin' | 'least_busy' | undefined {
  return raw === 'manual' || raw === 'round_robin' || raw === 'least_busy' ? raw : undefined;
}

export async function GET() {
  try {
    await requireAdmin();
    const sites = await listSites();
    return ok({ sites: sites.map((s) => sanitizeSiteForAdmin(s, false)) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json()) as {
      siteKey?: string;
      name?: string;
      allowedOrigins?: string[];
      contextWebhookUrl?: string;
      widgetConfig?: Partial<WidgetConfig>;
      routingMode?: 'manual' | 'round_robin' | 'least_busy';
      autoTransferSec?: number;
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
    const site = await createSite({
      siteKey: body.siteKey || '',
      name: body.name || '',
      allowedOrigins: body.allowedOrigins,
      contextWebhookUrl: body.contextWebhookUrl,
      widgetConfig,
      routingMode: normalizeRoutingMode(body.routingMode),
      autoTransferSec: body.autoTransferSec,
      businessHours,
      channelBindings: body.channelBindings,
    });
    // Return full secret once upon creation
    return ok({ site: sanitizeSiteForAdmin(site, true) }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
