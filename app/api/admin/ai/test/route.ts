import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { testAiConnection } from '@/lib/ai';
import { getSiteAiConfigRuntime } from '@/lib/repos/ai-config';
import { getSiteById } from '@/lib/repos/sites';

/**
 * POST /api/admin/ai/test
 * 用于后台「测试连接」：优先使用表单里尚未保存的 baseUrl / model / apiKey / timeout，
 * 留空的 API Key 则回落到数据库里已保存的密钥。密钥永不回显。
 */
export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json()) as {
      siteId?: number | string;
      baseUrl?: string;
      model?: string;
      apiKey?: string;
      timeoutSec?: number;
    };
    const siteId = Number(body.siteId);
    if (!Number.isInteger(siteId) || siteId <= 0) return fail('无效的站点 ID');
    const site = await getSiteById(siteId);
    if (!site) return fail('站点不存在', 404);

    const stored = await getSiteAiConfigRuntime(siteId);
    const baseUrl = typeof body.baseUrl === 'string' && body.baseUrl.trim() ? body.baseUrl : stored.baseUrl;
    const model = typeof body.model === 'string' && body.model.trim() ? body.model : stored.model;
    const apiKey =
      typeof body.apiKey === 'string' && body.apiKey.trim() ? body.apiKey.trim() : stored.apiKey;
    if (!apiKey) return fail('请填写 API Key');
    const timeoutSec = body.timeoutSec === undefined ? stored.timeoutSec : Number(body.timeoutSec);

    try {
      const result = await testAiConnection({ baseUrl, model, apiKey, timeoutSec });
      return ok({ connected: true, reply: result.reply });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'AI 连接失败';
      return fail(message, 400);
    }
  } catch (err) {
    return handleApiError(err);
  }
}
