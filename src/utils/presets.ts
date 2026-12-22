import type {
  BadgeConfig,
  BadgeElement,
  BgPatternConfig,
  BgTextureId,
  CornerPos,
  GradientDir,
  ShapeDecoId,
  ShapeKind,
  StrokeStyle,
} from '../types.ts';
import {
  FONT_OPTIONS,
  SCALE,
  SHAPE_LABELS,
  buildWavePath,
  createBadgeElement,
  hslToRgb,
  normalizeHex,
  normalizeZOrder,
  parseColor,
} from './badge.ts';

export type { BgTextureId, ShapeDecoId };

/** 內建背景樣式與形狀裝飾預設主題色 */
export const DEFAULT_THEME_COLOR = '#4f46e5';

function toSvgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

function colorWithAlpha(color: string, alpha: number): string {
  const { h, s, l } = parseColor(color);
  const [r, g, b] = hslToRgb(h, s, l);
  return `rgba(${r}, ${g}, ${b}, ${Number(Math.max(0, Math.min(1, alpha)).toFixed(2))})`;
}

function toHexAndAlpha(color: string): { hex: string; alpha: number } {
  const norm = color.startsWith('#') ? normalizeHex(color) : null;
  if (norm) {
    const alpha = norm.length === 9 ? parseInt(norm.slice(7, 9), 16) / 255 : 1;
    return { hex: norm.slice(0, 7), alpha: Number(alpha.toFixed(3)) };
  }
  const { h, s, l, a } = parseColor(color);
  const [r, g, b] = hslToRgb(h, s, l);
  const hex = `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  return { hex, alpha: Number(Math.max(0, Math.min(1, a)).toFixed(3)) };
}

export interface BgTexturePreset {
  id: BgTextureId;
  label: string;
}

/** 純紋理／漸層向量背景（無法以單一基本形狀表現的底紋） */
export const BG_TEXTURE_PRESETS: BgTexturePreset[] = [
  { id: 'soft-gradient', label: '柔和漸層' },
  { id: 'corner-glow', label: '角落柔光' },
  { id: 'corner-curves', label: '角落多曲線' },
  { id: 'low-poly', label: '低多邊形' },
  { id: 'dots', label: '細點陣' },
  { id: 'stripes', label: '輕斜紋' },
  { id: 'grid', label: '細格紋' },
  { id: 'diamond', label: '菱格紋' },
  { id: 'paper', label: '暖米紙感' },
];

function hslColor(h: number, s: number, l: number, a = 1): string {
  const [r, g, b] = hslToRgb(((h % 360) + 360) % 360, Math.max(0, Math.min(100, s)), Math.max(0, Math.min(100, l)));
  return a >= 1
    ? `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`
    : `rgba(${r}, ${g}, ${b}, ${Number(Math.max(0, Math.min(1, a)).toFixed(2))})`;
}

/** 依主色計算明亮的 Low Poly 對比色 */
export function defaultLowPolyContrast(color: string): string {
  const { h, s } = parseColor(color);
  const sat = Math.min(96, Math.max(74, s < 12 ? 74 : s + 12));
  const contrastH =
    h >= 170 && h <= 235
      ? (h + 206) % 360 // 天藍／藍 → 明亮暖黃
      : h > 235 && h <= 285
        ? (h + 150) % 360 // 靛藍／紫 → 暖桃金
        : (h + 185) % 360;
  return hslColor(contrastH, sat, 66);
}

/** 建立指定內建背景樣式的預設可調參數 */
export function createDefaultBgPattern(
  id: BgTextureId,
  themeColor = DEFAULT_THEME_COLOR,
): BgPatternConfig {
  switch (id) {
    case 'soft-gradient':
      return {
        id,
        color1: colorWithAlpha(themeColor, 0.22),
        color2: '#ffffff',
        gradientDir: 'diag-br',
        gradientMid: 50,
      };
    case 'corner-glow':
      return {
        id,
        color1: colorWithAlpha(themeColor, 0.24),
        color2: colorWithAlpha(themeColor, 0.16),
        glowPos: 'tr-bl',
        glowSize: 65,
      };
    case 'corner-curves':
      return {
        id,
        color1: themeColor,
        corner: 'br',
        widthPct: 70,
        heightPct: 100,
        washOpacity: 100,
      };
    case 'low-poly':
      return {
        id,
        color1: themeColor,
        color2: defaultLowPolyContrast(themeColor),
        polyHoriz: 6,
        polyDiag: 9,
        polySkew: 3,
        polyRandom: 45,
        centerVeil: 45,
      };
    case 'dots':
      return {
        id,
        color1: colorWithAlpha(themeColor, 0.22),
        color2: '#ffffff',
        size: 1.4,
        spacing: 24,
      };
    case 'stripes':
      return {
        id,
        color1: colorWithAlpha(themeColor, 0.14),
        color2: '#ffffff',
        angle: 45,
        size: 4,
        spacing: 16,
      };
    case 'grid':
      return {
        id,
        color1: colorWithAlpha(themeColor, 0.14),
        color2: '#ffffff',
        size: 1,
        spacing: 32,
      };
    case 'diamond':
      return {
        id,
        color1: colorWithAlpha(themeColor, 0.12),
        color2: '#ffffff',
        angle: 0,
        size: 1.2,
        spacing: 40,
      };
    case 'paper':
      return {
        id,
        color1: '#fcfaf5',
        color2: colorWithAlpha(themeColor, 0.06),
      };
  }
}

const CORNER_FLIP_TRANSFORM: Record<CornerPos, string> = {
  br: '',
  bl: 'translate(360 0) scale(-1 1)',
  tr: 'translate(0 216) scale(1 -1)',
  tl: 'translate(360 216) scale(-1 -1)',
};

const GRADIENT_COORDS: Record<Exclude<GradientDir, 'radial'>, [number, number, number, number]> = {
  'diag-br': [0, 0, 1, 1],
  right: [0, 0, 1, 0],
  down: [0, 0, 0, 1],
  'diag-bl': [1, 0, 0, 1],
};

// 原始曲線寬度橫跨 x:[98..360] (262)，正規化至 [0..360] 以確保寬高限制百分比精準
const nx = (x: number) => (((x - 98) * 360) / 262).toFixed(1);

/** 角落多曲線裝飾背景（依主色衍生層次，並精準依角落縮放寬高限制百分比） */
function buildCornerCurvesSvg(pattern: BgPatternConfig): string {
  const { h, s, l } = parseColor(pattern.color1);
  const sat = s < 10 ? 20 : s;
  const dark = hslColor(h, Math.min(88, sat + 8), Math.max(26, l - 10));
  const mid = hslColor(h, sat, Math.min(68, l + 8));
  const light = hslColor(h - 14, Math.max(38, sat - 8), Math.min(84, l + 24));
  const pale = hslColor(h - 14, Math.max(30, sat - 18), 94);
  const edgeWash = hslColor(h - 10, Math.max(25, sat - 20), 92);

  const widthPct = Math.max(30, Math.min(100, pattern.widthPct ?? 70));
  const heightPct = Math.max(30, Math.min(100, pattern.heightPct ?? 100));
  const washAlpha = Number((Math.max(0, Math.min(100, pattern.washOpacity ?? 100)) / 100).toFixed(2));
  const cornerFlip = CORNER_FLIP_TRANSFORM[pattern.corner ?? 'br'];
  const curveScale = `translate(360 216) scale(${(widthPct / 100).toFixed(3)} ${(heightPct / 100).toFixed(3)}) translate(-360 -216)`;

  const ribbons = `
    <path d="M${nx(188)} 216 C${nx(252)} 146, ${nx(296)} 72, 360 0 L360 216 Z" fill="url(#r1)"/>
    <path d="M${nx(236)} 216 C${nx(288)} 156, ${nx(324)} 88, 360 12 L360 216 Z" fill="url(#r2)"/>
    <path d="M${nx(276)} 216 C${nx(318)} 164, ${nx(344)} 108, 360 36 L360 216 Z" fill="#ffffff" fill-opacity="0.22"/>
    <path d="M${nx(98)} 216 C${nx(178)} 160, ${nx(276)} 176, 360 118 L360 216 Z" fill="url(#r3)"/>
    <path d="M${nx(138)} 216 C${nx(214)} 176, ${nx(296)} 164, 360 134 L360 164 C${nx(290)} 190, ${nx(218)} 198, ${nx(182)} 216 Z" fill="url(#r4)"/>
    <path d="M${nx(258)} 216 C${nx(302)} 194, ${nx(336)} 174, 360 156 L360 216 Z" fill="#ffffff" fill-opacity="0.5"/>`;

  const body = `
    <rect width="360" height="216" fill="url(#bg)" fill-opacity="${washAlpha}"/>
    <g transform="${curveScale}">${ribbons}</g>`;

  return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 216" preserveAspectRatio="none">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="0.4">
        <stop offset="0%" stop-color="${edgeWash}"/>
        <stop offset="32%" stop-color="#ffffff"/>
        <stop offset="78%" stop-color="#ffffff"/>
        <stop offset="100%" stop-color="${pale}"/>
      </linearGradient>
      <linearGradient id="r1" x1="0.2" y1="1" x2="0.9" y2="0">
        <stop offset="0%" stop-color="${dark}"/>
        <stop offset="100%" stop-color="${mid}"/>
      </linearGradient>
      <linearGradient id="r2" x1="0" y1="0.8" x2="1" y2="0.1">
        <stop offset="0%" stop-color="${mid}" stop-opacity="0.82"/>
        <stop offset="100%" stop-color="${dark}" stop-opacity="0.72"/>
      </linearGradient>
      <linearGradient id="r3" x1="0" y1="1" x2="1" y2="0.3">
        <stop offset="0%" stop-color="${light}" stop-opacity="0.88"/>
        <stop offset="100%" stop-color="${pale}" stop-opacity="0.95"/>
      </linearGradient>
      <linearGradient id="r4" x1="0" y1="0.5" x2="1" y2="0.5">
        <stop offset="0%" stop-color="#ffffff" stop-opacity="0.78"/>
        <stop offset="100%" stop-color="${light}" stop-opacity="0.52"/>
      </linearGradient>
    </defs>
    <rect width="360" height="216" fill="#ffffff"/>
    ${cornerFlip ? `<g transform="${cornerFlip}">${body}</g>` : body}
  </svg>`);
}

/** 低多邊形（Low Poly）背景：橫線＋雙斜線三角格網（無垂直線），搭配四角 ±15° 色相漸層與中心機率隨機填色 */
function buildLowPolySvg(pattern: BgPatternConfig): string {
  const pA = parseColor(pattern.color1);
  const pB = parseColor(pattern.color2 ?? defaultLowPolyContrast(pattern.color1));
  const wrapHue = (h: number) => ((h % 360) + 360) % 360;
  const satA = pA.s;
  const lightA = Math.max(38, Math.min(72, pA.l));
  const satB = pB.s;
  const lightB = Math.max(42, Math.min(76, pB.l));

  // 四角顏色：左下 A、左上 A'(色相-15°)、右下 B、右上 B'(色相+15°)
  const cBL = hslToRgb(pA.h, satA, lightA);
  const cTL = hslToRgb(wrapHue(pA.h - 15), satA, lightA);
  const cBR = hslToRgb(pB.h, satB, lightB);
  const cTR = hslToRgb(wrapHue(pB.h + 15), satB, lightB);

  const hRows = Math.max(2, Math.min(16, Math.round(pattern.polyHoriz ?? 6)));
  const dCols = Math.max(3, Math.min(24, Math.round(pattern.polyDiag ?? 9)));
  const skew = Math.max(0, Math.min(dCols, pattern.polySkew ?? Math.min(dCols, hRows / 2)));
  const rand = Math.max(0, Math.min(100, pattern.polyRandom ?? 45)) / 100;
  const veil = Math.max(0, Math.min(100, pattern.centerVeil ?? 45)) / 100;

  const w = 360;
  const ht = 216;
  const dy = ht / hRows;
  const dx = w / dCols;
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const hash01 = (seed: number) => Math.abs(Math.sin(seed * 12.9898 + 78.233) * 43758.5453) % 1;
  const lerpRgb = (a: [number, number, number], b: [number, number, number], t: number): [number, number, number] => [
    a[0] + (b[0] - a[0]) * t,
    a[1] + (b[1] - a[1]) * t,
    a[2] + (b[2] - a[2]) * t,
  ];

  const facetColor = (cx: number, cy: number, idx: number): string => {
    const nxPos = Math.max(0, Math.min(1, cx / w));
    const nyPos = Math.max(0, Math.min(1, cy / ht));
    const u1 = hash01(idx + 1.37);
    const u2 = hash01(idx * 1.91 + 41.7);

    // 隨機度控制取樣座標在質心周圍的偏移（0%=質心標準色，100%=可取到約 ±1.2 格鄰近區塊色）
    const sampleU = Math.max(0, Math.min(1, nxPos + (u1 - 0.5) * 2.4 * (dx / w) * rand));
    const sampleV = Math.max(0, Math.min(1, nyPos + (u2 - 0.5) * 2.4 * (dy / ht) * rand));

    // 四角漸層：上下雙側各自垂直內插，水平以純白為中軸收斂（藍往中純粹淡化，不往黃或灰濁偏移）
    const edge = Math.abs(sampleU - 0.5) * 2;
    const p = 0.55 + veil * 1.65;
    const weight = Math.pow(edge, p);
    const sideCol = sampleU < 0.5 ? lerpRgb(cTL, cBL, sampleV) : lerpRgb(cTR, cBR, sampleV);

    const toWhite = (chVal: number) => clampByte(255 - (255 - chVal) * weight);
    return `#${[toWhite(sideCol[0]), toWhite(sideCol[1]), toWhite(sideCol[2])]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')}`;
  };

  // 以 Sutherland–Hodgman 半平面裁切將橫帶 [0,W]×[y0,y1] 與雙斜線家族交織為任意凸多邊形
  const clipHalfPlane = (
    poly: [number, number][],
    fn: (p: [number, number]) => number,
  ): [number, number][] => {
    const out: [number, number][] = [];
    const n = poly.length;
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const fa = fn(a);
      const fb = fn(b);
      if (fa >= 0) out.push(a);
      if ((fa >= 0) !== (fb >= 0)) {
        const t = fa / (fa - fb);
        out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      }
    }
    return out;
  };

  const polyArea = (poly: [number, number][]) => {
    let sum = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      sum += a[0] * b[1] - b[0] * a[1];
    }
    return Math.abs(sum) / 2;
  };

  const pushPoly = (poly: [number, number][], idx: number) => {
    if (poly.length < 3 || polyArea(poly) < 0.5) return;
    let sx = 0;
    let sy = 0;
    for (const [px, py] of poly) {
      sx += px;
      sy += py;
    }
    const fill = facetColor(sx / poly.length, sy / poly.length, idx);
    const ptStr = poly.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
    pts.push(`<polygon points="${ptStr}" fill="${fill}" stroke="${fill}" stroke-width="0.6"/>`);
  };

  const pts: string[] = [];
  const slope = (skew * dx) / ht;
  let idx = 0;
  for (let r = 0; r < hRows; r++) {
    const y0 = r * dy;
    const y1 = (r + 1) * dy;
    if (slope === 0) {
      // 斜線傾斜為 0：兩組斜線退化為垂直線，切出純矩形格網
      for (let c = 0; c < dCols; c++) {
        const x0 = c * dx;
        const x1 = (c + 1) * dx;
        pushPoly([[x0, y0], [x1, y0], [x1, y1], [x0, y1]], idx++);
      }
      continue;
    }
    const strip: [number, number][] = [[0, y0], [w, y0], [w, y1], [0, y1]];
    const kMin = Math.floor((-slope * y1) / dx);
    const kMax = Math.ceil((w - slope * y0) / dx) - 1;
    const jMin = Math.floor((slope * y0) / dx);
    const jMax = Math.ceil((w + slope * y1) / dx) - 1;
    for (let k = kMin; k <= kMax; k++) {
      const kClip = clipHalfPlane(
        clipHalfPlane(strip, (p) => p[0] - slope * p[1] - k * dx),
        (p) => (k + 1) * dx - (p[0] - slope * p[1]),
      );
      if (kClip.length < 3) continue;
      const jLow = Math.max(jMin, k + Math.ceil((2 * slope * y0) / dx) - 1);
      const jHigh = Math.min(jMax, k + Math.floor((2 * slope * y1) / dx) + 1);
      for (let j = jLow; j <= jHigh; j++) {
        const cell = clipHalfPlane(
          clipHalfPlane(kClip, (p) => p[0] + slope * p[1] - j * dx),
          (p) => (j + 1) * dx - (p[0] + slope * p[1]),
        );
        pushPoly(cell, idx++);
      }
    }
  }
  return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${ht}" preserveAspectRatio="none">${pts.join('')}</svg>`);
}

/** 依完整參數產生向量 SVG 背景圖 data URI（重複紋理依名牌比例產生，任意角度皆無接縫、不變形） */
export function buildBackgroundSvg(
  pattern: BgPatternConfig,
  badgeWidthMm = 90,
  badgeHeightMm = 54,
): string {
  const w = Math.max(10, Math.round(badgeWidthMm * SCALE));
  const h = Math.max(10, Math.round(badgeHeightMm * SCALE));
  const c1 = toHexAndAlpha(pattern.color1);
  const c2 = toHexAndAlpha(pattern.color2 ?? '#ffffff');

  switch (pattern.id) {
    case 'soft-gradient': {
      const dir = pattern.gradientDir ?? 'diag-br';
      const midPct = Math.max(0, Math.min(100, pattern.gradientMid ?? 50));
      const hexRgb = (hex: string) => [
        parseInt(hex.slice(1, 3), 16),
        parseInt(hex.slice(3, 5), 16),
        parseInt(hex.slice(5, 7), 16),
      ];
      const rgb1 = hexRgb(c1.hex);
      const rgb2 = hexRgb(c2.hex);
      const aSum = c1.alpha + c2.alpha;
      const midAlpha = Number((aSum / 2).toFixed(3));
      const midHex =
        aSum <= 0
          ? '#000000'
          : `#${[0, 1, 2]
              .map((i) => Math.round((rgb1[i] * c1.alpha + rgb2[i] * c2.alpha) / aSum).toString(16).padStart(2, '0'))
              .join('')}`;
      const stops = `<stop offset="0%" stop-color="${c1.hex}" stop-opacity="${c1.alpha}"/><stop offset="${midPct}%" stop-color="${midHex}" stop-opacity="${midAlpha}"/><stop offset="100%" stop-color="${c2.hex}" stop-opacity="${c2.alpha}"/>`;
      const gradDef =
        dir === 'radial'
          ? `<radialGradient id="g" cx="0.5" cy="0.5" r="0.72">${stops}</radialGradient>`
          : (() => {
              const [x1, y1, x2, y2] = GRADIENT_COORDS[dir];
              return `<linearGradient id="g" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient>`;
            })();
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 216" preserveAspectRatio="none"><defs>${gradDef}</defs><rect width="360" height="216" fill="url(#g)"/></svg>`);
    }
    case 'corner-glow': {
      const rMain = Math.max(0.25, Math.min(1, (pattern.glowSize ?? 65) / 100));
      const rSub = Number((rMain * 0.85).toFixed(2));
      const pos = pattern.glowPos ?? 'tr-bl';
      const glow = (id: string, cx: number, cy: number, r: number, c: { hex: string; alpha: number }) =>
        `<radialGradient id="${id}" cx="${cx}" cy="${cy}" r="${r}"><stop offset="0%" stop-color="${c.hex}" stop-opacity="${c.alpha}"/><stop offset="100%" stop-color="${c.hex}" stop-opacity="0"/></radialGradient>`;
      const glows =
        pos === 'all'
          ? [
              glow('r1', 0.08, 0.08, Number((rMain * 0.78).toFixed(2)), c1),
              glow('r2', 0.92, 0.08, Number((rMain * 0.78).toFixed(2)), c2),
              glow('r3', 0.08, 0.92, Number((rMain * 0.78).toFixed(2)), c2),
              glow('r4', 0.92, 0.92, Number((rMain * 0.78).toFixed(2)), c1),
            ]
          : pos === 'tl-br'
            ? [glow('r1', 0.08, 0.08, rMain, c1), glow('r2', 0.92, 0.94, rSub, c2)]
            : [glow('r1', 0.92, 0.08, rMain, c1), glow('r2', 0.06, 0.94, rSub, c2)];
      const rects = glows.map((_, i) => `<rect width="360" height="216" fill="url(#r${i + 1})"/>`).join('');
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 216" preserveAspectRatio="none"><defs>${glows.join('')}</defs><rect width="360" height="216" fill="#ffffff"/>${rects}</svg>`);
    }
    case 'corner-curves':
      return buildCornerCurvesSvg(pattern);
    case 'low-poly':
      return buildLowPolySvg(pattern);
    case 'dots': {
      const spacing = Math.max(8, Math.min(120, pattern.spacing ?? 24));
      const radius = Math.max(0.4, Math.min(spacing / 3, pattern.size ?? 1.4));
      const q = spacing / 4;
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="${spacing}" height="${spacing}"><circle cx="${q}" cy="${q}" r="${radius}" fill="${c1.hex}" fill-opacity="${c1.alpha}"/><circle cx="${q * 3}" cy="${q * 3}" r="${radius}" fill="${c1.hex}" fill-opacity="${c1.alpha}"/></pattern></defs><rect width="${w}" height="${h}" fill="${c2.hex}" fill-opacity="${c2.alpha}"/><rect width="${w}" height="${h}" fill="url(#p)"/></svg>`);
    }
    case 'stripes': {
      const spacing = Math.max(6, Math.min(120, pattern.spacing ?? 16));
      const size = Math.max(0.5, Math.min(spacing, pattern.size ?? 4));
      const angle = Math.max(0, Math.min(180, pattern.angle ?? 45));
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="${spacing}" height="${spacing}" patternTransform="rotate(${angle})"><rect x="0" y="0" width="${size}" height="${spacing}" fill="${c1.hex}" fill-opacity="${c1.alpha}"/></pattern></defs><rect width="${w}" height="${h}" fill="${c2.hex}" fill-opacity="${c2.alpha}"/><rect width="${w}" height="${h}" fill="url(#p)"/></svg>`);
    }
    case 'grid': {
      const spacing = Math.max(8, Math.min(140, pattern.spacing ?? 32));
      const strokeW = Math.max(0.4, Math.min(8, pattern.size ?? 1));
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="${spacing}" height="${spacing}"><path d="M${spacing} 0H0V${spacing}" fill="none" stroke="${c1.hex}" stroke-opacity="${c1.alpha}" stroke-width="${strokeW}"/></pattern></defs><rect width="${w}" height="${h}" fill="${c2.hex}" fill-opacity="${c2.alpha}"/><rect width="${w}" height="${h}" fill="url(#p)"/></svg>`);
    }
    case 'diamond': {
      const spacing = Math.max(10, Math.min(160, pattern.spacing ?? 40));
      const strokeW = Math.max(0.4, Math.min(8, pattern.size ?? 1.2));
      const angle = Math.max(0, Math.min(180, pattern.angle ?? 0));
      const half = spacing / 2;
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="${spacing}" height="${spacing}" patternTransform="rotate(${angle})"><path d="M${half} 0L${spacing} ${half}L${half} ${spacing}L0 ${half}Z" fill="none" stroke="${c1.hex}" stroke-opacity="${c1.alpha}" stroke-width="${strokeW}"/></pattern></defs><rect width="${w}" height="${h}" fill="${c2.hex}" fill-opacity="${c2.alpha}"/><rect width="${w}" height="${h}" fill="url(#p)"/></svg>`);
    }
    case 'paper':
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 216" preserveAspectRatio="none"><rect width="360" height="216" fill="${c1.hex}" fill-opacity="${c1.alpha}"/><rect width="360" height="216" fill="${c2.hex}" fill-opacity="${c2.alpha}"/></svg>`);
  }
}

export interface ShapeDecoPreset {
  id: ShapeDecoId;
  label: string;
}

/** 可編輯幾何裝飾（套用時直接建立 shape 元素，使用者可繼續修改） */
export const SHAPE_DECO_PRESETS: ShapeDecoPreset[] = [
  { id: 'top-banner', label: '頂部橫幅' },
  { id: 'left-stripe', label: '左側色條' },
  { id: 'bottom-wave', label: '底部波浪' },
  { id: 'inner-frame', label: '細線內框' },
  { id: 'corner-arc', label: '角落圓弧' },
  { id: 'diag-ribbon', label: '斜角底飾' },
];

/** 產生幾何裝飾縮圖 SVG data URI（集中於裝飾定義旁避免與面板脫鉤） */
export function buildShapeDecoThumbUri(id: ShapeDecoId, color: string): string {
  const safeColor = color.replace(/[&<>"']/g, '');
  const bottomWavePath = buildWavePath(60, 14, 3, 0, true).replace(
    /([0-9.]+)\s+([0-9.]+)/g,
    (_, x, y) => `${x} ${(Number(y) + 22).toFixed(2)}`,
  );
  const bodies: Record<ShapeDecoId, string> = {
    'top-banner': `<rect x="0" y="0" width="60" height="10" fill="${safeColor}"/>`,
    'left-stripe': `<rect x="0" y="0" width="8" height="36" fill="${safeColor}"/>`,
    'bottom-wave': `<path d="${bottomWavePath}" fill="${safeColor}" opacity="0.85"/>`,
    'inner-frame': `<rect x="5" y="5" width="50" height="26" rx="2.5" fill="none" stroke="${safeColor}" stroke-width="1.5"/>`,
    'corner-arc': `<circle cx="52" cy="4" r="16" fill="${safeColor}" opacity="0.28"/>`,
    'diag-ribbon': `<rect x="36" y="18" width="36" height="10" fill="${safeColor}" opacity="0.28" transform="rotate(-28 54 23)"/>`,
  };
  return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 36">${bodies[id]}</svg>`);
}

function makeShape(
  kind: ShapeKind,
  opts: {
    x: number;
    y: number;
    width: number;
    height: number;
    fillColor?: string;
    strokeColor?: string;
    strokeWidth?: number;
    strokeStyle?: StrokeStyle;
    borderRadius?: number;
    waveCount?: number;
    waveFill?: boolean;
    rotation?: number;
    content?: string;
  },
): BadgeElement {
  return createBadgeElement({
    type: 'shape',
    content: opts.content ?? SHAPE_LABELS[kind],
    x: Math.round(opts.x),
    y: Math.round(opts.y),
    width: Math.max(4, Math.round(opts.width)),
    height: Math.max(4, Math.round(opts.height)),
    rotation: opts.rotation ?? 0,
    shapeKind: kind,
    fillColor: opts.fillColor ?? 'transparent',
    strokeColor: opts.strokeColor ?? 'transparent',
    strokeWidth: opts.strokeWidth ?? 0,
    strokeStyle: opts.strokeStyle ?? 'solid',
    borderRadius: opts.borderRadius ?? 0,
    waveCount: opts.waveCount ?? 2,
    waveFill: opts.waveFill ?? true,
  });
}

function makeText(
  type: 'text' | 'data',
  content: string,
  opts: {
    x: number;
    y: number;
    width: number;
    height: number;
    fontSize: number;
    fontFamily?: string;
    fontWeight?: string;
    letterSpacing?: number;
    lineHeight?: number;
    textAlign?: BadgeElement['textAlign'];
    color: string;
    backgroundColor?: string;
    textGlowColor?: string;
    overflow?: BadgeElement['overflow'];
    rotation?: number;
  },
): BadgeElement {
  return createBadgeElement({
    type,
    content,
    x: Math.round(opts.x),
    y: Math.round(opts.y),
    width: Math.round(opts.width),
    height: Math.round(opts.height),
    fontSize: opts.fontSize,
    fontFamily: opts.fontFamily ?? FONT_OPTIONS[0].value,
    fontWeight: opts.fontWeight ?? 'normal',
    ...(opts.letterSpacing !== undefined ? { letterSpacing: opts.letterSpacing } : {}),
    ...(opts.lineHeight !== undefined ? { lineHeight: opts.lineHeight } : {}),
    textAlign: opts.textAlign ?? 'left',
    color: opts.color,
    backgroundColor: opts.backgroundColor ?? 'transparent',
    textGlowColor: opts.textGlowColor ?? 'transparent',
    overflow: opts.overflow ?? 'shrink',
    rotation: opts.rotation ?? 0,
    zIndex: 10,
  });
}

/** 依目前名牌尺寸建立可編輯的裝飾形狀元素（附帶 decoId 供面板多選切換） */
export function buildShapeDecoElements(
  id: ShapeDecoId,
  badgeWidthMm: number,
  badgeHeightMm: number,
  themeColor = DEFAULT_THEME_COLOR,
): BadgeElement[] {
  const w = badgeWidthMm * SCALE;
  const h = badgeHeightMm * SCALE;
  const soft = colorWithAlpha(themeColor, 0.22);
  const tag = (els: BadgeElement[]) => els.map((el) => ({ ...el, decoId: id }));

  switch (id) {
    case 'top-banner':
      return tag([
        makeShape('rect', {
          x: -4,
          y: -4,
          width: w + 8,
          height: Math.max(24, h * 0.24),
          fillColor: themeColor,
          content: '頂部橫幅',
        }),
      ]);
    case 'left-stripe':
      return tag([
        makeShape('rect', {
          x: -4,
          y: -4,
          width: Math.max(14, w * 0.08),
          height: h + 8,
          fillColor: themeColor,
          content: '左側色條',
        }),
      ]);
    case 'bottom-wave':
      return tag([
        makeShape('wave', {
          x: -8,
          y: h * 0.72,
          width: w + 16,
          height: h * 0.32,
          fillColor: colorWithAlpha(themeColor, 0.85),
          waveCount: 3,
          waveFill: true,
          content: '底部波浪',
        }),
      ]);
    case 'inner-frame':
      return tag([
        makeShape('rect', {
          x: 12,
          y: 12,
          width: Math.max(20, w - 24),
          height: Math.max(20, h - 24),
          fillColor: 'transparent',
          strokeColor: themeColor,
          strokeWidth: 2,
          borderRadius: 6,
          content: '細線內框',
        }),
      ]);
    case 'corner-arc':
      return tag([
        makeShape('ellipse', {
          x: w * 0.74,
          y: -h * 0.34,
          width: w * 0.44,
          height: w * 0.44,
          fillColor: soft,
          content: '角落圓弧',
        }),
      ]);
    case 'diag-ribbon':
      return tag([
        makeShape('rect', {
          x: w * 0.62,
          y: h * 0.64,
          width: w * 0.6,
          height: Math.max(24, h * 0.24),
          fillColor: soft,
          rotation: -28,
          content: '斜角底飾',
        }),
      ]);
  }
}

export type StarterTemplateId =
  | 'conference'
  | 'business'
  | 'volunteer'
  | 'classic'
  | 'wave-badge'
  | 'tent-card';

export interface StarterTemplateMeta {
  id: StarterTemplateId;
  label: string;
  sizeLabel: string;
  width: number; // mm
  height: number; // mm
}

export const STARTER_TEMPLATES: StarterTemplateMeta[] = [
  { id: 'conference', label: '研討會識別證', sizeLabel: '90×54 mm', width: 90, height: 54 },
  { id: 'business', label: '企業極簡名片', sizeLabel: '90×54 mm', width: 90, height: 54 },
  { id: 'volunteer', label: '活動工作證', sizeLabel: '70×100 mm', width: 70, height: 100 },
  { id: 'classic', label: '文青典雅證件', sizeLabel: '100×70 mm', width: 100, height: 70 },
  { id: 'wave-badge', label: '活力波浪胸牌', sizeLabel: '105×74 mm', width: 105, height: 74 },
  { id: 'tent-card', label: '對折立式桌牌', sizeLabel: '100×70 mm', width: 100, height: 70 },
];

/** 依常見中英文關鍵字智慧匹配匯入欄位，避免少於 4 欄時重複綁定同一欄位 */
function matchColumns(columns: string[]) {
  const used = new Set<string>();
  const findCol = (patterns: string[], fallbackIdx: number, defaultName: string): string => {
    const matchesPattern = (col: string, p: string) => {
      const lower = col.toLowerCase();
      const target = p.toLowerCase();
      return /^[a-z]+$/.test(target)
        ? new RegExp(`(^|[^a-z])${target}([^a-z]|$)`).test(lower)
        : lower.includes(target);
    };
    const matched = columns.find(
      (col) => !used.has(col) && patterns.some((p) => matchesPattern(col, p)),
    );
    if (matched) {
      used.add(matched);
      return matched;
    }
    const fallback = columns[fallbackIdx];
    if (fallback && !used.has(fallback)) {
      used.add(fallback);
      return fallback;
    }
    const unused = columns.find((col) => !used.has(col));
    if (unused) {
      used.add(unused);
      return unused;
    }
    return defaultName;
  };
  const hasCols = columns.length > 0;
  return {
    name: hasCols ? findCol(['姓名', '名字', 'name'], 0, '姓名') : '姓名',
    org: hasCols ? findCol(['單位', '部門', '公司', '學校', '系', 'org', 'company', 'dept'], 1, '單位') : '單位',
    title: hasCols ? findCol(['職稱', '頭銜', '身分', '組別', 'title', 'role'], 2, '職稱') : '職稱',
    code: hasCols ? findCol(['編號', '座號', '桌號', 'id', 'no', 'code'], 3, '編號') : '編號',
    hasCols,
  };
}

/** 產生模板（所有色塊、線條、波浪皆為可編輯 shape 元素） */
export function buildStarterTemplate(
  id: StarterTemplateId,
  columns: string[],
  themeColor: string,
): BadgeConfig {
  const c = matchColumns(columns);
  const f = FONT_OPTIONS[0].value;
  const fSerif = FONT_OPTIONS[2].value;
  const dataOrText = (field: string, fallbackText: string) =>
    c.hasCols ? { type: 'data' as const, content: field } : { type: 'text' as const, content: fallbackText };

  const base: Omit<BadgeConfig, 'width' | 'height' | 'elements'> = {
    backgroundImage: null,
    bgOpacity: 100,
    backgroundMode: 'stretch',
    backgroundScale: 100,
    backgroundPosition: 'left top',
    backgroundX: 0,
    backgroundY: 0,
  };

  if (id === 'conference') {
    const wMm = 90;
    const hMm = 54;
    const w = wMm * SCALE;
    const h = hMm * SCALE;
    const name = dataOrText(c.name, '王小明');
    const org = dataOrText(c.org, '產品研發部');
    const title = dataOrText(c.title, '資深工程師');
    const code = dataOrText(c.code, 'A-01');
    return {
      ...base,
      width: wMm,
      height: hMm,
      elements: normalizeZOrder([
        makeShape('rect', { x: -4, y: -4, width: w + 8, height: 50, fillColor: themeColor, content: '頂部橫幅' }),
        makeShape('ellipse', { x: w - 48, y: -32, width: 92, height: 92, fillColor: 'rgba(255,255,255,0.16)', content: '裝飾圓弧' }),
        makeShape('line', { x: 24, y: 158, width: w - 48, height: 8, strokeColor: colorWithAlpha(themeColor, 0.35), strokeWidth: 1.5, content: '分隔線' }),
        makeText('text', '2026 年度交流大會', { x: 20, y: 9, width: w - 108, height: 28, fontSize: 16, fontFamily: f, fontWeight: 'bold', letterSpacing: 1.5, color: '#ffffff', overflow: 'shrink' }),
        makeText(code.type, code.content, { x: w - 82, y: 10, width: 64, height: 26, fontSize: 13, fontFamily: f, fontWeight: 'bold', textAlign: 'right', color: '#ffffff', overflow: 'shrink' }),
        makeText(name.type, name.content, { x: 24, y: 74, width: w - 48, height: 56, fontSize: 38, fontFamily: f, fontWeight: 'bold', textAlign: 'center', letterSpacing: 4, color: '#0f172a' }),
        makeText(org.type, org.content, { x: 24, y: 168, width: (w - 48) * 0.56, height: 28, fontSize: 14, fontFamily: f, textAlign: 'left', color: '#334155' }),
        makeText(title.type, title.content, { x: 24 + (w - 48) * 0.56, y: 168, width: (w - 48) * 0.44, height: 28, fontSize: 14, fontFamily: f, fontWeight: 'bold', textAlign: 'right', color: themeColor }),
      ]),
    };
  }

  if (id === 'business') {
    const wMm = 90;
    const hMm = 54;
    const w = wMm * SCALE;
    const h = hMm * SCALE;
    const name = dataOrText(c.name, '林美華');
    const org = dataOrText(c.org, '品牌設計中心');
    const title = dataOrText(c.title, '設計總監');
    const code = dataOrText(c.code, '002');
    const bgPattern = createDefaultBgPattern('dots', themeColor);
    return {
      ...base,
      width: wMm,
      height: hMm,
      bgPattern,
      backgroundImage: buildBackgroundSvg(bgPattern, wMm, hMm),
      bgOpacity: 65,
      elements: normalizeZOrder([
        makeShape('rect', { x: -4, y: -4, width: 20, height: h + 8, fillColor: themeColor, content: '左側色條' }),
        makeShape('line', { x: 38, y: 132, width: 120, height: 8, strokeColor: themeColor, strokeWidth: 2, content: '強調短線' }),
        makeText(org.type, org.content, { x: 38, y: 26, width: w - 60, height: 24, fontSize: 13, fontFamily: f, fontWeight: 'bold', letterSpacing: 1, color: themeColor }),
        makeText(name.type, name.content, { x: 38, y: 66, width: w - 60, height: 52, fontSize: 34, fontFamily: f, fontWeight: 'bold', letterSpacing: 3, color: '#0f172a' }),
        makeText(title.type, title.content, { x: 38, y: 148, width: 190, height: 26, fontSize: 14, fontFamily: f, color: '#475569' }),
        makeText(code.type, code.content, { x: w - 104, y: h - 42, width: 84, height: 22, fontSize: 12, fontFamily: f, textAlign: 'right', color: '#94a3b8' }),
      ]),
    };
  }

  if (id === 'volunteer') {
    const wMm = 70;
    const hMm = 100;
    const w = wMm * SCALE;
    const h = hMm * SCALE;
    const name = dataOrText(c.name, '陳志豪');
    const org = dataOrText(c.org, '客戶成功部');
    const title = dataOrText(c.title, '工作人員');
    return {
      ...base,
      width: wMm,
      height: hMm,
      elements: normalizeZOrder([
        makeShape('rect', { x: -4, y: -4, width: w + 8, height: 66, fillColor: themeColor, content: '頂部色帶' }),
        makeShape('wave', { x: -8, y: 56, width: w + 16, height: 44, fillColor: themeColor, waveCount: 2, waveFill: true, rotation: 180, content: '頂部波浪' }),
        makeShape('rect', { x: (w - 132) / 2, y: 132, width: 132, height: 32, fillColor: colorWithAlpha(themeColor, 0.14), strokeColor: themeColor, strokeWidth: 1.5, borderRadius: 16, content: '身分標籤框' }),
        makeShape('rect', { x: -4, y: h - 38, width: w + 8, height: 42, fillColor: themeColor, content: '底部色條' }),
        makeText('text', 'STAFF PASS', { x: 20, y: 20, width: w - 40, height: 28, fontSize: 16, fontFamily: f, fontWeight: 'bold', letterSpacing: 2.5, textAlign: 'center', color: '#ffffff' }),
        makeText(title.type, title.content, { x: (w - 124) / 2, y: 136, width: 124, height: 24, fontSize: 14, fontFamily: f, fontWeight: 'bold', textAlign: 'center', color: themeColor }),
        makeText(name.type, name.content, { x: 20, y: 206, width: w - 40, height: 60, fontSize: 40, fontFamily: f, fontWeight: 'bold', textAlign: 'center', letterSpacing: 3, color: '#0f172a' }),
        makeText(org.type, org.content, { x: 24, y: 278, width: w - 48, height: 32, fontSize: 16, fontFamily: f, textAlign: 'center', color: '#475569' }),
        makeText('text', '2026 活動識別證', { x: 20, y: h - 29, width: w - 40, height: 20, fontSize: 12, fontFamily: f, letterSpacing: 1.5, textAlign: 'center', color: '#ffffff' }),
      ]),
    };
  }

  if (id === 'classic') {
    const wMm = 100;
    const hMm = 70;
    const w = wMm * SCALE;
    const h = hMm * SCALE;
    const name = dataOrText(c.name, '張雅婷');
    const org = dataOrText(c.org, '資料科學組');
    const title = dataOrText(c.title, '主任研究員');
    const bgPattern = createDefaultBgPattern('paper', themeColor);
    return {
      ...base,
      width: wMm,
      height: hMm,
      bgPattern,
      backgroundImage: buildBackgroundSvg(bgPattern, wMm, hMm),
      elements: normalizeZOrder([
        makeShape('rect', { x: 18, y: 18, width: w - 36, height: h - 36, fillColor: 'transparent', strokeColor: themeColor, strokeWidth: 1.5, content: '外框細線' }),
        makeShape('rect', { x: 24, y: 24, width: w - 48, height: h - 48, fillColor: 'transparent', strokeColor: colorWithAlpha(themeColor, 0.35), strokeWidth: 1, content: '內框細線' }),
        makeShape('line', { x: (w - 84) / 2, y: 170, width: 84, height: 6, strokeColor: themeColor, strokeWidth: 1.5, content: '裝飾短線' }),
        makeText(org.type, org.content, { x: 40, y: 58, width: w - 80, height: 26, fontSize: 14, fontFamily: fSerif, letterSpacing: 2, textAlign: 'center', color: themeColor }),
        makeText(name.type, name.content, { x: 40, y: 100, width: w - 80, height: 58, fontSize: 40, fontFamily: fSerif, fontWeight: 'bold', letterSpacing: 5, textAlign: 'center', color: '#1e293b' }),
        makeText(title.type, title.content, { x: 40, y: 188, width: w - 80, height: 28, fontSize: 15, fontFamily: fSerif, letterSpacing: 1.5, textAlign: 'center', color: '#475569' }),
      ]),
    };
  }

  if (id === 'wave-badge') {
    const wMm = 105;
    const hMm = 74;
    const w = wMm * SCALE;
    const h = hMm * SCALE;
    const name = dataOrText(c.name, '黃建宏');
    const org = dataOrText(c.org, '財務管理處');
    const title = dataOrText(c.title, '資深專員');
    const bgPattern = createDefaultBgPattern('soft-gradient', themeColor);
    return {
      ...base,
      width: wMm,
      height: hMm,
      bgPattern,
      backgroundImage: buildBackgroundSvg(bgPattern, wMm, hMm),
      bgOpacity: 60,
      elements: normalizeZOrder([
        makeShape('wave', { x: -12, y: h - 104, width: w + 24, height: 68, fillColor: colorWithAlpha(themeColor, 0.28), waveCount: 3, waveFill: true, content: '後層波浪' }),
        makeShape('wave', { x: -12, y: h - 90, width: w + 24, height: 54, fillColor: themeColor, waveCount: 2, waveFill: true, content: '前層波浪' }),
        makeShape('rect', { x: -12, y: h - 40, width: w + 24, height: 44, fillColor: themeColor, content: '底部色帶' }),
        makeText('text', 'WELCOME', { x: 28, y: 24, width: w - 56, height: 24, fontSize: 14, fontFamily: f, fontWeight: 'bold', letterSpacing: 3, textAlign: 'center', color: themeColor }),
        makeText(name.type, name.content, { x: 28, y: 70, width: w - 56, height: 62, fontSize: 44, fontFamily: f, fontWeight: 'bold', letterSpacing: 4, textAlign: 'center', color: '#0f172a' }),
        makeText(org.type, org.content, { x: 28, y: 142, width: w - 56, height: 28, fontSize: 16, fontFamily: f, textAlign: 'center', color: '#334155' }),
        makeText(title.type, title.content, { x: 28, y: h - 32, width: w - 56, height: 24, fontSize: 15, fontFamily: f, fontWeight: 'bold', letterSpacing: 1.5, textAlign: 'center', color: '#ffffff' }),
      ]),
    };
  }

  // tent-card：對折立式桌牌（上半部旋轉 180°）
  const wMm = 100;
  const hMm = 70;
  const w = wMm * SCALE;
  const h = hMm * SCALE;
  const name = dataOrText(c.name, '李思穎');
  const org = dataOrText(c.org, '營運規劃部');
  return {
    ...base,
    width: wMm,
    height: hMm,
    elements: normalizeZOrder([
      makeShape('rect', { x: -4, y: -4, width: w + 8, height: 18, fillColor: themeColor, content: '上緣色條' }),
      makeShape('rect', { x: -4, y: h - 14, width: w + 8, height: 18, fillColor: themeColor, content: '下緣色條' }),
      makeShape('line', { x: 0, y: h / 2 - 2, width: w, height: 4, strokeColor: '#94a3b8', strokeWidth: 1, strokeStyle: 'dashed', content: '對折虛線' }),
      // 上半部（倒轉 180°，與下半部相對折線 y=140 鏡像對稱）
      makeText(org.type, org.content, { x: 28, y: h / 2 - 48, width: w - 56, height: 24, fontSize: 14, fontFamily: f, textAlign: 'center', color: themeColor, rotation: 180 }),
      makeText(name.type, name.content, { x: 28, y: h / 2 - 104, width: w - 56, height: 50, fontSize: 34, fontFamily: f, fontWeight: 'bold', letterSpacing: 3, textAlign: 'center', color: '#0f172a', rotation: 180 }),
      // 下半部（正向）
      makeText(org.type, org.content, { x: 28, y: h / 2 + 24, width: w - 56, height: 24, fontSize: 14, fontFamily: f, textAlign: 'center', color: themeColor }),
      makeText(name.type, name.content, { x: 28, y: h / 2 + 54, width: w - 56, height: 50, fontSize: 34, fontFamily: f, fontWeight: 'bold', letterSpacing: 3, textAlign: 'center', color: '#0f172a' }),
    ]),
  };
}
