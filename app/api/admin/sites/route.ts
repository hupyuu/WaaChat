import { requireAdmin } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { createSite, listSites, sanitizeSiteForAdmin, type SiteChannelBinding, type WidgetConfig } from '@/lib/repos/sites';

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
      channelBindings?: SiteChannelBinding[];
    };
    const site = await createSite({
      siteKey: body.siteKey || '',
      name: body.name || '',
      allowedOrigins: body.allowedOrigins,
      contextWebhookUrl: body.contextWebhookUrl,
      widgetConfig: body.widgetConfig,
      routingMode: body.routingMode,
      channelBindings: body.channelBindings,
    });
    // Return full secret once upon creation
    return ok({ site: sanitizeSiteForAdmin(site, true) }, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
