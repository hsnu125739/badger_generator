import type {
  BadgeConfig,
  BadgeElement,
  CatalogData,
  CatalogShapeDeco,
  CatalogTemplate,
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
  normalizeZOrder,
  parseColor,
} from './badge.ts';
import {
  DEFAULT_THEME_COLOR,
  buildBackgroundSvg,
  createDefaultBgPattern,
} from './bgPatterns.ts';

export type BuiltinShapeDecoId =
  | 'top-banner'
  | 'left-stripe'
  | 'bottom-wave'
  | 'inner-frame'
  | 'corner-arc'
  | 'diag-ribbon';

function toSvgDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg.trim())}`;
}

function colorWithAlpha(color: string, alpha: number): string {
  const { h, s, l } = parseColor(color);
  const [r, g, b] = hslToRgb(h, s, l);
  return `rgba(${r}, ${g}, ${b}, ${Number(Math.max(0, Math.min(1, alpha)).toFixed(2))})`;
}

export interface ShapeDecoPreset {
  id: BuiltinShapeDecoId;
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
export function buildShapeDecoThumbUri(id: BuiltinShapeDecoId, color: string): string {
  const safeColor = color.replace(/[&<>"']/g, '');
  const bottomWavePath = buildWavePath(60, 14, 3, 0, true).replace(
    /([0-9.]+)\s+([0-9.]+)/g,
    (_, x, y) => `${x} ${(Number(y) + 22).toFixed(2)}`,
  );
  const bodies: Record<BuiltinShapeDecoId, string> = {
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
  id: BuiltinShapeDecoId,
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
  { id: 'wave-badge', label: '活力波浪胸牌', sizeLabel: '100×70 mm', width: 100, height: 70 },
  { id: 'tent-card', label: '對折立式桌牌', sizeLabel: '180×130 mm', width: 180, height: 130 },
];

/** 供第一步模板縮圖預覽使用的示範資料（模板本體仍維持 data 欄位型別） */
export const STARTER_PREVIEW_DATA: Record<StarterTemplateId, Record<string, string>> = {
  conference: { 姓名: '王小明', 單位: '產品研發部', 職稱: '資深工程師', 編號: 'A-01' },
  business: { 姓名: '林美華', 單位: '品牌設計中心', 職稱: '設計總監', 編號: '002' },
  volunteer: { 姓名: '陳志豪', 單位: '客戶成功部', 職稱: '工作人員', 編號: '003' },
  classic: { 姓名: '張雅婷', 單位: '資料科學組', 職稱: '主任研究員', 編號: '004' },
  'wave-badge': { 姓名: '黃建宏', 單位: '財務管理處', 職稱: '資深專員', 編號: '005' },
  'tent-card': { 姓名: '李思穎', 單位: '營運規劃部', 職稱: '專案經理', 編號: '006' },
};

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

/** 產生模板（資料欄位恆建立為 type:'data' 以便隨時重新對應；色塊、線條、波浪皆為可編輯 shape） */
export function buildStarterTemplate(
  id: StarterTemplateId,
  columns: string[],
  themeColor: string,
): BadgeConfig {
  const c = matchColumns(columns);
  const f = FONT_OPTIONS[0].value;
  const fSerif = FONT_OPTIONS[2].value;
  const dataField = (field: string) => ({ type: 'data' as const, content: field });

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
    const name = dataField(c.name);
    const org = dataField(c.org);
    const title = dataField(c.title);
    const code = dataField(c.code);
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
    const name = dataField(c.name);
    const org = dataField(c.org);
    const title = dataField(c.title);
    const code = dataField(c.code);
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
    const name = dataField(c.name);
    const org = dataField(c.org);
    const title = dataField(c.title);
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
    const name = dataField(c.name);
    const org = dataField(c.org);
    const title = dataField(c.title);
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
    const wMm = 100;
    const hMm = 70;
    const w = wMm * SCALE;
    const h = hMm * SCALE;
    const name = dataField(c.name);
    const org = dataField(c.org);
    const title = dataField(c.title);
    const bgPattern = createDefaultBgPattern('soft-gradient', themeColor);
    return {
      ...base,
      width: wMm,
      height: hMm,
      bgPattern,
      backgroundImage: buildBackgroundSvg(bgPattern, wMm, hMm),
      bgOpacity: 60,
      elements: normalizeZOrder([
        makeShape('wave', { x: -12, y: h - 100, width: w + 24, height: 64, fillColor: colorWithAlpha(themeColor, 0.28), waveCount: 3, waveFill: true, content: '後層波浪' }),
        makeShape('wave', { x: -12, y: h - 87, width: w + 24, height: 52, fillColor: themeColor, waveCount: 2, waveFill: true, content: '前層波浪' }),
        makeShape('rect', { x: -6, y: h - 38, width: w + 12, height: 38, fillColor: themeColor, content: '底部色帶' }),
        makeText('text', 'WELCOME', { x: 28, y: 22, width: w - 56, height: 24, fontSize: 14, fontFamily: f, fontWeight: 'bold', letterSpacing: 3, textAlign: 'center', color: themeColor }),
        makeText(name.type, name.content, { x: 28, y: 64, width: w - 56, height: 60, fontSize: 42, fontFamily: f, fontWeight: 'bold', letterSpacing: 4, textAlign: 'center', color: '#0f172a' }),
        makeText(org.type, org.content, { x: 28, y: 134, width: w - 56, height: 28, fontSize: 16, fontFamily: f, textAlign: 'center', color: '#334155' }),
        makeText(title.type, title.content, { x: 28, y: h - 31, width: w - 56, height: 24, fontSize: 15, fontFamily: f, fontWeight: 'bold', letterSpacing: 1.5, textAlign: 'center', color: '#ffffff' }),
      ]),
    };
  }

  // tent-card：對折立式桌牌（上半部旋轉 180°）
  const wMm = 180;
  const hMm = 130;
  const w = wMm * SCALE;
  const h = hMm * SCALE;
  const name = dataField(c.name);
  const org = dataField(c.org);
  return {
    ...base,
    width: wMm,
    height: hMm,
    elements: normalizeZOrder([
      makeShape('rect', { x: -4, y: -4, width: w + 8, height: 28, fillColor: themeColor, content: '上緣色條' }),
      makeShape('rect', { x: -4, y: h - 24, width: w + 8, height: 28, fillColor: themeColor, content: '下緣色條' }),
      makeShape('line', { x: 0, y: h / 2 - 2, width: w, height: 4, strokeColor: '#94a3b8', strokeWidth: 1, strokeStyle: 'dashed', content: '對折虛線' }),
      // 上半部（倒轉 180°，與下半部相對折線 y=260 鏡像對稱）
      makeText(org.type, org.content, { x: 48, y: h / 2 - 82, width: w - 96, height: 42, fontSize: 28, fontFamily: f, textAlign: 'center', color: themeColor, rotation: 180 }),
      makeText(name.type, name.content, { x: 48, y: h / 2 - 192, width: w - 96, height: 96, fontSize: 76, fontFamily: f, fontWeight: 'bold', letterSpacing: 6, textAlign: 'center', color: '#0f172a', rotation: 180 }),
      // 下半部（正向）
      makeText(org.type, org.content, { x: 48, y: h / 2 + 40, width: w - 96, height: 42, fontSize: 28, fontFamily: f, textAlign: 'center', color: themeColor }),
      makeText(name.type, name.content, { x: 48, y: h / 2 + 96, width: w - 96, height: 96, fontSize: 76, fontFamily: f, fontWeight: 'bold', letterSpacing: 6, textAlign: 'center', color: '#0f172a' }),
    ]),
  };
}

/** 依內建 presets 產生預設目錄（僅於離線回退或管理模式「重設預設」時按需動態載入） */
export function buildDefaultCatalog(): CatalogData {
  const templates: CatalogTemplate[] = STARTER_TEMPLATES.map((meta) => ({
    id: meta.id,
    label: meta.label,
    badgeConfig: buildStarterTemplate(meta.id, [], DEFAULT_THEME_COLOR),
    previewData: { ...STARTER_PREVIEW_DATA[meta.id] },
  }));

  const shapeDecos: CatalogShapeDeco[] = SHAPE_DECO_PRESETS.map((deco) => ({
    id: deco.id,
    label: deco.label,
    baseWidth: 90,
    baseHeight: 54,
    elements: normalizeZOrder(
      buildShapeDecoElements(deco.id, 90, 54, DEFAULT_THEME_COLOR).map(
        ({ decoId: _d, ...rest }) => rest,
      ),
    ),
  }));

  return { version: 1, templates, shapeDecos };
}
