/**
 * 生成知识库问答机器人的 5 个内置预设头像（V1.12）。
 *
 * 输出到 `public/avatars/`：
 *   - bot-01..05.webp  = 5 个不同配色 / 表情 / 天线造型的机器人头像
 *   - `.bot-avatar-sheet.png` = 拼图（项目根目录，不发布，供人工核对）
 *
 * 默认头像 `public/waabot-128.webp` 是项目自带的原始素材，本脚本不会覆盖它。
 * 全部图形由脚本里的参数化 SVG 绘制，无第三方素材 / 运行时依赖。
 *
 * 重新生成：
 *   node scripts/generate-bot-avatars.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUT = path.join(ROOT, 'public', 'avatars');

/** sharp 是 Next 的传递依赖 → 先按包名 import，失败就去 pnpm store 里找 */
async function loadSharp() {
  try {
    return (await import('sharp')).default;
  } catch {
    const pnpmDir = path.join(ROOT, 'node_modules', '.pnpm');
    const dirs = await fs.readdir(pnpmDir);
    const dir = dirs.find((d) => d.startsWith('sharp@'));
    if (!dir) throw new Error('找不到 sharp，请先执行：pnpm add -D sharp');
    const mod = await import(pathToFileURL(path.join(pnpmDir, dir, 'node_modules', 'sharp', 'dist', 'index.mjs')).href);
    return mod.default;
  }
}

const sharp = await loadSharp();

/* ────────────────────────── 5 个机器人头像 ────────────────────────── */

const BOTS = [
  {
    f: 'bot-01',
    zh: '青柠',
    en: 'Lime',
    colors: ['#bef264', '#34d399'],
    shape: 'round',
    eyes: 'dots',
    mouth: 'smile',
    antenna: 'ball',
    cheeks: true,
  },
  {
    f: 'bot-02',
    zh: '海蓝',
    en: 'Ocean',
    colors: ['#60a5fa', '#818cf8'],
    shape: 'square',
    eyes: 'visor',
    mouth: 'smile',
    antenna: 'double',
    cheeks: false,
  },
  {
    f: 'bot-03',
    zh: '蜜桃',
    en: 'Peach',
    colors: ['#fb923c', '#f472b6'],
    shape: 'round',
    eyes: 'happy',
    mouth: 'open',
    antenna: 'star',
    cheeks: true,
  },
  {
    f: 'bot-04',
    zh: '星云',
    en: 'Nebula',
    colors: ['#a78bfa', '#60a5fa'],
    shape: 'round',
    eyes: 'wink',
    mouth: 'smirk',
    antenna: 'star',
    cheeks: true,
  },
  {
    f: 'bot-05',
    zh: '薄荷',
    en: 'Mint',
    colors: ['#6ee7b7', '#a3e635'],
    shape: 'square',
    eyes: 'dots',
    mouth: 'small',
    antenna: 'diamond',
    cheeks: true,
  },
];

/** 四角能量发簇（与默认 WaaBot 的轮廓呼应，但重新绘制） */
function blobs() {
  return `
  <g filter="url(#shadow)">
    <path d="M25 58C10 52 8 30 23 21C37 12 52 20 50 38C49 49 39 60 25 58Z" fill="url(#gA)"/>
    <path d="M103 58C118 52 120 30 105 21C91 12 76 20 78 38C79 49 89 60 103 58Z" fill="url(#gB)"/>
    <path d="M27 84C15 92 18 108 34 110C48 112 54 100 50 90C47 82 36 79 27 84Z" fill="url(#gB)"/>
    <path d="M101 84C113 92 110 108 94 110C80 112 74 100 78 90C81 82 92 79 101 84Z" fill="url(#gA)"/>
  </g>`;
}

function antenna(kind) {
  if (kind === 'double') {
    return `
  <g stroke="#94a3b8" stroke-width="2.2" stroke-linecap="round">
    <path d="M50 39L46 24"/>
    <path d="M78 39L82 24"/>
  </g>
  <circle cx="46" cy="20" r="4.5" fill="url(#gA)" stroke="#fff" stroke-width="1.4"/>
  <circle cx="82" cy="20" r="4.5" fill="url(#gB)" stroke="#fff" stroke-width="1.4"/>`;
  }
  const top = kind === 'star' ? 15 : kind === 'diamond' ? 17 : 17;
  const tip =
    kind === 'star'
      ? `<path d="M64 8L67 14L74 15L69 20L70 27L64 24L58 27L59 20L54 15L61 14Z" fill="url(#gA)" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>`
      : kind === 'diamond'
        ? `<path d="M64 8L72 17L64 26L56 17Z" fill="url(#gA)" stroke="#fff" stroke-width="1.4" stroke-linejoin="round"/>`
        : `<circle cx="64" cy="14" r="5" fill="url(#gA)" stroke="#fff" stroke-width="1.4"/>`;
  return `
  <path d="M64 40L64 ${top}" stroke="#94a3b8" stroke-width="2.2" stroke-linecap="round"/>
  ${tip}`;
}

function eyes(kind) {
  if (kind === 'happy') {
    return `
  <g fill="none" stroke="#0f172a" stroke-width="4.2" stroke-linecap="round">
    <path d="M43 70Q51 61 59 70"/>
    <path d="M69 70Q77 61 85 70"/>
  </g>`;
  }
  if (kind === 'wink') {
    return `
  <ellipse cx="51" cy="69" rx="8" ry="10" fill="#0f172a"/>
  <circle cx="48.5" cy="65.5" r="2.2" fill="#fff"/>
  <path d="M69 70Q77 61 85 70" fill="none" stroke="#0f172a" stroke-width="4.2" stroke-linecap="round"/>`;
  }
  if (kind === 'visor') {
    return `
  <rect x="38" y="57" width="52" height="23" rx="11.5" fill="#0f172a"/>
  <circle cx="53" cy="68.5" r="4.4" fill="#67e8f9"/>
  <circle cx="75" cy="68.5" r="4.4" fill="#67e8f9"/>
  <circle cx="51.4" cy="66.8" r="1.4" fill="#fff" opacity=".85"/>
  <circle cx="73.4" cy="66.8" r="1.4" fill="#fff" opacity=".85"/>`;
  }
  return `
  <g fill="#0f172a">
    <ellipse cx="51" cy="69" rx="8.5" ry="10.5"/>
    <ellipse cx="77" cy="69" rx="8.5" ry="10.5"/>
  </g>
  <g fill="#fff">
    <circle cx="48.2" cy="65.2" r="2.5"/>
    <circle cx="74.2" cy="65.2" r="2.5"/>
    <circle cx="53.2" cy="73" r="1.3" opacity=".7"/>
    <circle cx="79.2" cy="73" r="1.3" opacity=".7"/>
  </g>`;
}

function mouth(kind) {
  if (kind === 'open') {
    return `
  <path d="M53 82Q64 97 75 82Z" fill="#0f172a"/>
  <path d="M57 89Q64 94 71 89" fill="none" stroke="#fb7185" stroke-width="2.2" stroke-linecap="round"/>`;
  }
  if (kind === 'small') {
    return `<ellipse cx="64" cy="86" rx="4.5" ry="5.2" fill="#0f172a"/>`;
  }
  if (kind === 'smirk') {
    return `<path d="M55 86Q64 92 73 82" fill="none" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round"/>`;
  }
  return `<path d="M55 84Q64 92 73 84" fill="none" stroke="#0f172a" stroke-width="3.2" stroke-linecap="round"/>`;
}

function cheeks(enabled) {
  if (!enabled) return '';
  return `
  <g fill="#fda4af" opacity=".58">
    <circle cx="40" cy="80" r="4.4"/>
    <circle cx="88" cy="80" r="4.4"/>
  </g>`;
}

function svg(b) {
  const [c1, c2] = b.colors;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 128 128">
  <defs>
    <linearGradient id="gA" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${c1}"/>
      <stop offset="1" stop-color="${c2}"/>
    </linearGradient>
    <linearGradient id="gB" x1="1" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="${c2}"/>
      <stop offset="1" stop-color="${c1}"/>
    </linearGradient>
    <linearGradient id="face" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#f1f5f9"/>
    </linearGradient>
    <filter id="shadow" x="-30%" y="-30%" width="160%" height="160%">
      <feDropShadow dx="0" dy="2.5" stdDeviation="2.5" flood-color="#0f172a" flood-opacity="0.14"/>
    </filter>
    <clipPath id="clip"><rect width="128" height="128"/></clipPath>
  </defs>
  <g clip-path="url(#clip)">
    <rect width="128" height="128" fill="#ffffff"/>
    ${blobs()}
    <path d="M31 64C31 27 97 27 97 64" fill="none" stroke="url(#gA)" stroke-width="5.5" stroke-linecap="round"/>
    ${antenna(b.antenna)}
    ${updFace(b.shape)}
    <g fill="url(#gB)" stroke="#ffffff" stroke-width="1.6">
      <rect x="20" y="52" width="14" height="31" rx="7"/>
      <rect x="94" y="52" width="14" height="31" rx="7"/>
    </g>
    <g fill="#ffffff" opacity=".45">
      <rect x="24" y="57" width="3" height="15" rx="1.5"/>
      <rect x="98" y="57" width="3" height="15" rx="1.5"/>
    </g>
    ${b.shape === 'square' ? '<circle cx="89" cy="95" r="2.2" fill="#cbd5e1"/><circle cx="39" cy="95" r="2.2" fill="#cbd5e1"/>' : ''}
    ${eyes(b.eyes)}
    ${cheeks(b.cheeks)}
    ${mouth(b.mouth)}
  </g>
</svg>`;
}

/** 脸部填充（提取出来是为了让方形 / 圆形共用同一套脸） */
function updFace(shape) {
  return shape === 'square'
    ? '<rect x="29" y="37" width="70" height="70" rx="27" fill="url(#face)" stroke="#d7e1ec" stroke-width="1.8" filter="url(#shadow)"/>'
    : '<circle cx="64" cy="72" r="35" fill="url(#face)" stroke="#d7e1ec" stroke-width="1.8" filter="url(#shadow)"/>';
}

/* ────────────────────────── 输出 ────────────────────────── */

await fs.mkdir(OUT, { recursive: true });

for (const b of BOTS) {
  const svgText = svg(b);
  await sharp(Buffer.from(svgText))
    .resize(128, 128, { kernel: sharp.kernel.lanczos3 })
    .webp({ quality: 92, effort: 6 })
    .toFile(path.join(OUT, `${b.f}.webp`));
}

// 拼一张 contact sheet 便于人工核对（默认 WaaBot + 5 个预设）
const cell = 128;
const gap = 16;
const sheetFiles = ['../waabot-128.webp', ...BOTS.map((b) => `${b.f}.webp`)];
const composites = [];
for (let i = 0; i < sheetFiles.length; i++) {
  const input = await sharp(path.join(OUT, sheetFiles[i]))
    .resize(cell, cell, { kernel: sharp.kernel.lanczos3 })
    .png()
    .toBuffer();
  composites.push({
    input,
    left: gap + i * (cell + gap),
    top: gap,
  });
}
const sheet = await sharp({
  create: {
    width: gap + sheetFiles.length * (cell + gap),
    height: cell + gap * 2,
    channels: 4,
    background: '#eef2f7',
  },
})
  .composite(composites)
  .png()
  .toBuffer();
await fs.writeFile(path.join(ROOT, '.bot-avatar-sheet.png'), sheet);

console.log(`✓ ${BOTS.length} 个机器人预设头像 → public/avatars/`);
for (const b of BOTS) console.log(`  ${b.f}.webp = ${b.zh}`);
console.log('  .bot-avatar-sheet.png = 人工核对拼图（项目根目录，不发布）');
