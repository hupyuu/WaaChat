/**
 * 生成客服内置预设头像（V1.8）。
 *
 * 输出到 `public/avatars/`：
 *   - default.png          = 本站 LOGO（默认头像）
 *   - avatar-01..15.png    = 15 个角色头像（分男女 / 服装 / 发型 / 发色 / 肤色）
 *   - _contact-sheet.png   = 拼图，仅供人工核对（不参与发布，可删）
 *
 * 这些是**项目内置资源**，任何部署开箱即用；用户也可以在后台自定义上传覆盖。
 *
 * 重新生成：node scripts/generate-avatars.mjs
 */
import fs from 'node:fs/promises';
import path from 'node:path';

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
    const mod = await import(path.join(pnpmDir, dir, 'node_modules', 'sharp', 'dist', 'index.mjs'));
    return mod.default;
  }
}
const sharp = await loadSharp();

/* ────────────────────────── 素材参数 ────────────────────────── */

const SKIN = {
  fair: '#F6D3BE',
  light: '#EDC0A0',
  warm: '#DDA57C',
  tan: '#C98C5E',
  deep: '#A9713F',
  dark: '#7E4E2C',
};
const HAIR = {
  black: '#23232B',
  darkbrown: '#3C2A1E',
  brown: '#5B3A22',
  lightbrown: '#8A5A32',
  blonde: '#D9A441',
  ash: '#9AA3AF',
  grey: '#6E7278',
  white: '#E3E3E0',
};

/* ────────────────────────── SVG 部件 ────────────────────────── */

const bg = (c1, c2) => `
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="100%" stop-color="${c2}"/>
    </linearGradient>
    <clipPath id="circ"><circle cx="128" cy="128" r="128"/></clipPath>
  </defs>
  <g clip-path="url(#circ)">
    <rect width="256" height="256" fill="url(#bg)"/>`;

/** 躯干（肩 + 领口），按服装类型画细节 */
function torso(o) {
  const { cloth, clothDark, style } = o;
  const shoulders = 'M26 256 C26 198 74 176 128 176 C182 176 230 198 230 256 Z';
  let extra = '';

  if (style === 'suit') {
    extra = `
      <path d="M104 176 L128 196 L152 176 L158 256 L98 256 Z" fill="#F7F8FA"/>
      <path d="M124 192 L132 192 L136 214 L128 224 L120 214 Z" fill="${o.accent}"/>
      <path d="M26 256 C26 198 74 176 104 176 L96 256 Z" fill="${clothDark}"/>
      <path d="M230 256 C230 198 182 176 152 176 L160 256 Z" fill="${clothDark}"/>
      <path d="M104 176 L128 214 L120 256 L98 256 Z" fill="${clothDark}" opacity="0.85"/>
      <path d="M152 176 L128 214 L136 256 L160 256 Z" fill="${clothDark}" opacity="0.85"/>`;
  } else if (style === 'shirt') {
    extra = `
      <path d="M108 176 L128 200 L148 176 L138 168 L118 168 Z" fill="#FFFFFF"/>
      <path d="M108 176 L128 200 L118 186 Z" fill="${clothDark}" opacity="0.5"/>
      <path d="M148 176 L128 200 L138 186 Z" fill="${clothDark}" opacity="0.5"/>
      <path d="M128 200 L128 256" stroke="${clothDark}" stroke-width="2.5" opacity="0.55"/>`;
  } else if (style === 'hoodie') {
    extra = `
      <path d="M92 180 C96 148 160 148 164 180 C150 168 106 168 92 180 Z" fill="${clothDark}"/>
      <path d="M104 172 L110 206" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" opacity="0.85"/>
      <path d="M152 172 L146 206" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" opacity="0.85"/>
      <path d="M86 236 L170 236" stroke="${clothDark}" stroke-width="3" opacity="0.35" stroke-linecap="round"/>`;
  } else if (style === 'polo') {
    extra = `
      <path d="M108 176 L128 198 L148 176 L140 167 L116 167 Z" fill="${clothDark}"/>
      <path d="M118 167 L128 198 L116 176 Z" fill="#FFFFFF" opacity="0.85"/>
      <path d="M138 167 L128 198 L140 176 Z" fill="#FFFFFF" opacity="0.85"/>
      <path d="M128 198 L128 222" stroke="#FFFFFF" stroke-width="3" opacity="0.7"/>
      <circle cx="128" cy="206" r="2.6" fill="#FFFFFF" opacity="0.9"/>`;
  } else if (style === 'knit') {
    extra = `
      <path d="M106 176 C112 196 144 196 150 176 C140 186 116 186 106 176 Z" fill="${clothDark}"/>
      <path d="M60 214 L196 214 M52 230 L204 230 M44 246 L212 246" stroke="${clothDark}" stroke-width="2" opacity="0.28"/>`;
  } else if (style === 'uniform') {
    extra = `
      <path d="M108 176 L128 198 L148 176 L140 168 L116 168 Z" fill="${clothDark}"/>
      <path d="M108 176 L128 198 L118 184 Z" fill="#FFFFFF" opacity="0.8"/>
      <path d="M148 176 L128 198 L138 184 Z" fill="#FFFFFF" opacity="0.8"/>
      <rect x="158" y="212" width="26" height="18" rx="4" fill="${o.accent}"/>
      <rect x="164" y="217" width="14" height="4" rx="2" fill="#FFFFFF" opacity="0.85"/>
      <rect x="164" y="223" width="10" height="3" rx="1.5" fill="#FFFFFF" opacity="0.6"/>`;
  }
  return `<path d="${shoulders}" fill="${cloth}"/>${extra}`;
}

/** 后发（在头之前画，长发/丸子头/马尾/卷发才需要） */
function hairBack(style, color) {
  if (style === 'long') {
    return `<path d="M74 96 C74 52 182 52 182 96 L190 214 C190 226 172 226 170 214 L168 120 C150 108 106 108 88 120 L86 214 C84 226 66 226 66 214 Z" fill="${color}"/>`;
  }
  if (style === 'bob') {
    return `<path d="M76 98 C76 54 180 54 180 98 L186 168 C186 178 168 178 166 168 L164 118 C148 108 108 108 92 118 L90 168 C88 178 70 178 70 168 Z" fill="${color}"/>`;
  }
  if (style === 'bun') {
    return `<circle cx="128" cy="52" r="26" fill="${color}"/><path d="M104 60 C104 46 152 46 152 60 Z" fill="${color}"/>`;
  }
  if (style === 'ponytail') {
    return `<path d="M172 88 C196 92 202 130 194 168 C190 186 172 184 174 164 C176 138 168 106 166 96 Z" fill="${color}"/><rect x="166" y="86" width="12" height="16" rx="5" fill="${color}" opacity="0.85"/>`;
  }
  if (style === 'curly') {
    return `<circle cx="94" cy="86" r="30" fill="${color}"/><circle cx="128" cy="66" r="34" fill="${color}"/><circle cx="162" cy="86" r="30" fill="${color}"/>`;
  }
  return '';
}

/** 前发（刘海 / 头顶造型） */
function hairFront(style, color) {
  switch (style) {
    case 'bald':
      // 光头：只在头顶留一点高光
      return `<path d="M104 66 C112 58 144 58 152 66 C140 62 116 62 104 66 Z" fill="#FFFFFF" opacity="0.18"/>`;
    case 'short':
      return `<path d="M84 104 C82 66 104 46 130 46 C158 46 176 68 174 104 C166 84 150 74 128 74 C112 74 100 82 84 104 Z" fill="${color}"/>
              <path d="M84 104 C92 82 108 72 130 70 C112 80 98 92 84 104 Z" fill="${color}"/>`;
    case 'buzz':
      return `<path d="M86 100 C86 68 106 50 128 50 C152 50 172 68 172 100 C164 82 146 74 128 74 C110 74 94 82 86 100 Z" fill="${color}"/>`;
    case 'bangs':
      return `<path d="M82 106 C80 62 104 42 128 42 C154 42 176 62 174 106 C166 84 158 96 148 96 C140 96 140 76 128 76 C116 76 116 96 108 96 C98 96 90 84 82 106 Z" fill="${color}"/>`;
    case 'long':
      return `<path d="M84 104 C82 62 104 42 128 42 C154 42 176 62 174 104 C168 88 158 92 150 92 C142 92 142 78 128 78 C114 78 114 92 106 92 C96 92 90 88 84 104 Z" fill="${color}"/>`;
    case 'bob':
      return `<path d="M82 106 C80 60 104 40 128 40 C154 40 176 60 174 106 C166 86 154 92 146 92 C138 92 140 76 128 76 C116 76 118 92 110 92 C100 92 90 86 82 106 Z" fill="${color}"/>`;
    case 'bun':
      return `<path d="M84 102 C82 62 104 44 128 44 C154 44 176 62 174 102 C166 84 148 74 128 74 C110 74 92 84 84 102 Z" fill="${color}"/>`;
    case 'ponytail':
      return `<path d="M84 104 C82 62 104 44 128 44 C154 44 176 62 174 104 C166 86 150 76 128 76 C106 76 94 86 84 104 Z" fill="${color}"/>`;
    case 'curly':
      return `<circle cx="100" cy="72" r="22" fill="${color}"/><circle cx="126" cy="58" r="24" fill="${color}"/><circle cx="152" cy="72" r="22" fill="${color}"/><circle cx="90" cy="96" r="16" fill="${color}"/><circle cx="166" cy="96" r="16" fill="${color}"/>`;
    default:
      return '';
  }
}

/** 五官 */
function face(skin, o) {
  const browW = o.feminine ? 15 : 18;
  const eyeR = o.feminine ? 4.6 : 4.0;
  const lash = o.feminine ? ' stroke="#3A3A44" stroke-width="2.2" stroke-linecap="round"' : '';
  return `
    <ellipse cx="86" cy="112" rx="8" ry="11" fill="${skin}"/>
    <ellipse cx="170" cy="112" rx="8" ry="11" fill="${skin}"/>
    <ellipse cx="128" cy="108" rx="43" ry="50" fill="${skin}"/>
    <path d="M${128 - browW - 4} 96 C${128 - browW + 2} ${o.feminine ? 91 : 88} ${128 - 7} ${o.feminine ? 91 : 88} ${128 - 5} 95"
          stroke="${o.hairColor}" stroke-width="${o.feminine ? 2.4 : 4.2}" stroke-linecap="round" fill="none"/>
    <path d="M${128 + 5} 95 C${128 + 7} ${o.feminine ? 91 : 88} ${128 + browW - 2} ${o.feminine ? 91 : 88} ${128 + browW + 4} 96"
          stroke="${o.hairColor}" stroke-width="${o.feminine ? 2.4 : 4.2}" stroke-linecap="round" fill="none"/>
    <ellipse cx="110" cy="110" rx="${eyeR}" ry="${eyeR + 1.6}" fill="#2C2C34"/>
    <ellipse cx="146" cy="110" rx="${eyeR}" ry="${eyeR + 1.6}" fill="#2C2C34"/>
    <circle cx="111.6" cy="108.6" r="1.5" fill="#FFFFFF" opacity="0.9"/>
    <circle cx="147.6" cy="108.6" r="1.5" fill="#FFFFFF" opacity="0.9"/>
    <path d="M128 118 L125 128 L131 128" stroke="${o.skinShade}" stroke-width="2" fill="none" stroke-linecap="round" stroke-linejoin="round" opacity="0.75"/>
    <path d="M${o.feminine ? 119 : 121} 140 C124 ${o.feminine ? 146 : 144} 132 ${o.feminine ? 146 : 144} ${o.feminine ? 137 : 135} 140"
          stroke="#B4635A" stroke-width="3" fill="none" stroke-linecap="round"/>
    ${lash}
    ${o.feminine
      ? `<circle cx="86" cy="122" r="3.2" fill="${o.accent || '#D9A25C'}"/><circle cx="170" cy="122" r="3.2" fill="${o.accent || '#D9A25C'}"/>`
      : ''}
    ${o.glasses
      ? `<g fill="none" stroke="#3E4650" stroke-width="2.6" opacity="0.85">
           <rect x="96" y="100" width="28" height="20" rx="9"/>
           <rect x="132" y="100" width="28" height="20" rx="9"/>
           <path d="M124 108 L132 108"/>
         </g>`
      : ''}`;
}

/** 胡须（让男性角色一眼可辨）：下巴一圈 + 胡子 */
function beard(skin, hair) {
  return `
    <path d="M99 136 C101 157 111 167 128 167 C145 167 155 157 157 136 C151 149 141 153 128 153 C115 153 105 149 99 136 Z" fill="${hair}" opacity="0.9"/>
    <path d="M115 133 C122 128 134 128 141 133 C134 137 122 137 115 133 Z" fill="${hair}" opacity="0.9"/>`;
}

/* ────────────────────────── 预设表 ────────────────────────── */

const P = [
  { beard: true, f: 'avatar-01', zh: '男 · 西装 · 短发', en: 'Man · Suit · Short hair', bg: ['#DCE7F5', '#C3D4EC'], skin: SKIN.fair, hair: HAIR.black, hs: 'short', out: { style: 'suit', cloth: '#2F3B52', clothDark: '#243049', accent: '#C0392B' } },
  { f: 'avatar-02', zh: '男 · 衬衫 · 眼镜', en: 'Man · Shirt · Glasses', bg: ['#F3EDE2', '#E0D5C3'], skin: SKIN.light, hair: HAIR.darkbrown, hs: 'short', glasses: true, out: { style: 'shirt', cloth: '#DCE6F2', clothDark: '#C2D0E0', accent: '#8A94A6' } },
  { beard: true, f: 'avatar-03', zh: '男 · 卫衣 · 寸头', en: 'Man · Hoodie · Buzz cut', bg: ['#E7E9EC', '#CFD4DB'], skin: SKIN.warm, hair: HAIR.black, hs: 'buzz', out: { style: 'hoodie', cloth: '#4A6B7C', clothDark: '#3B5766', accent: '#7FB2C4' } },
  { f: 'avatar-04', zh: '男 · POLO · 卷发', en: 'Man · Polo · Curly hair', bg: ['#F0E9DC', '#DED2BB'], skin: SKIN.tan, hair: HAIR.brown, hs: 'curly', out: { style: 'polo', cloth: '#7A8B4F', clothDark: '#63733D', accent: '#E8C468' } },
  { beard: true, f: 'avatar-05', zh: '男 · 工装 · 光头', en: 'Man · Uniform · Bald', bg: ['#E8E6F1', '#D1CDE0'], skin: SKIN.deep, hair: HAIR.black, hs: 'bald', out: { style: 'uniform', cloth: '#3E7C8C', clothDark: '#2F636F', accent: '#F2B544' } },
  { f: 'avatar-06', zh: '男 · 针织衫 · 眼镜', en: 'Man · Sweater · Glasses', bg: ['#ECE7F3', '#D5CCE6'], skin: SKIN.light, hair: HAIR.black, hs: 'short', glasses: true, out: { style: 'knit', cloth: '#6B5B8C', clothDark: '#57487A', accent: '#C6B2E8' } },
  { beard: true, f: 'avatar-07', zh: '男 · 西装 · 中长', en: 'Man · Suit · Medium hair', bg: ['#E4EFE7', '#C9DED0'], skin: SKIN.warm, hair: HAIR.black, hs: 'short', out: { style: 'suit', cloth: '#33474F', clothDark: '#26363D', accent: '#8C3B3B' } },
  { beard: true, f: 'avatar-08', zh: '男 · 衬衫 · 马尾', en: 'Man · Shirt · Ponytail', bg: ['#F0E9E4', '#DCD0C7'], skin: SKIN.fair, hair: HAIR.lightbrown, hs: 'ponytail', out: { style: 'shirt', cloth: '#B5614C', clothDark: '#9C4E3C', accent: '#E8B39E' } },
  { f: 'avatar-09', zh: '女 · 西装 · 长发', en: 'Woman · Suit · Long hair', bg: ['#F3E4EC', '#E0CAD8'], skin: SKIN.fair, hair: HAIR.darkbrown, hs: 'long', out: { style: 'suit', cloth: '#5A3D63', clothDark: '#472F50', accent: '#D9A25C' } },
  { f: 'avatar-10', zh: '女 · 衬衫 · 丸子头', en: 'Woman · Shirt · Bun', bg: ['#F2E9F3', '#DFD0E2'], skin: SKIN.light, hair: HAIR.black, hs: 'bun', out: { style: 'shirt', cloth: '#EAF0F6', clothDark: '#D3DCE6', accent: '#7E97B4' } },
  { f: 'avatar-11', zh: '女 · 卫衣 · 马尾', en: 'Woman · Hoodie · Ponytail', bg: ['#F1E8E2', '#DCCEC4'], skin: SKIN.warm, hair: HAIR.brown, hs: 'ponytail', out: { style: 'hoodie', cloth: '#C4718E', clothDark: '#A85E79', accent: '#F0B6C8' } },
  { f: 'avatar-12', zh: '女 · 针织衫 · 卷发', en: 'Woman · Sweater · Curly hair', bg: ['#F5E9DE', '#E0CBB9'], skin: SKIN.light, hair: HAIR.blonde, hs: 'curly', glasses: true, out: { style: 'knit', cloth: '#D98E5A', clothDark: '#BC7548', accent: '#F3C79B' } },
  { f: 'avatar-13', zh: '女 · POLO · 波波头', en: 'Woman · Polo · Bob', bg: ['#E8F1EA', '#CFE2D4'], skin: SKIN.fair, hair: HAIR.lightbrown, hs: 'bob', out: { style: 'polo', cloth: '#4F8A6B', clothDark: '#3E7156', accent: '#BFE0CB' } },
  { f: 'avatar-14', zh: '女 · 衬衫 · 长直发', en: 'Woman · Shirt · Straight long hair', bg: ['#F6E8EC', '#E2CBD2'], skin: SKIN.deep, hair: HAIR.black, hs: 'long', out: { style: 'shirt', cloth: '#FFFFFF', clothDark: '#E2E6EC', accent: '#B4647C' } },
  { f: 'avatar-15', zh: '女 · 工装 · 盘发', en: 'Woman · Uniform · Updo', bg: ['#E4ECF4', '#C8D8E8'], skin: SKIN.tan, hair: HAIR.darkbrown, hs: 'bun', out: { style: 'uniform', cloth: '#2F6F8F', clothDark: '#245A75', accent: '#F2C14E' } },
];

const shade = (hex, amt = -18) => {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
};

function buildSvg(p) {
  const feminine = p.zh.startsWith('女');
  const skinShade = shade(p.skin, -26);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
${bg(p.bg[0], p.bg[1])}
  ${torso(p.out)}
  ${hairBack(p.hs, p.hair)}
  <path d="M116 146 L140 146 L140 178 C134 186 122 186 116 178 Z" fill="${skinShade}"/>
  ${face(p.skin, { feminine, hairColor: p.hair, skinShade, glasses: p.glasses, accent: p.out.accent })}
  ${p.beard ? beard(p.skin, p.hair) : ''}
  ${hairFront(p.hs, p.hair)}
  </g>
</svg>`;
}

/* ────────────────────────── 输出 ────────────────────────── */

await fs.mkdir(OUT, { recursive: true });

// 1) 默认头像 = 本站 LOGO
const logo = await fs.readFile(path.join(ROOT, 'public', 'waachat-logo.png'));
await sharp(logo)
  .resize(256, 256, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
  .png({ compressionLevel: 9 })
  .toFile(path.join(OUT, 'default.png'));

// 2) 角色头像
for (const p of P) {
  await sharp(Buffer.from(buildSvg(p)))
    .resize(256, 256)
    .png({ compressionLevel: 9 })
    .toFile(path.join(OUT, `${p.f}.png`));
}

// 3) 拼一张 contact sheet 便于人工核对
const cols = 8;
const rows = Math.ceil((P.length + 1) / cols);
const cell = 128;
const composites = [
  { input: await sharp(path.join(OUT, 'default.png')).resize(cell, cell).png().toBuffer(), left: 0, top: 0 },
];
for (let i = 0; i < P.length; i++) {
  composites.push({
    input: await sharp(path.join(OUT, `${P[i].f}.png`)).resize(cell, cell).png().toBuffer(),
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

// 4) 清理旧的 V1.7 头像（avatar-1..7.png）
for (const old of await fs.readdir(OUT)) {
  if (/^avatar-\d\.png$/.test(old)) await fs.unlink(path.join(OUT, old));
}

const files = (await fs.readdir(OUT)).filter((f) => f.endsWith('.png'));
console.log(`✓ ${files.length} 个预设头像 → public/avatars/`);
console.log('  default.png = 本站 LOGO');
for (const p of P) console.log(`  ${p.f}.png = ${p.zh}`);
console.log('  .avatar-sheet.png = 人工核对拼图（项目根目录，不发布）');
