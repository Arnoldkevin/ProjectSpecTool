'use strict';

/* RC21 第三轮：新配色对比度计算（WCAG 2.1 相对亮度）
 * 运行：node design/style-concepts/tools/contrast3.js
 * 输出：design/style-concepts/tools/contrast-report.json
 */

const fs = require('fs');
const path = require('path');

function hexToRgb(hex) {
  const h = String(hex).replace('#', '').trim();
  const v = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  return [parseInt(v.slice(0, 2), 16), parseInt(v.slice(2, 4), 16), parseInt(v.slice(4, 6), 16)];
}

function luminance(rgb) {
  const f = rgb.map(v => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2];
}

function contrast(a, b) {
  const la = luminance(hexToRgb(a));
  const lb = luminance(hexToRgb(b));
  const hi = Math.max(la, lb);
  const lo = Math.min(la, lb);
  return +((hi + 0.05) / (lo + 0.05)).toFixed(2);
}

/* 半透明前景叠加到不透明背景后再算对比度 */
function blend(fg, bg, alpha) {
  const f = hexToRgb(fg);
  const b = hexToRgb(bg);
  const out = f.map((v, i) => Math.round(v * alpha + b[i] * (1 - alpha)));
  return '#' + out.map(v => v.toString(16).padStart(2, '0')).join('');
}

const T = {
  canvas: '#F6F6F7',
  surface: '#FFFFFF',
  ink: '#141416',
  steel: '#55585E',
  muted: '#8A8D93',
  accent: '#0F766E',
  accentInk: '#0B5C56',
  accentSoft: '#E6F2F0',
  topbarDark: '#141416',
  topbarDarkText: '#ECEDEF',
  topbarActivePill: '#F2F2F3',
  darkCanvas: '#111214',
  darkSurface: '#1A1B1E',
  darkInk: '#ECEDEF',
  darkSteel: '#A6A9AE',
  darkMuted: '#8B8F95',
  darkAccentInk: '#8FF0E4',
  darkAccentSoft: '#17322E',
  darkAccentText: '#5FD8CA',
  kindAeBg: '#E8E9FB', kindAeFg: '#3B3D9B',
  kindPrBg: '#F2E8FB', kindPrFg: '#6A2FA0',
  kindC4dBg: '#E4EFFA', kindC4dFg: '#15558F',
  kindBlBg: '#FBF0E4', kindBlFg: '#96510B',
  markMainBg: '#F8EDDF', markMainFg: '#A55A08'
};

const pairs = [
  /* 浅色 */
  { theme: 'light', role: 'primary', name: '主文字 / 画布', fg: T.ink, bg: T.canvas },
  { theme: 'light', role: 'primary', name: '主文字 / 白卡片', fg: T.ink, bg: T.surface },
  { theme: 'light', role: 'secondary', name: '次级文字 / 白卡片', fg: T.steel, bg: T.surface },
  { theme: 'light', role: 'secondary', name: '次级文字 / 画布', fg: T.steel, bg: T.canvas },
  { theme: 'light', role: 'tertiary', name: '弱化文字 / 白卡片', fg: T.muted, bg: T.surface },
  { theme: 'light', role: 'tertiary', name: '弱化文字 / 画布', fg: T.muted, bg: T.canvas },
  { theme: 'light', role: 'accent', name: 'Jade 深字 / Jade 浅底（当前项目 chip）', fg: T.accentInk, bg: T.accentSoft },
  { theme: 'light', role: 'accent', name: 'Jade 填充 / 白字（开关、启动态）', fg: '#FFFFFF', bg: T.accent },
  { theme: 'light', role: 'inverse', name: 'D1 选中胶囊白字 / 墨黑', fg: '#FFFFFF', bg: T.ink },
  { theme: 'light', role: 'inverse', name: 'D2 选中胶囊深字 / 白色胶囊', fg: T.topbarDark, bg: T.topbarActivePill },
  { theme: 'light', role: 'topbar', name: 'D2 未选中菜单 / 深色顶栏', fg: blend(T.topbarDarkText, T.topbarDark, 0.76), bg: T.topbarDark },
  { theme: 'light', role: 'chip', name: '类型胶囊 AE', fg: T.kindAeFg, bg: T.kindAeBg },
  { theme: 'light', role: 'chip', name: '类型胶囊 PR', fg: T.kindPrFg, bg: T.kindPrBg },
  { theme: 'light', role: 'chip', name: '类型胶囊 C4D', fg: T.kindC4dFg, bg: T.kindC4dBg },
  { theme: 'light', role: 'chip', name: '类型胶囊 BL', fg: T.kindBlFg, bg: T.kindBlBg },
  { theme: 'light', role: 'mark', name: '主工程标记 / 浅琥珀底', fg: T.markMainFg, bg: T.markMainBg },

  /* 深色 */
  { theme: 'dark', role: 'primary', name: '主文字 / 深色画布', fg: T.darkInk, bg: T.darkCanvas },
  { theme: 'dark', role: 'primary', name: '主文字 / 深色卡片', fg: T.darkInk, bg: T.darkSurface },
  { theme: 'dark', role: 'secondary', name: '次级文字 / 深色卡片', fg: T.darkSteel, bg: T.darkSurface },
  { theme: 'dark', role: 'secondary', name: '次级文字 / 深色画布', fg: T.darkSteel, bg: T.darkCanvas },
  { theme: 'dark', role: 'tertiary', name: '弱化文字 / 深色卡片', fg: T.darkMuted, bg: T.darkSurface },
  { theme: 'dark', role: 'accent', name: 'Jade 亮字 / 深 Jade 浅底', fg: T.darkAccentInk, bg: T.darkAccentSoft },
  { theme: 'dark', role: 'accent', name: 'Jade 亮字 / 深色卡片', fg: T.darkAccentText, bg: T.darkSurface },
  { theme: 'dark', role: 'inverse', name: 'D1 深色主题选中胶囊深字 / 浅胶囊', fg: T.darkCanvas, bg: T.darkInk },
  { theme: 'dark', role: 'inverse', name: '深色分段/标签选中文字 / 选中底', fg: T.darkInk, bg: '#2E3136' }
];

const results = pairs.map(p => Object.assign({}, p, { ratio: contrast(p.fg, p.bg) }));
const out = {
  generatedAt: new Date().toISOString(),
  standard: 'WCAG 2.1 相对亮度；正文目标 >= 7:1，次级目标 >= 4.5:1',
  tokens: T,
  results
};

fs.writeFileSync(path.join(__dirname, 'contrast-report.json'), JSON.stringify(out, null, 2) + '\n', 'utf8');

console.log('theme     role        ratio   fg        bg        name');
for (const r of results) {
  console.log(
    r.theme.padEnd(9),
    r.role.padEnd(11),
    String(r.ratio).padEnd(7),
    r.fg.padEnd(9),
    r.bg.padEnd(9),
    r.name
  );
}
console.log('\nJSON ->', path.join(__dirname, 'contrast-report.json'));
