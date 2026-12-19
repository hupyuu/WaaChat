/**
 * 子路径部署（basePath）统一前缀工具。
 *
 * WaaChat 常被挂在某个域名的子路径下（例如 https://example.com/waachat/），
 * 以便「不单独申请域名」就能给 HTTPS 站点嵌入 widget.js / iframe 聊天窗口。
 *
 * - `next.config.ts` 用同一个环境变量设置 Next 的 `basePath`
 *   （Next 会自动给 `next/link`、`router.push`、静态资源、`redirect()` 加前缀）；
 * - 但业务代码里的 `fetch('/api/...')` / `new EventSource('/api/stream/...')`
 *   **不会**被 Next 自动加前缀 → 由 `app/layout.tsx` 里的内联脚本统一兜底；
 * - 图片/附件等直接写进 DOM 的根相对 URL，用 `withBase()` 手动加前缀。
 *
 * `NEXT_PUBLIC_*` 会在构建期被内联进客户端产物，因此这里可以安全地在前后端共用。
 */
export const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH || '').replace(/\/+$/, '');

/** 给根相对 URL 加 basePath；绝对地址 / data: / blob: / 已带前缀的一律原样返回。 */
export function withBase(url: string | null | undefined): string {
  if (!url) return '';
  if (!url.startsWith('/')) return url;
  if (!BASE_PATH) return url;
  if (url === BASE_PATH || url.startsWith(`${BASE_PATH}/`)) return url;
  return BASE_PATH + url;
}
