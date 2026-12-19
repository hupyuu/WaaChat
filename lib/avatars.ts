/**
 * 客服头像预设（V2.0 · 现代精致插画风）
 * ------------------------------------------------------------
 * - **默认头像 = 本站 LOGO**（`public/avatars/default.png`，与 `public/waachat-logo.png` 同源）；
 * - 另有 **15 个现代插画角色头像**（8 男 7 女，15 种不重复发型，无光头/寸头/大胡子）；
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
  /** 中文名（性别 · 装扮 · 特征） */
  label: string;
  /** 英文名 */
  labelEn: string;
}

/** 全部预设头像：第 1 个是默认（LOGO），后 15 个是现代插画角色头像 */
export const PRESET_AVATARS: AvatarPreset[] = [
  { url: '/avatars/default.png', label: '本站 LOGO', labelEn: 'Site logo' },
  { url: '/avatars/avatar-01.png', label: '男 · 西装 · 商务短发', labelEn: 'Man · Suit · Classic' },
  { url: '/avatars/avatar-02.png', label: '男 · 衬衫毛衣 · 眼镜短发', labelEn: 'Man · Sweater · Glasses' },
  { url: '/avatars/avatar-03.png', label: '男 · 卫衣 · 阳光短卷发', labelEn: 'Man · Hoodie · Short curly' },
  { url: '/avatars/avatar-04.png', label: '男 · 西装毛衣 · 圆框眼镜', labelEn: 'Man · Blazer · Round glasses' },
  { url: '/avatars/avatar-05.png', label: '男 · 翻领毛衣 · 侧分短发', labelEn: 'Man · Collar sweater · Side part' },
  { url: '/avatars/avatar-06.png', label: '男 · V领衫 · 眼镜碎短发', labelEn: 'Man · V-neck · Glasses & shaggy' },
  { url: '/avatars/avatar-07.png', label: '男 · 西装 · 稳重短发', labelEn: 'Man · Suit · Neat short' },
  { url: '/avatars/avatar-08.png', label: '男 · 圆领衫 · 蓬松卷发', labelEn: 'Man · Crew neck · Curly & glasses' },
  { url: '/avatars/avatar-09.png', label: '女 · 西装 · 优雅长直发', labelEn: 'Woman · Suit · Straight long' },
  { url: '/avatars/avatar-10.png', label: '女 · 翻领毛衣 · 气质丸子头', labelEn: 'Woman · Sweater · Bun' },
  { url: '/avatars/avatar-11.png', label: '女 · 卫衣 · 温柔波浪发', labelEn: 'Woman · Hoodie · Wavy hair' },
  { url: '/avatars/avatar-12.png', label: '女 · 针织衫 · 圆框眼镜长发', labelEn: 'Woman · Sweater · Round glasses' },
  { url: '/avatars/avatar-13.png', label: '女 · V领衫 · 干练波波头', labelEn: 'Woman · V-neck · Bob' },
  { url: '/avatars/avatar-14.png', label: '女 · 翻领毛衣 · 眼镜长发', labelEn: 'Woman · Sweater · Glasses & long' },
  { url: '/avatars/avatar-15.png', label: '女 · 圆领衫 · 齐刘海短发', labelEn: 'Woman · Scoop neck · Bangs bob' },
];

/**
 * 归一化头像地址：**空值 = 用默认头像**。
 * 库里存空串表示「没有自定义头像」，展示时回落到本站 LOGO。
 */
export function resolveAvatarUrl(raw?: string | null): string {
  const v = (raw || '').trim();
  return v || DEFAULT_AVATAR_URL;
}

/** 头像显示尺寸的可配置范围（px）：留空 / 0 = 使用该位置原来的默认尺寸 */
export const MIN_AVATAR_DISPLAY_SIZE = 20;
export const MAX_AVATAR_DISPLAY_SIZE = 56;

/**
 * 归一化头像显示尺寸。
 * - 非数字 / 空串 / 0 / 负数 → undefined（表示跟随默认）；
 * - 其余取整并夹到 20–56px。
 */
export function normalizeAvatarSize(raw: unknown): number | undefined {
  let n: number;
  if (typeof raw === 'number') n = raw;
  else if (typeof raw === 'string' && raw.trim() !== '') n = Number(raw);
  else return undefined;
  if (!Number.isFinite(n)) return undefined;
  const rounded = Math.round(n);
  if (rounded <= 0) return undefined;
  return Math.min(MAX_AVATAR_DISPLAY_SIZE, Math.max(MIN_AVATAR_DISPLAY_SIZE, rounded));
}

/** 解析头像显示尺寸：未配置时返回该位置原来的默认尺寸。 */
export function resolveAvatarSize(raw: unknown, fallback: number): number {
  return normalizeAvatarSize(raw) ?? fallback;
}

/**
 * 知识库问答机器人头像（V1.12）
 * ------------------------------------------------------------
 * - 默认使用 `public/waabot-128.webp`；
 * - 另有 5 个内置机器人头像，生成脚本 `scripts/generate-bot-avatars.mjs`；
 * - 站点可在后台选择预设或上传自定义图片，配置落在 `widget_config_json.botAvatarUrl`。
 */
export const DEFAULT_BOT_AVATAR_URL = '/waabot-128.webp';

/** 机器人头像预设：第 1 个是默认，后 5 个是内置的机器人头像 */
export const BOT_AVATAR_PRESETS: AvatarPreset[] = [
  { url: '/waabot-128.webp', label: '默认 WaaBot', labelEn: 'Default WaaBot' },
  { url: '/avatars/bot-01.webp', label: '机器人 · 青柠', labelEn: 'Bot · Lime' },
  { url: '/avatars/bot-02.webp', label: '机器人 · 海蓝', labelEn: 'Bot · Ocean' },
  { url: '/avatars/bot-03.webp', label: '机器人 · 蜜桃', labelEn: 'Bot · Peach' },
  { url: '/avatars/bot-04.webp', label: '机器人 · 星云', labelEn: 'Bot · Nebula' },
  { url: '/avatars/bot-05.webp', label: '机器人 · 薄荷', labelEn: 'Bot · Mint' },
];

/** 归一化机器人头像地址：**空值 = 用默认 WaaBot 头像**。 */
export function resolveBotAvatarUrl(raw?: string | null): string {
  const v = (raw || '').trim();
  return v || DEFAULT_BOT_AVATAR_URL;
}
