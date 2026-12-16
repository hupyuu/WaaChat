/**
 * 生成客服内置预设头像（V2.0 · 现代精致插画风 / DiceBear Avataaars）。
 *
 * 输出到 `public/avatars/`：
 *   - default.png          = 本站 LOGO（默认头像）
 *   - avatar-01..15.png    = 15 个现代扁平插画角色头像（8 男 7 女，15 种不重复发型，无光头/寸头/大胡子）
 *   - .avatar-sheet.png    = 拼图，仅供人工核对（项目根目录，不发布）
 *
 * 风格素材基于开源矢量插画库 @dicebear/avataaars（Pablo Stanley 设计，Free for personal & commercial use），
 * 仅在生成脚本期使用，产物为静态 PNG，不增加任何运行时依赖。
 *
 * 重新生成：
 *   node scripts/generate-avatars.mjs
 *   （若本地未安装 @dicebear/core@9 与 @dicebear/avataaars@9，可先安装到 /tmp/dicebear-gen）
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

/** 加载 @dicebear/core 与 @dicebear/avataaars */
async function loadDiceBear() {
  try {
    const core = await import('@dicebear/core');
    const avataaars = await import('@dicebear/avataaars');
    return { createAvatar: core.createAvatar, avataaars };
  } catch {
    const baseDir = process.env.DICEBEAR_DIR || '/tmp/dicebear-gen';
    const coreEntry = path.join(baseDir, 'node_modules', '@dicebear', 'core', 'lib', 'index.js');
    const styleEntry = path.join(baseDir, 'node_modules', '@dicebear', 'avataaars', 'lib', 'index.js');
    const core = await import(pathToFileURL(coreEntry).href);
    const avataaars = await import(pathToFileURL(styleEntry).href);
    return { createAvatar: core.createAvatar, avataaars };
  }
}

const sharp = await loadSharp();
const { createAvatar, avataaars } = await loadDiceBear();

/* ────────────────────────── 15 个不重复现代插画角色 ────────────────────────── */
// 01..08 为男（8 种不同男士短发，无光头/寸头/大胡子，前 3 位无胡茬）
// 09..15 为女（7 种不同女士发型）

const PRESETS = [
  {
    f: 'avatar-01',
    zh: '男 · 西装 · 商务短发',
    en: 'Man · Suit · Classic',
    opts: {
      seed: 'waachat-v2-01',
      backgroundColor: ['dbeafe', 'bfdbfe'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['ffdbb4'],
      top: ['shortFlat'],
      hairColor: ['2c1b18'],
      clothing: ['blazerAndShirt'],
      clothesColor: ['25557c'],
      eyebrows: ['defaultNatural'],
      eyes: ['default'],
      mouth: ['smile'],
      accessoriesProbability: 0,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-02',
    zh: '男 · 衬衫毛衣 · 眼镜短发',
    en: 'Man · Sweater · Glasses',
    opts: {
      seed: 'waachat-v2-02',
      backgroundColor: ['e0f2fe', 'bae6fd'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['edb98a'],
      top: ['shortWaved'],
      hairColor: ['4a312c'],
      clothing: ['collarAndSweater'],
      clothesColor: ['3c4f5c'],
      eyebrows: ['raisedExcitedNatural'],
      eyes: ['default'],
      mouth: ['twinkle'],
      accessories: ['prescription02'],
      accessoriesColor: ['262e33'],
      accessoriesProbability: 100,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-03',
    zh: '男 · 卫衣 · 阳光短卷发',
    en: 'Man · Hoodie · Short curly',
    opts: {
      seed: 'waachat-v2-03',
      backgroundColor: ['dcfce7', 'bbf7d0'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['ffdbb4'],
      top: ['shortCurly'],
      hairColor: ['2c1b18'],
      clothing: ['hoodie'],
      clothesColor: ['3c4f5c'],
      eyebrows: ['defaultNatural'],
      eyes: ['happy'],
      mouth: ['smile'],
      accessoriesProbability: 0,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-04',
    zh: '男 · 西装毛衣 · 圆框眼镜',
    en: 'Man · Blazer · Round glasses',
    opts: {
      seed: 'waachat-v2-04',
      backgroundColor: ['fef3c7', 'fde68a'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['edb98a'],
      top: ['shortRound'],
      hairColor: ['724133'],
      clothing: ['blazerAndSweater'],
      clothesColor: ['262e33'],
      eyebrows: ['flatNatural'],
      eyes: ['default'],
      mouth: ['smile'],
      accessories: ['round'],
      accessoriesColor: ['262e33'],
      accessoriesProbability: 100,
      facialHair: ['beardLight'],
      facialHairColor: ['724133'],
      facialHairProbability: 100,
    },
  },
  {
    f: 'avatar-05',
    zh: '男 · 翻领毛衣 · 侧分短发',
    en: 'Man · Collar sweater · Side part',
    opts: {
      seed: 'waachat-v2-05',
      backgroundColor: ['e2e8f0', 'cbd5e1'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['d08b5b'],
      top: ['theCaesarAndSidePart'],
      hairColor: ['2c1b18'],
      clothing: ['collarAndSweater'],
      clothesColor: ['25557c'],
      eyebrows: ['defaultNatural'],
      eyes: ['default'],
      mouth: ['twinkle'],
      accessoriesProbability: 0,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-06',
    zh: '男 · V领衫 · 眼镜碎短发',
    en: 'Man · V-neck · Glasses & shaggy',
    opts: {
      seed: 'waachat-v2-06',
      backgroundColor: ['e0e7ff', 'c7d2fe'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['ffdbb4'],
      top: ['shaggy'],
      hairColor: ['4a312c'],
      clothing: ['shirtVNeck'],
      clothesColor: ['5199e4'],
      eyebrows: ['raisedExcitedNatural'],
      eyes: ['default'],
      mouth: ['smile'],
      accessories: ['prescription01'],
      accessoriesColor: ['3c4f5c'],
      accessoriesProbability: 100,
      facialHair: ['beardLight'],
      facialHairColor: ['4a312c'],
      facialHairProbability: 100,
    },
  },
  {
    f: 'avatar-07',
    zh: '男 · 西装 · 稳重短发',
    en: 'Man · Suit · Neat short',
    opts: {
      seed: 'waachat-v2-07',
      backgroundColor: ['ccfbf1', '99f6e4'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['edb98a'],
      top: ['theCaesar'],
      hairColor: ['4a312c'],
      clothing: ['blazerAndShirt'],
      clothesColor: ['262e33'],
      eyebrows: ['flatNatural'],
      eyes: ['happy'],
      mouth: ['smile'],
      accessoriesProbability: 0,
      facialHair: ['beardLight'],
      facialHairColor: ['4a312c'],
      facialHairProbability: 100,
    },
  },
  {
    f: 'avatar-08',
    zh: '男 · 圆领衫 · 蓬松卷发',
    en: 'Man · Crew neck · Curly & glasses',
    opts: {
      seed: 'waachat-v2-08',
      backgroundColor: ['ffedd5', 'fed7aa'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['d08b5b'],
      top: ['frizzle'],
      hairColor: ['2c1b18'],
      clothing: ['shirtCrewNeck'],
      clothesColor: ['25557c'],
      eyebrows: ['defaultNatural'],
      eyes: ['happy'],
      mouth: ['twinkle'],
      accessories: ['prescription02'],
      accessoriesColor: ['262e33'],
      accessoriesProbability: 100,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-09',
    zh: '女 · 西装 · 优雅长直发',
    en: 'Woman · Suit · Straight long',
    opts: {
      seed: 'waachat-v2-09',
      backgroundColor: ['fce7f3', 'fbcfe8'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['ffdbb4'],
      top: ['straight01'],
      hairColor: ['2c1b18'],
      clothing: ['blazerAndShirt'],
      clothesColor: ['3c4f5c'],
      eyebrows: ['defaultNatural'],
      eyes: ['default'],
      mouth: ['smile'],
      accessoriesProbability: 0,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-10',
    zh: '女 · 翻领毛衣 · 气质丸子头',
    en: 'Woman · Sweater · Bun',
    opts: {
      seed: 'waachat-v2-10',
      backgroundColor: ['e0e7ff', 'c7d2fe'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['ffdbb4'],
      top: ['bun'],
      hairColor: ['4a312c'],
      clothing: ['collarAndSweater'],
      clothesColor: ['5199e4'],
      eyebrows: ['raisedExcitedNatural'],
      eyes: ['happy'],
      mouth: ['smile'],
      accessoriesProbability: 0,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-11',
    zh: '女 · 卫衣 · 温柔波浪发',
    en: 'Woman · Hoodie · Wavy hair',
    opts: {
      seed: 'waachat-v2-11',
      backgroundColor: ['ffe4e6', 'fecdd3'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['edb98a'],
      top: ['curvy'],
      hairColor: ['724133'],
      clothing: ['hoodie'],
      clothesColor: ['ffafb9'],
      eyebrows: ['defaultNatural'],
      eyes: ['default'],
      mouth: ['twinkle'],
      accessoriesProbability: 0,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-12',
    zh: '女 · 针织衫 · 圆框眼镜长发',
    en: 'Woman · Sweater · Round glasses',
    opts: {
      seed: 'waachat-v2-12',
      backgroundColor: ['fef3c7', 'fde68a'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['ffdbb4'],
      top: ['longButNotTooLong'],
      hairColor: ['a55728'],
      clothing: ['shirtCrewNeck'],
      clothesColor: ['ffdeb5'],
      eyebrows: ['defaultNatural'],
      eyes: ['default'],
      mouth: ['smile'],
      accessories: ['round'],
      accessoriesColor: ['3c4f5c'],
      accessoriesProbability: 100,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-13',
    zh: '女 · V领衫 · 干练波波头',
    en: 'Woman · V-neck · Bob',
    opts: {
      seed: 'waachat-v2-13',
      backgroundColor: ['d1fae5', 'a7f3d0'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['ffdbb4'],
      top: ['bob'],
      hairColor: ['4a312c'],
      clothing: ['shirtVNeck'],
      clothesColor: ['3c4f5c'],
      eyebrows: ['raisedExcitedNatural'],
      eyes: ['default'],
      mouth: ['smile'],
      accessoriesProbability: 0,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-14',
    zh: '女 · 翻领毛衣 · 眼镜长发',
    en: 'Woman · Sweater · Glasses & long',
    opts: {
      seed: 'waachat-v2-14',
      backgroundColor: ['f3e8ff', 'e9d5ff'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['edb98a'],
      top: ['straight02'],
      hairColor: ['2c1b18'],
      clothing: ['collarAndSweater'],
      clothesColor: ['25557c'],
      eyebrows: ['defaultNatural'],
      eyes: ['default'],
      mouth: ['twinkle'],
      accessories: ['prescription02'],
      accessoriesColor: ['262e33'],
      accessoriesProbability: 100,
      facialHairProbability: 0,
    },
  },
  {
    f: 'avatar-15',
    zh: '女 · 圆领衫 · 齐刘海短发',
    en: 'Woman · Scoop neck · Bangs bob',
    opts: {
      seed: 'waachat-v2-15',
      backgroundColor: ['cffafe', 'a5f3fc'],
      backgroundType: ['gradientLinear'],
      backgroundRotation: [135],
      skinColor: ['d08b5b'],
      top: ['miaWallace'],
      hairColor: ['4a312c'],
      clothing: ['shirtScoopNeck'],
      clothesColor: ['5199e4'],
      eyebrows: ['defaultNatural'],
      eyes: ['happy'],
      mouth: ['smile'],
      accessoriesProbability: 0,
      facialHairProbability: 0,
    },
  },
];

/* ────────────────────────── 输出 ────────────────────────── */

await fs.mkdir(OUT, { recursive: true });

// 1) 默认头像 = 本站 LOGO
const logo = await fs.readFile(path.join(ROOT, 'public', 'waachat-logo.png'));
await sharp(logo)
  .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png({ compressionLevel: 9 })
  .toFile(path.join(OUT, 'default.png'));

// 2) 15 个现代插画角色头像（512px 渲染再抗锯齿缩至 256px）
for (const p of PRESETS) {
  const svg = createAvatar(avataaars, {
    size: 512,
    scale: 96,
    translateY: 4,
    ...p.opts,
  }).toString();

  await sharp(Buffer.from(svg))
    .resize(256, 256, { kernel: sharp.kernel.lanczos3 })
    .png({ compressionLevel: 9 })
    .toFile(path.join(OUT, `${p.f}.png`));
}

// 3) 拼一张 contact sheet 便于人工核对
const cols = 8;
const rows = Math.ceil((PRESETS.length + 1) / cols);
const cell = 128;
const composites = [
  { input: await sharp(path.join(OUT, 'default.png')).resize(cell, cell).png().toBuffer(), left: 0, top: 0 },
];
for (let i = 0; i < PRESETS.length; i++) {
  composites.push({
    input: await sharp(path.join(OUT, `${PRESETS[i].f}.png`)).resize(cell, cell).png().toBuffer(),
    left: ((i + 1) % cols) * cell,
    top: Math.floor((i + 1) / cols) * cell,
  });
}
const sheet = await sharp({
  create: { width: cols * cell, height: rows * cell, channels: 4, background: '#FFFFFF' },
})
  .composite(composites)
  .png()
  .toBuffer();
await fs.writeFile(path.join(ROOT, '.avatar-sheet.png'), sheet);

const files = (await fs.readdir(OUT)).filter((f) => f.endsWith('.png'));
console.log(`✓ ${files.length} 个预设头像 → public/avatars/`);
console.log('  default.png = 本站 LOGO');
for (const p of PRESETS) console.log(`  ${p.f}.png = ${p.zh}`);
console.log('  .avatar-sheet.png = 人工核对拼图（项目根目录，不发布）');
