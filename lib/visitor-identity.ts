import { verifyJwt } from './crypto';
import { upsertVisitor, type VisitorRecord } from './repos/conversations';
import { getSiteByKey, type SiteRecord } from './repos/sites';

export type VisitorIdentityResult =
  | { ok: true; site: SiteRecord; visitor: VisitorRecord }
  | { ok: false; status: number; message: string };

/**
 * 解析访客身份（不创建会话）
 * 与 /api/chat/session 的身份逻辑保持一致：
 *   1. siteKey → 站点（必须启用）
 *   2. 可选 JWT（站点密钥签名）→ externalUserId / 昵称 / 联系方式
 *   3. upsertVisitor：优先按 external_user_id 命中，其次 visitorToken
 * 供「访客实时追踪 / Sneak peek / 访客 SSE」这些**不该创建会话**的接口使用。
 */
export async function resolveVisitorIdentity(input: {
  siteKey?: string;
  token?: string;
  visitorToken?: string;
  pageUrl?: string;
}): Promise<VisitorIdentityResult> {
  if (!input.siteKey?.trim()) return { ok: false, status: 400, message: '缺少 siteKey' };
  const site = await getSiteByKey(input.siteKey.trim());
  if (!site || !site.isActive) return { ok: false, status: 404, message: '站点不存在或已停用' };

  let externalUserId: string | null = null;
  let name = '';
  let email = '';
  let phone = '';
  let avatar = '';
  let meta: Record<string, unknown> | undefined;

  if (input.token?.trim()) {
    const claims = verifyJwt<{
      sub?: string | number;
      name?: string;
      email?: string;
      phone?: string;
      avatar?: string;
      meta?: Record<string, unknown>;
    }>(input.token.trim(), site.siteSecret);
    if (claims?.sub !== undefined) {
      externalUserId = String(claims.sub);
      if (claims.name) name = claims.name;
      if (claims.email) email = claims.email;
      if (claims.phone) phone = claims.phone;
      if (claims.avatar) avatar = claims.avatar;
      if (claims.meta) meta = claims.meta;
    }
  }

  const visitor = await upsertVisitor({
    siteId: site.id,
    visitorToken: input.visitorToken,
    externalUserId,
    name,
    email,
    phone,
    avatar,
    meta,
    lastPageUrl: input.pageUrl,
  });
  if (visitor.isBanned) return { ok: false, status: 403, message: '当前访客已被限制访问' };

  return { ok: true, site, visitor };
}
