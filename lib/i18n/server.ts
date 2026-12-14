import { cookies, headers } from 'next/headers';
import { LOCALE_COOKIE, normalizeLocale, type Locale } from './types';

/**
 * 服务端读取当前语言。
 *
 * 优先级：cookie（用户手动切过） → `Accept-Language`（浏览器） → 简体中文。
 *
 * ⚠️ `cookies()` / `headers()` **必须直接调用、不要用 try/catch 吞掉异常**：
 *    Next 靠「有没有调用动态 API」来判断这条路由能不能静态渲染。一旦异常被吞掉，
 *    路由会被当成静态页预渲染（cookie 读不到、只能退回 Accept-Language），
 *    于是「服务端渲染的语言」和「客户端按 cookie 渲染的语言」对不上 → hydration 报错。
 *    根布局上还有 `export const dynamic = 'force-dynamic'` 兜底。
 */
export async function getRequestLocale(): Promise<Locale> {
  const jar = await cookies();
  const fromCookie = normalizeLocale(jar.get(LOCALE_COOKIE)?.value);
  if (fromCookie) return fromCookie;

  const h = await headers();
  const accept = h.get('accept-language') || '';
  const first = accept.split(',')[0]?.trim();
  const fromHeader = normalizeLocale(first);
  if (fromHeader) return fromHeader;

  return 'zh';
}
