import { requireAdmin } from '@/lib/auth';
import { fail, handleApiError, ok } from '@/lib/http';
import { generateKbWithAi } from '@/lib/kb-ai';
import { AI_KB_PROMPT_MAX_LEN } from '@/lib/kb-ai-shared';
import { getSiteAiConfigRuntime } from '@/lib/repos/ai-config';
import { getSiteById } from '@/lib/repos/sites';

/**
 * POST /api/admin/kb/ai-generate
 * 读取提示词中的网站内容，用站点配置的 AI 生成知识库条目并自动写入。
 * 每次最多新增 AI_KB_MAX_ENTRIES_PER_RUN 条，自动跳过已有重复内容。
 */
export async function POST(req: Request) {
  try {
    await requireAdmin();
    const body = (await req.json()) as { siteId?: number | string; prompt?: string };
    const siteId = Number(body.siteId);
    if (!Number.isInteger(siteId) || siteId <= 0) return fail('无效的站点 ID');
    const site = await getSiteById(siteId);
    if (!site) return fail('站点不存在', 404);

    const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
    if (!prompt) return fail('请输入提示词');
    if (prompt.length > AI_KB_PROMPT_MAX_LEN) {
      return fail(`提示词不能超过 ${AI_KB_PROMPT_MAX_LEN} 字`);
    }

    const config = await getSiteAiConfigRuntime(siteId);
    const result = await generateKbWithAi({ siteId, prompt, config });
    return ok({ result });
  } catch (err) {
    return handleApiError(err);
  }
}
