import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import {
  DEFAULT_AI_DAILY_LIMIT_PER_IP,
  getSiteAiConfigAdmin,
  upsertSiteAiConfig,
} from '@/lib/repos/ai-config';
import { getSiteById } from '@/lib/repos/sites';

async function requireSiteId(raw: unknown): Promise<number> {
  const siteId = Number(raw);
  if (!Number.isInteger(siteId) || siteId <= 0) throw new Error('无效的站点 ID');
  const site = await getSiteById(siteId);
  if (!site) throw new Error('站点不存在');
  return siteId;
}

/** GET /api/admin/ai?siteId= → 站点 AI 配置（永远不返回 API Key 明文） */
export async function GET(req: Request) {
  try {
    await requireAdmin();
    const siteId = await requireSiteId(new URL(req.url).searchParams.get('siteId'));
    return ok({ config: await getSiteAiConfigAdmin(siteId) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json()) as {
      siteId?: number | string;
      enabled?: boolean;
      baseUrl?: string;
      model?: string;
      apiKey?: string;
      clearApiKey?: boolean;
      systemPrompt?: string;
      timeoutSec?: number;
      dailyLimitPerIp?: number | string;
    };
    const siteId = await requireSiteId(body.siteId);
    const config = await upsertSiteAiConfig({
      siteId,
      enabled: body.enabled === true,
      baseUrl: typeof body.baseUrl === 'string' ? body.baseUrl : '',
      model: typeof body.model === 'string' ? body.model : '',
      systemPrompt: typeof body.systemPrompt === 'string' ? body.systemPrompt : '',
      timeoutSec: body.timeoutSec === undefined ? 20 : Number(body.timeoutSec),
      dailyLimitPerIp:
        body.dailyLimitPerIp === undefined || body.dailyLimitPerIp === null
          ? DEFAULT_AI_DAILY_LIMIT_PER_IP
          : Number(body.dailyLimitPerIp),
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : '',
      clearApiKey: body.clearApiKey === true,
    });
    return ok({ config });
  } catch (err) {
    return handleApiError(err);
  }
}
