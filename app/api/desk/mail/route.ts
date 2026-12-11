import { requireAgent } from '@/lib/auth';
import { handleApiError, ok } from '@/lib/http';
import { getMailStatus } from '@/lib/mailer';

export const dynamic = 'force-dynamic';

/**
 * V1.5 · 批次 6：邮件服务状态（给前端决定要不要禁用「发送邮件」按钮）
 * GET /api/desk/mail → { configured, host, port, secure, from, auth }
 * ⚠️ 只回显连接信息，绝不回显密码。
 */
export async function GET() {
  try {
    await requireAgent();
    return ok(getMailStatus());
  } catch (err) {
    return handleApiError(err);
  }
}
