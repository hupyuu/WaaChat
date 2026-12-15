/**
 * 生成客服内置预设头像（V1.7）。
 *
 * 输出到 `public/avatars/`：
 *   - default.png   = 本站 LOGO（作为「默认头像」）
 *   - avatar-1..7.png = 7 个通用风格头像（渐变底 + 白色人像剪影，圆形裁切友好）
 *
 * 这些是**项目内置资源**，任何部署开箱即用；用户也可以在后台自定义上传覆盖。
 *
 * 重新生成：node scripts/generate-avatars.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'avatars');

/**
 * sharp 是 Next 的**传递依赖**，不在顶层 node_modules 里 →
 * 先按包名 import，失败就去 pnpm store 里找（`pnpm add -D sharp` 也能直接装上）。
 */
async function loadSharp() {
  try {
    return (await import('sharp')).default;
  } catch {
    const pnpmDir = path.join(ROOT, 'node_modules', '.pnpm');
    const dirs = await fs.readdir(pnpmDir);
    const dir = dirs.find((d) => d.startsWith('sharp@'));
    if (!dir) throw new Error('找不到 sharp，请先执行：pnpm add -D sharp');
    const mod = await import(path.join(pnpmDir, dir, 'node_modules', 'sharp', 'dist', 'index.mjs'));
    return mod.default;
  }
}

const sharp = await loadSharp();

/** 7 组配色：深色 → 浅色，圆形裁切后观感统一 */
const PALETTES = [
  ['#4F46E5', '#8B5CF6'], // 靛蓝 → 紫
  ['#0284C7', '#22D3EE'], // 天蓝 → 青
  ['#059669', '#34D399'], // 翠绿 → 浅绿
  ['#D97706', '#FBBF24'], // 琥珀 → 浅黄
  ['#DC2626', '#FB923C'], // 红 → 橙
  ['#DB2777', '#F472B6'], // 品红 → 粉
  ['#475569', '#94A3B8'], // 石板灰 → 浅灰
];

function personSvg(from, to) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${from}"/>
      <stop offset="100%" stop-color="${to}"/>
    </linearGradient>
  </defs>
  <rect width="256" height="256" fill="url(#g)"/>
  <circle cx="128" cy="99" r="43" fill="#ffffff" fill-opacity="0.93"/>
  <path d="M40 236c0-48 39-75 88-75s88 27 88 75z" fill="#ffffff" fill-opacity="0.93"/>
</svg>`;
}

await fs.mkdir(OUT, { recursive: true });

// 1) 默认头像 = 本站 LOGO
const logo = await fs.readFile(path.join(ROOT, 'public', 'waachat-logo.png'));
await sharp(logo).resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png({ compressionLevel: 9 })
  .toFile(path.join(OUT, 'default.png'));

// 2) 7 个备用头像
for (let i = 0; i < PALETTES.length; i++) {
  const [from, to] = PALETTES[i];
  const svg = Buffer.from(personSvg(from, to));
  await sharp(svg).resize(256, 256).png({ compressionLevel: 9 })
    .toFile(path.join(OUT, `avatar-${i + 1}.png`));
}

const files = (await fs.readdir(OUT)).sort();
for (const f of files) {
  const st = await fs.stat(path.join(OUT, f));
  console.log(`  ${f.padEnd(14)} ${st.size} bytes`);
}
console.log(`✓ 共 ${files.length} 个预设头像 → public/avatars/`);
