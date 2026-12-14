import type { Metadata } from 'next';
import './globals.css';
import { BASE_PATH } from '@/lib/base-path';
import { getRequestLocale } from '@/lib/i18n/server';
import { I18nProvider } from '@/components/i18n-provider';

export const metadata: Metadata = {
  title: 'WaaChat · 开源多租户实时客服中心',
  description: 'Open-source multi-tenant LiveChat & omnichannel IM support hub',
  // favicon / apple-touch-icon 走文件约定（app/icon.png、app/apple-icon.png），
  // 由 Next 自动加上 basePath，比手写 `icons` 更稳。
};

/**
 * 全部路由强制动态渲染。
 *
 * 根布局要用 `cookies()` 读语言（`<html lang>` 与首屏文案必须一致），
 * 而 WaaChat 本来就是「带登录态的实时应用」，不存在需要静态缓存的页面。
 * 不写这一行的话，Next 可能把部分路由当静态页预渲染 → 服务端按 Accept-Language
 * 渲染、客户端按 cookie 渲染 → hydration 报错。
 */
export const dynamic = 'force-dynamic';

/**
 * 子路径部署时，业务代码里的 `fetch('/api/...')` 与 `new EventSource('/api/stream/...')`
 * **不会**被 Next 自动加上 basePath（只有 next/link、router、静态资源会）。
 * 这里用一段内联脚本在 React 之前统一兜底，避免逐个改调用点。
 * 未配置 basePath 时脚本直接 return，零开销。
 */
const basePathBootstrap = `
(function () {
  var BASE = ${JSON.stringify(BASE_PATH)};
  if (!BASE) return;
  function patch(url) {
    return typeof url === 'string' && url.charAt(0) === '/' && url !== BASE && url.indexOf(BASE + '/') !== 0
      ? BASE + url
      : url;
  }
  var _fetch = window.fetch;
  if (_fetch) {
    window.fetch = function (input, init) {
      return _fetch.call(this, patch(input), init);
    };
  }
  var _ES = window.EventSource;
  if (_ES) {
    var Patched = function (url, opts) { return new _ES(patch(url), opts); };
    Patched.prototype = _ES.prototype;
    Patched.CONNECTING = _ES.CONNECTING;
    Patched.OPEN = _ES.OPEN;
    Patched.CLOSED = _ES.CLOSED;
    window.EventSource = Patched;
  }
})();
`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // V1.6：按 cookie / Accept-Language 决定语言（根布局用 cookies() → 页面走动态渲染）
  const locale = await getRequestLocale();
  return (
    <html lang={locale === 'en' ? 'en' : 'zh-CN'}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: basePathBootstrap }} />
      </head>
      <body>
        <I18nProvider initialLocale={locale}>{children}</I18nProvider>
      </body>
    </html>
  );
}
