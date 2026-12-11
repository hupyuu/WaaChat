import type { Metadata } from 'next';
import './globals.css';
import { BASE_PATH } from '@/lib/base-path';

export const metadata: Metadata = {
  title: 'WaaChat · 开源多租户实时客服中心',
  description: 'Open-source multi-tenant LiveChat & omnichannel IM support hub',
};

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

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="zh-CN">
      <head>
        <script dangerouslySetInnerHTML={{ __html: basePathBootstrap }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
