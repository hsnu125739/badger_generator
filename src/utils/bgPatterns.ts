import type {
  BgPatternConfig,
  BgTextureId,
  CornerPos,
  GlowPos,
  GradientDir,
} from '../types.ts';
import { SCALE, hslToRgb, normalizeHex, parseColor } from './badge.ts';

/** 內建背景樣式與形狀裝飾預設主題色 */
export const DEFAULT_THEME_COLOR = '#4f46e5';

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

/** 各背景參數的單一來源上下限（驗證、SVG 產生與 UI 滑桿共用） */
export const BG_PATTERN_LIMITS = {
  gradientMid: [0, 100],
  widthPct: [30, 100],
  heightPct: [30, 100],
  washOpacity: [0, 100],
  glowSize: [25, 100],
  polyHoriz: [2, 16],
  polyDiag: [3, 24],
  polyHorizOffset: [0, 100],
  polyRandom: [0, 100],
  polySeed: [0, 999999],
  centerVeil: [0, 100],
  angle: [0, 180],
  size: [0.2, 40],
  spacing: [6, 160],
} as const;

const VALID_BG_TEXTURE_IDS = new Set<string>(BG_TEXTURE_PRESETS.map((p) => p.id));
const VALID_GRADIENT_DIRS = new Set<string>(['diag-br', 'right', 'down', 'diag-bl', 'radial']);
const VALID_CORNERS = new Set<string>(['br', 'bl', 'tr', 'tl']);
const VALID_GLOW_POS = new Set<string>(['tr-bl', 'tl-br', 'all']);
const ASPECT_PATTERN_IDS = new Set<BgTextureId>(['dots', 'stripes', 'grid', 'diamond']);

/** 該背景樣式是否依名牌實際長寬比計算 SVG viewBox（調整尺寸時需重算） */
export function isAspectPattern(id: BgTextureId): boolean {
  return ASPECT_PATTERN_IDS.has(id);
}

function clamp(v: number, [min, max]: readonly [number, number]): number {
  return Math.max(min, Math.min(max, v));
}

function clampNum(v: unknown, range: readonly [number, number]): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, range) : undefined;
}

/** 驗證與夾限匯入的 bgPattern 物件（不合法回傳 undefined） */
export function parseBgPattern(raw: unknown): BgPatternConfig | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const p = raw as Record<string, unknown>;
  if (typeof p.id !== 'string' || !VALID_BG_TEXTURE_IDS.has(p.id)) return undefined;
  if (typeof p.color1 !== 'string' || !p.color1) return undefined;

  const polyDiag = clampNum(p.polyDiag, BG_PATTERN_LIMITS.polyDiag);
  const gradientMid = clampNum(p.gradientMid, BG_PATTERN_LIMITS.gradientMid);
  const widthPct = clampNum(p.widthPct, BG_PATTERN_LIMITS.widthPct);
  const heightPct = clampNum(p.heightPct, BG_PATTERN_LIMITS.heightPct);
  const washOpacity = clampNum(p.washOpacity, BG_PATTERN_LIMITS.washOpacity);
  const glowSize = clampNum(p.glowSize, BG_PATTERN_LIMITS.glowSize);
  const polyHoriz = clampNum(p.polyHoriz, BG_PATTERN_LIMITS.polyHoriz);
  const polyHorizOffset = clampNum(p.polyHorizOffset, BG_PATTERN_LIMITS.polyHorizOffset);
  const polyRandom = clampNum(p.polyRandom, BG_PATTERN_LIMITS.polyRandom);
  const polySeed = clampNum(p.polySeed, BG_PATTERN_LIMITS.polySeed);
  const centerVeil = clampNum(p.centerVeil, BG_PATTERN_LIMITS.centerVeil);
  const angle = clampNum(p.angle, BG_PATTERN_LIMITS.angle);
  const size = clampNum(p.size, BG_PATTERN_LIMITS.size);
  const spacing = clampNum(p.spacing, BG_PATTERN_LIMITS.spacing);

  return {
    id: p.id as BgTextureId,
    color1: p.color1,
    ...(typeof p.color2 === 'string' && p.color2 ? { color2: p.color2 } : {}),
    ...(typeof p.gradientDir === 'string' && VALID_GRADIENT_DIRS.has(p.gradientDir)
      ? { gradientDir: p.gradientDir as GradientDir }
      : {}),
    ...(gradientMid !== undefined ? { gradientMid } : {}),
    ...(typeof p.corner === 'string' && VALID_CORNERS.has(p.corner)
      ? { corner: p.corner as CornerPos }
      : {}),
    ...(widthPct !== undefined ? { widthPct } : {}),
    ...(heightPct !== undefined ? { heightPct } : {}),
    ...(washOpacity !== undefined ? { washOpacity } : {}),
    ...(typeof p.glowPos === 'string' && VALID_GLOW_POS.has(p.glowPos)
      ? { glowPos: p.glowPos as GlowPos }
      : {}),
    ...(glowSize !== undefined ? { glowSize } : {}),
    ...(polyHoriz !== undefined ? { polyHoriz: Math.round(polyHoriz) } : {}),
    ...(polyDiag !== undefined ? { polyDiag: Math.round(polyDiag) } : {}),
    ...(polyHorizOffset !== undefined ? { polyHorizOffset } : {}),
    ...(polyRandom !== undefined ? { polyRandom } : {}),
    ...(polySeed !== undefined ? { polySeed: Math.round(polySeed) } : {}),
    ...(centerVeil !== undefined ? { centerVeil } : {}),
    ...(angle !== undefined ? { angle } : {}),
    ...(size !== undefined ? { size } : {}),
    ...(spacing !== undefined ? { spacing } : {}),
  };
}

function toSvgDataUri(svg: string, width: number, height: number): string {
  // 為所有內建 SVG data URI 補上明確數值寬高（2x 解析度），避免 Firefox 載出 0×0 空白背景及 Chrome/Edge 模糊
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const sized = svg.trim().replace(/^<svg\s+/, `<svg width="${w}" height="${h}" `);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(sized)}`;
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

function hslColor(h: number, s: number, l: number, a = 1): string {
  const [r, g, b] = hslToRgb(
    ((h % 360) + 360) % 360,
    Math.max(0, Math.min(100, s)),
    Math.max(0, Math.min(100, l)),
  );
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
        widthPct: 80,
        heightPct: 88,
        washOpacity: 100,
      };
    case 'low-poly':
      return {
        id,
        color1: themeColor,
        color2: defaultLowPolyContrast(themeColor),
        polyHoriz: 12,
        polyDiag: 12,
        polyHorizOffset: 0,
        polyRandom: 50,
        centerVeil: 50,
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

/** 角落多曲線裝飾背景（平緩組 2 層大曲度 S 弧 × 傾斜組 2 層不交錯微凹弧，半透明相鄰色相疊層） */
function buildCornerCurvesSvg(pattern: BgPatternConfig): string {
  const { h, s, l } = parseColor(pattern.color1);
  const sat = s < 10 ? 28 : Math.min(92, Math.max(55, s));
  const baseL = Math.max(42, Math.min(64, l));

  // 相鄰色相微偏移：平緩組偏冷柔淡（-42° / -16°），傾斜組偏深主色（+6° / +14°）
  const flatCool = hslColor(h - 42, Math.max(48, sat - 4), Math.min(82, baseL + 24));
  const flatMid = hslColor(h - 16, sat, Math.min(72, baseL + 12));
  const mainTone = hslColor(h, sat, baseL);
  const steepLight = hslColor(h + 6, sat, Math.min(72, baseL + 14));
  const steepDeep = hslColor(h + 14, Math.min(94, sat + 6), Math.max(36, baseL - 6));
  const edgeWash = hslColor(h - 8, Math.max(12, sat - 45), 95);

  const widthPct = clamp(pattern.widthPct ?? 80, BG_PATTERN_LIMITS.widthPct);
  const heightPct = clamp(pattern.heightPct ?? 88, BG_PATTERN_LIMITS.heightPct);
  const washAlpha = Number((clamp(pattern.washOpacity ?? 100, BG_PATTERN_LIMITS.washOpacity) / 100).toFixed(2));
  const cornerFlip = CORNER_FLIP_TRANSFORM[pattern.corner ?? 'br'];
  const curveScale = `translate(360 216) scale(${(widthPct / 100).toFixed(3)} ${(heightPct / 100).toFixed(3)}) translate(-360 -216)`;

  // 依邊界比例設計 4 條單段三次貝茲：
  // 平緩組 f1 (右 25% → 底 100%)、f2 (右 55% → 底 80%，右往左先凹再微凸) 於左中段交叉；
  // 傾斜組 s1 (右 100% → 底 55%)、s2 (右 75% → 底 40%，右往左柔緩微凸再凹回) 互不交錯
  const ribbons = `
    <path d="M0 216 C88 156, 252 206, 360 162 L360 216 Z" fill="url(#f1)"/>
    <path d="M72 216 C152 160, 278 188, 360 97 L360 216 Z" fill="url(#f2)"/>
    <path d="M162 216 C230 156, 296 86, 360 0 L360 216 Z" fill="url(#s1)"/>
    <path d="M216 216 C272 172, 308 103, 360 54 L360 216 Z" fill="url(#s2)"/>`;

  const body = `
    <rect width="360" height="216" fill="url(#bg)" fill-opacity="${washAlpha}"/>
    <g transform="${curveScale}">${ribbons}</g>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 216" preserveAspectRatio="none">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="0.6">
        <stop offset="0%" stop-color="#ffffff"/>
        <stop offset="55%" stop-color="#ffffff"/>
        <stop offset="100%" stop-color="${edgeWash}"/>
      </linearGradient>
      <linearGradient id="f1" x1="0" y1="0.8" x2="1" y2="0.3">
        <stop offset="0%" stop-color="${flatCool}" stop-opacity="0.34"/>
        <stop offset="52%" stop-color="${flatMid}" stop-opacity="0.28"/>
        <stop offset="100%" stop-color="${mainTone}" stop-opacity="0.42"/>
      </linearGradient>
      <linearGradient id="f2" x1="0" y1="0.7" x2="1" y2="0.4">
        <stop offset="0%" stop-color="${flatMid}" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="${steepDeep}" stop-opacity="0.38"/>
      </linearGradient>
      <linearGradient id="s1" x1="0.1" y1="1" x2="0.95" y2="0">
        <stop offset="0%" stop-color="${flatMid}" stop-opacity="0.26"/>
        <stop offset="55%" stop-color="${steepLight}" stop-opacity="0.34"/>
        <stop offset="100%" stop-color="${mainTone}" stop-opacity="0.42"/>
      </linearGradient>
      <linearGradient id="s2" x1="0.15" y1="1" x2="0.95" y2="0.1">
        <stop offset="0%" stop-color="${mainTone}" stop-opacity="0.24"/>
        <stop offset="100%" stop-color="${steepDeep}" stop-opacity="0.44"/>
      </linearGradient>
    </defs>
    <rect width="360" height="216" fill="#ffffff"/>
    ${cornerFlip ? `<g transform="${cornerFlip}">${body}</g>` : body}
  </svg>`;
}

/** 低多邊形（Low Poly）背景：橫線＋雙斜線半平面裁切多邊形，搭配四角 ±15° 純白中軸漸層與鄰近座標隨機取樣 */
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

  const hRows = Math.round(clamp(pattern.polyHoriz ?? 12, BG_PATTERN_LIMITS.polyHoriz));
  const dCols = Math.round(clamp(pattern.polyDiag ?? 12, BG_PATTERN_LIMITS.polyDiag));
  const offsetPct = clamp(pattern.polyHorizOffset ?? 0, BG_PATTERN_LIMITS.polyHorizOffset);
  const rand = clamp(pattern.polyRandom ?? 50, BG_PATTERN_LIMITS.polyRandom) / 100;
  const seed = Math.round(clamp(pattern.polySeed ?? 0, BG_PATTERN_LIMITS.polySeed));
  const veil = clamp(pattern.centerVeil ?? 50, BG_PATTERN_LIMITS.centerVeil) / 100;

  const w = 360;
  const ht = 216;
  const dy = ht / hRows;
  const dx = w / dCols;
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const hash01 = (v: number) => Math.abs(Math.sin((v + seed * 17.31) * 12.9898 + 78.233) * 43758.5453) % 1;
  const lerpRgb = (
    a: [number, number, number],
    b: [number, number, number],
    t: number,
  ): [number, number, number] => [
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

  interface PolyCell {
    poly: [number, number][];
    area: number;
    fill: string;
  }

  const cells: PolyCell[] = [];
  const pushPoly = (rawPoly: [number, number][], idx: number) => {
    const poly: [number, number][] = [];
    for (const pt of rawPoly) {
      const prev = poly[poly.length - 1];
      if (!prev || Math.abs(pt[0] - prev[0]) + Math.abs(pt[1] - prev[1]) > 1e-3) {
        poly.push(pt);
      }
    }
    if (
      poly.length > 1 &&
      Math.abs(poly[0][0] - poly[poly.length - 1][0]) +
        Math.abs(poly[0][1] - poly[poly.length - 1][1]) <=
        1e-3
    ) {
      poly.pop();
    }
    const area = polyArea(poly);
    // 僅過濾退化近零面積多邊形，搭配連續漸層底色，避免高密度＋小偏移出現白洞
    if (poly.length < 3 || area < 0.01) return;
    let sx = 0;
    let sy = 0;
    for (const [px, py] of poly) {
      sx += px;
      sy += py;
    }
    cells.push({
      poly,
      area,
      fill: facetColor(sx / poly.length, sy / poly.length, idx),
    });
  };

  // 斜線傾斜固定為橫線數量的一半：slope = ((hRows / 2) * dx) / ht = dx / (2 * dy)，所有斜線交點均落於 dy 整數倍
  const slope = dx / (2 * dy);
  const offset = (offsetPct / 100) * dy;
  const yStops: number[] = [0];
  for (let r = 0; r < hRows; r++) {
    const y = r * dy + offset;
    if (y > 1e-4 && y < ht - 1e-4) yStops.push(y);
  }
  yStops.push(ht);

  let idx = 0;
  for (let s = 0; s < yStops.length - 1; s++) {
    const y0 = yStops[s];
    const y1 = yStops[s + 1];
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
      const jLow = Math.max(jMin, k + Math.floor((2 * slope * y0) / dx) - 1);
      const jHigh = Math.min(jMax, k + Math.ceil((2 * slope * y1) / dx) + 1);
      for (let j = jLow; j <= jHigh; j++) {
        const cell = clipHalfPlane(
          clipHalfPlane(kClip, (p) => p[0] + slope * p[1] - j * dx),
          (p) => (j + 1) * dx - (p[0] + slope * p[1]),
        );
        pushPoly(cell, idx++);
      }
    }
  }

  // 步驟 2：掃描所有色塊，面積小於門檻（0.15 × 標準三角面積）時改採共邊相鄰色塊的顏色之一
  const areaThreshold = 0.15 * (0.5 * dx * dy);
  const ptKey = (p: [number, number]) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;
  const edgeKey = (a: [number, number], b: [number, number]) => {
    const ka = ptKey(a);
    const kb = ptKey(b);
    return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
  };
  const edgeToCells = new Map<string, number[]>();
  for (let i = 0; i < cells.length; i++) {
    const { poly } = cells[i];
    for (let e = 0; e < poly.length; e++) {
      const key = edgeKey(poly[e], poly[(e + 1) % poly.length]);
      const list = edgeToCells.get(key);
      if (list) list.push(i);
      else edgeToCells.set(key, [i]);
    }
  }

  const initialFills = cells.map((c) => c.fill);
  for (let i = 0; i < cells.length; i++) {
    if (cells[i].area >= areaThreshold) continue;
    const neighbors: number[] = [];
    const { poly } = cells[i];
    for (let e = 0; e < poly.length; e++) {
      const list = edgeToCells.get(edgeKey(poly[e], poly[(e + 1) % poly.length]));
      if (!list) continue;
      for (const other of list) {
        if (other !== i && !neighbors.includes(other)) neighbors.push(other);
      }
    }
    if (neighbors.length === 0) continue;
    const largeNeighbors = neighbors.filter((n) => cells[n].area >= areaThreshold);
    const pool = largeNeighbors.length > 0 ? largeNeighbors : neighbors;
    const pick = pool[Math.floor(hash01(i * 3.17 + 9.1) * pool.length)];
    cells[i].fill = initialFills[pick];
  }

  const rgbHex = (c: [number, number, number]) =>
    `#${c.map((v) => clampByte(v).toString(16).padStart(2, '0')).join('')}`;
  const bgLeft = rgbHex(lerpRgb(cTL, cBL, 0.5));
  const bgRight = rgbHex(lerpRgb(cTR, cBR, 0.5));
  const underlay = `<defs><linearGradient id="lp-bg" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="${bgLeft}"/><stop offset="50%" stop-color="#ffffff"/><stop offset="100%" stop-color="${bgRight}"/></linearGradient></defs><rect width="${w}" height="${ht}" fill="url(#lp-bg)"/>`;
  const pts = cells.map(({ poly, fill }) => {
    const ptStr = poly.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join(' ');
    return `<polygon points="${ptStr}" fill="${fill}" stroke="${fill}" stroke-width="0.6"/>`;
  });
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${ht}" preserveAspectRatio="none">${underlay}${pts.join('')}</svg>`;
}

/** 依完整參數產生向量 SVG 背景圖 data URI（重複紋理依名牌比例產生，任意角度皆無接縫、不變形） */
export function buildBackgroundSvg(
  pattern: BgPatternConfig,
  badgeWidthMm = 90,
  badgeHeightMm = 54,
): string {
  const w = Math.max(10, Math.round(badgeWidthMm * SCALE));
  const h = Math.max(10, Math.round(badgeHeightMm * SCALE));
  // 對應 html2canvas scale: 2 的點陣化解析度，確保 PDF 背景細紋銳利
  const svgW = w * 2;
  const svgH = h * 2;
  const c1 = toHexAndAlpha(pattern.color1);
  const c2 = toHexAndAlpha(pattern.color2 ?? '#ffffff');

  switch (pattern.id) {
    case 'soft-gradient': {
      const dir = pattern.gradientDir ?? 'diag-br';
      const midPct = clamp(pattern.gradientMid ?? 50, BG_PATTERN_LIMITS.gradientMid);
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
              .map((i) =>
                Math.round((rgb1[i] * c1.alpha + rgb2[i] * c2.alpha) / aSum)
                  .toString(16)
                  .padStart(2, '0'),
              )
              .join('')}`;
      const stops = `<stop offset="0%" stop-color="${c1.hex}" stop-opacity="${c1.alpha}"/><stop offset="${midPct}%" stop-color="${midHex}" stop-opacity="${midAlpha}"/><stop offset="100%" stop-color="${c2.hex}" stop-opacity="${c2.alpha}"/>`;
      const gradDef =
        dir === 'radial'
          ? `<radialGradient id="g" cx="0.5" cy="0.5" r="0.72">${stops}</radialGradient>`
          : (() => {
              const [x1, y1, x2, y2] = GRADIENT_COORDS[dir];
              return `<linearGradient id="g" x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}">${stops}</linearGradient>`;
            })();
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 216" preserveAspectRatio="none"><defs>${gradDef}</defs><rect width="360" height="216" fill="url(#g)"/></svg>`, svgW, svgH);
    }
    case 'corner-glow': {
      const rMain = clamp(pattern.glowSize ?? 65, BG_PATTERN_LIMITS.glowSize) / 100;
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
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 216" preserveAspectRatio="none"><defs>${glows.join('')}</defs><rect width="360" height="216" fill="#ffffff"/>${rects}</svg>`, svgW, svgH);
    }
    case 'corner-curves':
      return toSvgDataUri(buildCornerCurvesSvg(pattern), svgW, svgH);
    case 'low-poly':
      return toSvgDataUri(buildLowPolySvg(pattern), svgW, svgH);
    case 'dots': {
      const spacing = Math.max(8, Math.min(120, pattern.spacing ?? 24));
      const radius = Math.max(0.4, Math.min(spacing / 3, pattern.size ?? 1.4));
      const q = spacing / 4;
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="${spacing}" height="${spacing}"><circle cx="${q}" cy="${q}" r="${radius}" fill="${c1.hex}" fill-opacity="${c1.alpha}"/><circle cx="${q * 3}" cy="${q * 3}" r="${radius}" fill="${c1.hex}" fill-opacity="${c1.alpha}"/></pattern></defs><rect width="${w}" height="${h}" fill="${c2.hex}" fill-opacity="${c2.alpha}"/><rect width="${w}" height="${h}" fill="url(#p)"/></svg>`, svgW, svgH);
    }
    case 'stripes': {
      const spacing = Math.max(6, Math.min(120, pattern.spacing ?? 16));
      const size = Math.max(0.5, Math.min(spacing, pattern.size ?? 4));
      const angle = clamp(pattern.angle ?? 45, BG_PATTERN_LIMITS.angle);
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="${spacing}" height="${spacing}" patternTransform="rotate(${angle})"><rect x="0" y="0" width="${size}" height="${spacing}" fill="${c1.hex}" fill-opacity="${c1.alpha}"/></pattern></defs><rect width="${w}" height="${h}" fill="${c2.hex}" fill-opacity="${c2.alpha}"/><rect width="${w}" height="${h}" fill="url(#p)"/></svg>`, svgW, svgH);
    }
    case 'grid': {
      const spacing = Math.max(8, Math.min(140, pattern.spacing ?? 32));
      const strokeW = Math.max(0.4, Math.min(8, pattern.size ?? 1));
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="${spacing}" height="${spacing}"><path d="M${spacing} 0H0V${spacing}" fill="none" stroke="${c1.hex}" stroke-opacity="${c1.alpha}" stroke-width="${strokeW}"/></pattern></defs><rect width="${w}" height="${h}" fill="${c2.hex}" fill-opacity="${c2.alpha}"/><rect width="${w}" height="${h}" fill="url(#p)"/></svg>`, svgW, svgH);
    }
    case 'diamond': {
      const spacing = Math.max(10, Math.min(160, pattern.spacing ?? 40));
      const strokeW = Math.max(0.4, Math.min(8, pattern.size ?? 1.2));
      const angle = clamp(pattern.angle ?? 0, BG_PATTERN_LIMITS.angle);
      const half = spacing / 2;
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid slice"><defs><pattern id="p" patternUnits="userSpaceOnUse" width="${spacing}" height="${spacing}" patternTransform="rotate(${angle})"><path d="M${half} 0L${spacing} ${half}L${half} ${spacing}L0 ${half}Z" fill="none" stroke="${c1.hex}" stroke-opacity="${c1.alpha}" stroke-width="${strokeW}"/></pattern></defs><rect width="${w}" height="${h}" fill="${c2.hex}" fill-opacity="${c2.alpha}"/><rect width="${w}" height="${h}" fill="url(#p)"/></svg>`, svgW, svgH);
    }
    case 'paper':
      return toSvgDataUri(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 216" preserveAspectRatio="none"><rect width="360" height="216" fill="${c1.hex}" fill-opacity="${c1.alpha}"/><rect width="360" height="216" fill="${c2.hex}" fill-opacity="${c2.alpha}"/></svg>`, svgW, svgH);
  }
}
