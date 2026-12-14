import { withBase } from '@/lib/base-path';

/**
 * 客服头像（V1.6）。
 *
 * 规则：
 *  - `show === false` → **完全不渲染**（客服在后台关掉了「显示客服头像」）；
 *  - 有 `url` → 渲染图片（上传后是 `/api/uploads/...`，需要 withBase 加前缀）；
 *  - 没有 `url` → 渲染昵称首字的圆形色块。
 */
export function AgentAvatar({
  name,
  url,
  show = true,
  size = 28,
  className = '',
}: {
  name: string;
  url?: string | null;
  show?: boolean;
  size?: number;
  className?: string;
}) {
  if (!show) return null;
  const style = { width: size, height: size };
  if (url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={withBase(url)}
        alt={name || '客服'}
        title={name || '客服'}
        className={`rounded-full object-cover border border-slate-200 shrink-0 ${className}`}
        style={style}
      />
    );
  }
  return (
    <span
      title={name || '客服'}
      className={`rounded-full bg-blue-100 text-blue-700 flex items-center justify-center font-semibold shrink-0 ${className}`}
      style={{ ...style, fontSize: Math.max(10, Math.round(size * 0.42)) }}
    >
      {(name || '客').slice(0, 1).toUpperCase()}
    </span>
  );
}
