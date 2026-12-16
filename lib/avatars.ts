/**
 * 客服头像预设（V1.8）
 * ------------------------------------------------------------
 * - **默认头像 = 本站 LOGO**（`public/avatars/default.png`，与 `public/waachat-logo.png` 同源）；
 * - 另有 **15 个角色头像**：分男女、不同装扮（西装 / 衬衫 / 卫衣 / POLO / 针织衫 / 工装）、
 *   不同发型（短发 / 寸头 / 光头 / 卷发 / 长发 / 丸子头 / 马尾 / 波波头）；
 * - 用户还可以在后台**自定义上传**（`POST /api/admin/upload`），覆盖预设。
 *
 * 预设资源是**项目内置**的，任何部署开箱即用；生成脚本 `scripts/generate-avatars.mjs`。
 *
 * ⚠️ 头像是**根相对路径**，写进 DOM 时必须走 `withBase()`（子路径部署会丢前缀）。
 */

/** 默认头像（本站 LOGO） */
export const DEFAULT_AVATAR_URL = '/avatars/default.png';

export interface AvatarPreset {
  /** 资源地址（根相对，写进 DOM 前要 withBase） */
  url: string;
  /** 中文名（性别 · 装扮 · 发型） */
  label: string;
  /** 英文名 */
  labelEn: string;
}

/** 全部预设头像：第 1 个是默认（LOGO），后 15 个是角色头像 */
export const PRESET_AVATARS: AvatarPreset[] = [
  { url: '/avatars/default.png', label: '本站 LOGO', labelEn: 'Site logo' },
  { url: '/avatars/avatar-01.png', label: '男 · 西装 · 短发', labelEn: 'Man · Suit · Short hair' },
  { url: '/avatars/avatar-02.png', label: '男 · 衬衫 · 眼镜', labelEn: 'Man · Shirt · Glasses' },
  { url: '/avatars/avatar-03.png', label: '男 · 卫衣 · 寸头', labelEn: 'Man · Hoodie · Buzz cut' },
  { url: '/avatars/avatar-04.png', label: '男 · POLO · 卷发', labelEn: 'Man · Polo · Curly hair' },
  { url: '/avatars/avatar-05.png', label: '男 · 工装 · 光头', labelEn: 'Man · Uniform · Bald' },
  { url: '/avatars/avatar-06.png', label: '男 · 针织衫 · 眼镜', labelEn: 'Man · Sweater · Glasses' },
  { url: '/avatars/avatar-07.png', label: '男 · 西装 · 中长', labelEn: 'Man · Suit · Medium hair' },
  { url: '/avatars/avatar-08.png', label: '男 · 衬衫 · 马尾', labelEn: 'Man · Shirt · Ponytail' },
  { url: '/avatars/avatar-09.png', label: '女 · 西装 · 长发', labelEn: 'Woman · Suit · Long hair' },
  { url: '/avatars/avatar-10.png', label: '女 · 衬衫 · 丸子头', labelEn: 'Woman · Shirt · Bun' },
  { url: '/avatars/avatar-11.png', label: '女 · 卫衣 · 马尾', labelEn: 'Woman · Hoodie · Ponytail' },
  { url: '/avatars/avatar-12.png', label: '女 · 针织衫 · 卷发', labelEn: 'Woman · Sweater · Curly hair' },
  { url: '/avatars/avatar-13.png', label: '女 · POLO · 波波头', labelEn: 'Woman · Polo · Bob' },
  { url: '/avatars/avatar-14.png', label: '女 · 衬衫 · 长直发', labelEn: 'Woman · Shirt · Long hair' },
  { url: '/avatars/avatar-15.png', label: '女 · 工装 · 盘发', labelEn: 'Woman · Uniform · Updo' },
];

/**
 * 归一化头像地址：**空值 = 用默认头像**。
 * 库里存空串表示「没有自定义头像」，展示时回落到本站 LOGO。
 */
export function resolveAvatarUrl(raw?: string | null): string {
  const v = (raw || '').trim();
  return v || DEFAULT_AVATAR_URL;
}
