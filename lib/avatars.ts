/**
 * 客服头像预设（V1.7）
 * ------------------------------------------------------------
 * - **默认头像 = 本站 LOGO**（`public/avatars/default.png`，与 `public/waachat-logo.png` 同源）；
 * - 另有 **7 个通用风格**的备用头像（渐变底 + 白色人像剪影，圆形裁切友好）；
 * - 用户还可以在后台**自定义上传**（`POST /api/admin/upload`），覆盖预设。
 *
 * 预设资源是**项目内置**的，任何部署开箱即用；生成脚本 `scripts/generate-avatars.mjs`。
 *
 * ⚠️ 头像是**根相对路径**，写进 DOM 时必须走 `withBase()`（子路径部署会丢前缀）。
 */

/** 默认头像（本站 LOGO） */
export const DEFAULT_AVATAR_URL = '/avatars/default.png';

/** 全部预设头像：第 1 个是默认（LOGO），后 7 个是备用 */
export const PRESET_AVATARS: Array<{ url: string; label: string }> = [
  { url: '/avatars/default.png', label: '本站 LOGO' },
  { url: '/avatars/avatar-1.png', label: '靛蓝' },
  { url: '/avatars/avatar-2.png', label: '天青' },
  { url: '/avatars/avatar-3.png', label: '翠绿' },
  { url: '/avatars/avatar-4.png', label: '琥珀' },
  { url: '/avatars/avatar-5.png', label: '橙红' },
  { url: '/avatars/avatar-6.png', label: '品红' },
  { url: '/avatars/avatar-7.png', label: '石板灰' },
];

/**
 * 归一化头像地址：**空值 = 用默认头像**。
 * 库里存空串表示「没有自定义头像」，展示时回落到本站 LOGO。
 */
export function resolveAvatarUrl(raw?: string | null): string {
  const v = (raw || '').trim();
  return v || DEFAULT_AVATAR_URL;
}
