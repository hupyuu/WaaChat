import { requireAgent } from '@/lib/auth';
import { fail, handleApiError, ok, parseIntId } from '@/lib/http';
import { getVisitorProfile, updateVisitorProfile } from '@/lib/repos/visitors';

export const dynamic = 'force-dynamic';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const CONTROL_RE = /[\u0000-\u001f\u007f]/g;
const CONTROL_KEEP_NL_RE = /[\u0000-\u0009\u000b-\u001f\u007f]/g;

function clean(value: unknown, max: number, keepNewlines = false): string {
  const text = typeof value === 'string' ? value : '';
  return text
    .replace(keepNewlines ? CONTROL_KEEP_NL_RE : CONTROL_RE, '')
    .trim()
    .slice(0, max);
}

/**
 * V1.5 · 批次 6：访客档案（360° 视图）
 *
 * GET /api/desk/visitors/:id → { visitor, stats, conversations, sessions, pageviews }
 */
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const profile = await getVisitorProfile(id);
    if (!profile) return fail('访客不存在', 404);
    return ok(profile);
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PATCH /api/desk/visitors/:id  { name?, email?, phone?, note? }
 * 只更新传了的字段；返回更新后的完整档案，前端直接替换本地状态。
 */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  try {
    await requireAgent();
    const id = parseIntId((await ctx.params).id);
    const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

    const patch: { name?: string; email?: string; phone?: string; note?: string } = {};
    if ('name' in body) {
      const name = clean(body.name, 80);
      if (!name) return fail('访客姓名不能为空');
      patch.name = name;
    }
    if ('email' in body) {
      const email = clean(body.email, 128);
      if (email && !EMAIL_RE.test(email)) return fail('邮箱格式不正确');
      patch.email = email;
    }
    if ('phone' in body) {
      patch.phone = clean(body.phone, 48);
    }
    if ('note' in body) {
      patch.note = clean(body.note, 1000, true);
    }

    if (Object.keys(patch).length === 0) return fail('没有需要更新的字段');

    const updated = await updateVisitorProfile(id, patch);
    if (!updated) return fail('访客不存在', 404);

    const profile = await getVisitorProfile(id);
    if (!profile) return fail('访客不存在', 404);
    return ok(profile);
  } catch (err) {
    return handleApiError(err);
  }
}
