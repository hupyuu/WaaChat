import { withBase } from '@/lib/base-path';

/**
 * 项目 LOGO。
 *
 * ⚠️ 图片放在 `public/` 下，浏览器直接按根相对路径取；
 * 子路径部署（`NEXT_PUBLIC_BASE_PATH=/waachat`）时 **Next 不会**给
 * 写进 DOM 的 `<img src>` 自动加前缀，必须走 `withBase()`（见 CLAUDE.md C2）。
 */
export function BrandLogo({
  size = 32,
  className = '',
  alt = 'WaaChat',
}: {
  size?: number;
  className?: string;
  alt?: string;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={withBase('/waachat-logo.png')}
      width={size}
      height={size}
      alt={alt}
      className={className}
      style={{ width: size, height: size }}
    />
  );
}
