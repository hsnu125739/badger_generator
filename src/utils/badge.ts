import type {
  BadgeConfig,
  BadgeElement,
  Orientation,
  PageSizeKey,
  PrintConfig,
  ShapeDecoId,
  ShapeKind,
  StrokeStyle,
} from '../types.ts';
import { buildBackgroundSvg, parseBgPattern } from './bgPatterns.ts';
import { parseImageAdjust } from './imageFilter.ts';

export const SHAPE_LABELS: Record<ShapeKind, string> = {
  line: '直線',
  rect: '矩形',
  ellipse: '橢圓形',
  triangle: '三角形',
  wave: '波浪',
};

/** 產生波浪 SVG path（支援波浪線與底部填滿波浪色塊） */
export function buildWavePath(
  width: number,
  height: number,
  waveCount: number,
  strokeWidth: number,
  fillBottom: boolean,
): string {
  const count = Math.max(1, Math.min(20, Math.round(waveCount)));
  const sw = Math.max(0, strokeWidth);
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const pad = sw / 2;
  const usableH = Math.max(2, h - sw);
  const midY = fillBottom ? h * 0.45 : h / 2;
  const amp = fillBottom ? Math.max(1, Math.min(midY - pad, h - midY - pad) * 0.9) : usableH / 2;
  const segW = w / count;

  let d = `M 0 ${midY.toFixed(2)}`;
  for (let i = 0; i < count; i++) {
    const x0 = i * segW;
    const xHalf = x0 + segW / 2;
    const xEnd = x0 + segW;
    const c1 = x0 + segW * 0.25;
    const c2 = x0 + segW * 0.75;
    d += ` C ${c1.toFixed(2)} ${(midY - amp).toFixed(2)}, ${c1.toFixed(2)} ${(midY - amp).toFixed(2)}, ${xHalf.toFixed(2)} ${midY.toFixed(2)}`;
    d += ` C ${c2.toFixed(2)} ${(midY + amp).toFixed(2)}, ${c2.toFixed(2)} ${(midY + amp).toFixed(2)}, ${xEnd.toFixed(2)} ${midY.toFixed(2)}`;
  }

  if (fillBottom) {
    d += ` L ${w.toFixed(2)} ${h.toFixed(2)} L 0 ${h.toFixed(2)} Z`;
  }
  return d;
}

export interface SnapResult {
  x: number;
  y: number;
  guidesX: number[];
  guidesY: number[];
}

/** 計算拖曳物件與名牌邊緣／中心及其他元素的磁吸對齊位置與參考線 */
export function computeSnap(
  moving: { x: number; y: number; width: number; height: number },
  badgeWidth: number,
  badgeHeight: number,
  others: { x: number; y: number; width: number; height: number }[],
  threshold = 5,
): SnapResult {
  const targetsX = [0, badgeWidth / 2, badgeWidth];
  const targetsY = [0, badgeHeight / 2, badgeHeight];
  for (const o of others) {
    targetsX.push(o.x, o.x + o.width / 2, o.x + o.width);
    targetsY.push(o.y, o.y + o.height / 2, o.y + o.height);
  }

  const movingEdgesX = [
    { offset: 0, value: moving.x },
    { offset: moving.width / 2, value: moving.x + moving.width / 2 },
    { offset: moving.width, value: moving.x + moving.width },
  ];
  const movingEdgesY = [
    { offset: 0, value: moving.y },
    { offset: moving.height / 2, value: moving.y + moving.height / 2 },
    { offset: moving.height, value: moving.y + moving.height },
  ];

  let bestDx = threshold + 1;
  let snappedX = moving.x;
  let guideX: number | null = null;
  for (const edge of movingEdgesX) {
    for (const target of targetsX) {
      const diff = Math.abs(edge.value - target);
      if (diff <= threshold && diff < bestDx) {
        bestDx = diff;
        snappedX = target - edge.offset;
        guideX = target;
      }
    }
  }

  let bestDy = threshold + 1;
  let snappedY = moving.y;
  let guideY: number | null = null;
  for (const edge of movingEdgesY) {
    for (const target of targetsY) {
      const diff = Math.abs(edge.value - target);
      if (diff <= threshold && diff < bestDy) {
        bestDy = diff;
        snappedY = target - edge.offset;
        guideY = target;
      }
    }
  }

  return {
    x: snappedX,
    y: snappedY,
    guidesX: guideX !== null ? [guideX] : [],
    guidesY: guideY !== null ? [guideY] : [],
  };
}

/** 編輯器與渲染座標比例：1mm = 4px */
export const SCALE = 4;

/** 常見紙張直式尺寸 (mm) */
export const PAGE_SIZES: Record<PageSizeKey, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
  B4: { width: 250, height: 353 },
  B5: { width: 176, height: 250 },
  Letter: { width: 215.9, height: 279.4 },
};

/** 常見名牌尺寸快捷預設 (mm) */
export const BADGE_PRESETS = [
  { label: '名片 (90×54)', width: 90, height: 54 },
  { label: '識別證 (100×70)', width: 100, height: 70 },
  { label: '直式識別證 (70×100)', width: 70, height: 100 },
  { label: '桌牌 (180×130)', width: 180, height: 130 },
] as const;

/** 跨裝置字型選項（含 Windows / macOS / Linux 回退堆疊） */
export const FONT_OPTIONS = [
  {
    label: '跨平台黑體（建議）',
    value: "'Noto Sans TC', 'PingFang TC', 'Microsoft JhengHei', sans-serif",
  },
  {
    label: '微軟正黑體',
    value: "'Microsoft JhengHei', 'PingFang TC', 'Noto Sans TC', sans-serif",
  },
  {
    label: '跨平台明體 / 襯線',
    value: "'Noto Serif TC', 'PMingLiU', 'Songti TC', serif",
  },
  {
    label: '標楷體',
    value: "'DFKai-SB', 'BiauKai', 'Kaiti TC', serif",
  },
  { label: '系統無襯線體', value: 'sans-serif' },
  { label: '系統襯線體', value: 'serif' },
  { label: '等寬字體', value: 'monospace' },
] as const;

export const INITIAL_BADGE_CONFIG: BadgeConfig = {
  width: 90,
  height: 54,
  backgroundImage: null,
  bgOpacity: 100,
  backgroundMode: 'stretch',
  backgroundScale: 100,
  backgroundPosition: 'left top',
  backgroundX: 0,
  backgroundY: 0,
  elements: [],
};

export const INITIAL_PRINT_CONFIG: PrintConfig = {
  pageSize: 'A4',
  orientation: 'portrait',
  marginTop: 10,
  marginBottom: 10,
  marginLeft: 10,
  marginRight: 10,
  spacingX: 0,
  spacingY: 0,
  extraBlankBadges: 0,
  cropMarks: 'none',
  centerX: false,
  centerY: false,
  outputFilename: 'badges',
};

export function createId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** 依紙張與方向回傳實際寬高 (mm) */
export function getPageDimensions(
  pageSize: PageSizeKey,
  orientation: Orientation,
): { width: number; height: number } {
  const base = PAGE_SIZES[pageSize];
  return orientation === 'landscape'
    ? { width: base.height, height: base.width }
    : { width: base.width, height: base.height };
}

export interface PrintLayout {
  pageWidth: number;
  pageHeight: number;
  availableWidth: number;
  availableHeight: number;
  cols: number;
  rows: number;
  badgesPerPage: number;
  fitsOnPage: boolean;
  offsetX: number; // 實際第一欄起始 X (mm)
  offsetY: number; // 實際第一列起始 Y (mm)
}

/** 計算單頁名牌欄列排版與整批置中偏移 */
export function calculatePrintLayout(
  badgeWidth: number,
  badgeHeight: number,
  printConfig: PrintConfig,
): PrintLayout {
  const { width: pageWidth, height: pageHeight } = getPageDimensions(
    printConfig.pageSize,
    printConfig.orientation,
  );
  const availableWidth = pageWidth - printConfig.marginLeft - printConfig.marginRight;
  const availableHeight = pageHeight - printConfig.marginTop - printConfig.marginBottom;

  const safeW = Math.max(0.1, badgeWidth);
  const safeH = Math.max(0.1, badgeHeight);
  const stepX = safeW + printConfig.spacingX;
  const stepY = safeH + printConfig.spacingY;

  const rawCols =
    stepX > 0 ? Math.floor((availableWidth + printConfig.spacingX + 1e-6) / stepX) : 0;
  const rawRows =
    stepY > 0 ? Math.floor((availableHeight + printConfig.spacingY + 1e-6) / stepY) : 0;

  const fitsOnPage =
    rawCols >= 1 &&
    rawRows >= 1 &&
    availableWidth >= safeW - 1e-6 &&
    availableHeight >= safeH - 1e-6;

  const cols = fitsOnPage ? rawCols : 0;
  const rows = fitsOnPage ? rawRows : 0;
  const badgesPerPage = cols * rows;

  const gridWidth = cols > 0 ? cols * safeW + (cols - 1) * printConfig.spacingX : 0;
  const gridHeight = rows > 0 ? rows * safeH + (rows - 1) * printConfig.spacingY : 0;

  const offsetX = printConfig.centerX
    ? printConfig.marginLeft + Math.max(0, availableWidth - gridWidth) / 2
    : printConfig.marginLeft;
  const offsetY = printConfig.centerY
    ? printConfig.marginTop + Math.max(0, availableHeight - gridHeight) / 2
    : printConfig.marginTop;

  return {
    pageWidth,
    pageHeight,
    availableWidth,
    availableHeight,
    cols,
    rows,
    badgesPerPage,
    fitsOnPage,
    offsetX,
    offsetY,
  };
}

/** 共用背景樣式計算（Step 2 與 Step 3 一致） */
export function getBackgroundStyles(badgeConfig: BadgeConfig): {
  backgroundImage?: string;
  backgroundSize?: string;
  backgroundRepeat?: string;
  backgroundPosition?: string;
  transform?: string;
} {
  if (!badgeConfig.backgroundImage) {
    return { backgroundImage: 'none' };
  }

  const flip =
    badgeConfig.bgFlipX || badgeConfig.bgFlipY
      ? { transform: `scale(${badgeConfig.bgFlipX ? -1 : 1}, ${badgeConfig.bgFlipY ? -1 : 1})` }
      : {};

  const mode = badgeConfig.backgroundMode;
  const scale = badgeConfig.backgroundScale ?? 100;
  const origWMm = badgeConfig.bgOriginalWidth ?? badgeConfig.width;
  const origHMm = badgeConfig.bgOriginalHeight ?? badgeConfig.height;
  const scaledWPx = origWMm * (scale / 100) * SCALE;
  const scaledHPx = origHMm * (scale / 100) * SCALE;

  if (mode === 'stretch') {
    return {
      backgroundImage: `url("${badgeConfig.backgroundImage}")`,
      backgroundSize: '100% 100%',
      backgroundRepeat: 'no-repeat',
      backgroundPosition: '0 0',
      ...flip,
    };
  }
  if (mode === 'repeat') {
    return {
      backgroundImage: `url("${badgeConfig.backgroundImage}")`,
      backgroundSize: `${scaledWPx}px ${scaledHPx}px`,
      backgroundRepeat: 'repeat',
      backgroundPosition: badgeConfig.backgroundPosition || 'left top',
      ...flip,
    };
  }
  return {
    backgroundImage: `url("${badgeConfig.backgroundImage}")`,
    backgroundSize: `${scaledWPx}px ${scaledHPx}px`,
    backgroundRepeat: 'no-repeat',
    backgroundPosition: `${(badgeConfig.backgroundX ?? 0) * SCALE}px ${(badgeConfig.backgroundY ?? 0) * SCALE}px`,
    ...flip,
  };
}

/** 解碼 CSV 位元組（支援 UTF-16LE/BE BOM、優先 UTF-8，失敗自動回退 Big5，並移除 BOM） */
export function decodeCsvBuffer(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let text: string;
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    text = new TextDecoder('utf-16le').decode(bytes);
  } else if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    text = new TextDecoder('utf-16be').decode(bytes);
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('big5').decode(bytes);
    }
  }
  return text.replace(/^\uFEFF/, '');
}

/** 計算單頁不重疊的裁切線線段 (mm)，避免 spacing=0 時標記畫進相鄰名牌 */
export interface CropMarkSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export function getCropMarkSegments(
  count: number,
  cols: number,
  offsetX: number,
  offsetY: number,
  badgeWidth: number,
  badgeHeight: number,
  spacingX: number,
  spacingY: number,
  markLen = 3,
  gap = 1,
  pageWidth?: number,
  pageHeight?: number,
): CropMarkSegment[] {
  if (count <= 0 || cols <= 0) return [];
  const occupied = new Set<string>();
  for (let i = 0; i < count; i++) {
    occupied.add(`${i % cols},${Math.floor(i / cols)}`);
  }

  const segments: CropMarkSegment[] = [];
  const stepX = badgeWidth + spacingX;
  const stepY = badgeHeight + spacingY;

  // 間距 1..2*(gap+markLen) 內縮為可放入半間距的短標記；小於 1mm 不繪製內部標記
  const innerFit = (spacing: number): { gap: number; len: number } | null => {
    if (spacing >= 2 * (gap + markLen)) return { gap, len: markLen };
    if (spacing < 1) return null;
    const g = Math.min(gap, spacing / 4);
    const len = Math.min(markLen, spacing / 2 - g);
    return len > 0.05 ? { gap: g, len } : null;
  };
  const outerFit = { gap, len: markLen };
  const innerX = innerFit(spacingX);
  const innerY = innerFit(spacingY);

  // 窄邊界時將座標裁切於頁面範圍內；完全位於紙外或退化為點狀的線段略過，確保預覽與 PDF 輸出一致
  const maxX = pageWidth !== undefined ? pageWidth : Infinity;
  const maxY = pageHeight !== undefined ? pageHeight : Infinity;
  const pushSeg = (x1: number, y1: number, x2: number, y2: number) => {
    if (
      (x1 < 0 && x2 < 0) ||
      (x1 > maxX && x2 > maxX) ||
      (y1 < 0 && y2 < 0) ||
      (y1 > maxY && y2 > maxY)
    ) {
      return;
    }
    const cx1 = Math.min(maxX, Math.max(0, x1));
    const cy1 = Math.min(maxY, Math.max(0, y1));
    const cx2 = Math.min(maxX, Math.max(0, x2));
    const cy2 = Math.min(maxY, Math.max(0, y2));
    if (Math.abs(cx2 - cx1) < 0.05 && Math.abs(cy2 - cy1) < 0.05) return;
    segments.push({ x1: cx1, y1: cy1, x2: cx2, y2: cy2 });
  };

  for (let i = 0; i < count; i++) {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = offsetX + col * stepX;
    const y = offsetY + row * stepY;

    const corners: readonly [dx: -1 | 1, dy: -1 | 1, cx: number, cy: number][] = [
      [-1, -1, x, y],
      [1, -1, x + badgeWidth, y],
      [-1, 1, x, y + badgeHeight],
      [1, 1, x + badgeWidth, y + badgeHeight],
    ];

    for (const [dx, dy, cx, cy] of corners) {
      const hasSideX = occupied.has(`${col + dx},${row}`);
      const hasSideY = occupied.has(`${col},${row + dy}`);
      const hasDiag = occupied.has(`${col + dx},${row + dy}`);

      // 同側鄰居或對角鄰居存在時（如末頁單軸緊貼），改用內縮規則或省略以避免壓覆相鄰名牌
      const fitX = hasSideX || (spacingY < 1 && hasDiag) ? innerX : outerFit;
      const fitY = hasSideY || (spacingX < 1 && hasDiag) ? innerY : outerFit;

      if (fitX) {
        const startX = cx + dx * fitX.gap;
        const endX = cx + dx * (fitX.gap + fitX.len);
        pushSeg(startX, cy, endX, cy);
      }
      if (fitY) {
        const startY = cy + dy * fitY.gap;
        const endY = cy + dy * (fitY.gap + fitY.len);
        pushSeg(cx, startY, cx, endY);
      }
    }
  }

  return segments;
}

/** 將單一儲存格值轉為字串（保留數值 0） */
export function formatCellValue(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value);
}

const UNSAFE_COLUMN_NAMES = new Set(['__proto__', 'constructor', 'prototype']);

/** 解析二維陣列工作表資料（略過前導空列與全空列、支援指定標題列、處理稀疏列與重複／原型欄名） */
export function parseSheetRows(
  rawRows: unknown[][],
  hasHeader: boolean,
  headerRowIndex = 0,
): { columns: string[]; excelData: Record<string, string>[] } {
  const normalizedRows = rawRows.map((row) =>
    Array.isArray(row) ? row.map((cell) => formatCellValue(cell)) : [],
  );

  const isRowEmpty = (row: string[]) => row.every((cell) => cell.trim() === '');
  const firstNonEmptyIndex = normalizedRows.findIndex((row) => !isRowEmpty(row));
  if (firstNonEmptyIndex === -1) {
    throw new Error('工作表沒有有效資料');
  }

  const contentRows = normalizedRows.slice(firstNonEmptyIndex);
  const maxCols = contentRows.reduce((max, row) => Math.max(max, row.length), 0);
  if (maxCols === 0) {
    throw new Error('工作表沒有有效欄位');
  }

  let columns: string[];
  let dataRows: string[][];

  if (hasHeader) {
    const safeIdx = Math.max(0, Math.min(contentRows.length - 1, Math.round(headerRowIndex)));
    const headerRow = contentRows[safeIdx];
    const baseHeaders = Array.from({ length: maxCols }, (_, index) => {
      const trimmed = (headerRow[index] ?? '').trim();
      if (trimmed === '') return `欄位${index + 1}`;
      return UNSAFE_COLUMN_NAMES.has(trimmed) ? `欄位-${trimmed}` : trimmed;
    });
    const counts = new Map<string, number>();
    for (const h of baseHeaders) {
      counts.set(h, (counts.get(h) ?? 0) + 1);
    }
    const usedNames = new Set<string>();
    columns = baseHeaders.map((h, index) => {
      if ((counts.get(h) ?? 0) === 1 && !usedNames.has(h)) {
        usedNames.add(h);
        return h;
      }
      let candidate = `${h}（第${index + 1}欄）`;
      let suffix = 2;
      while (usedNames.has(candidate)) {
        candidate = `${h}（第${index + 1}欄_${suffix++}）`;
      }
      usedNames.add(candidate);
      return candidate;
    });
    dataRows = contentRows.filter((row, idx) => idx !== safeIdx && !isRowEmpty(row));
  } else {
    columns = Array.from({ length: maxCols }, (_, index) => `欄位${index + 1}`);
    dataRows = contentRows.filter((row) => !isRowEmpty(row));
  }

  const excelData = dataRows.map((row) => {
    const record: Record<string, string> = {};
    columns.forEach((col, index) => {
      record[col] = row[index] ?? '';
    });
    return record;
  });

  return { columns, excelData };
}

/** 清理輸出檔名（移除非法字元並補上 .pdf） */
export function sanitizePdfFilename(name: string): string {
  const cleaned = name
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\.pdf$/i, '')
    .trim();
  return `${cleaned || 'badges'}.pdf`;
}

export function createBadgeElement(
  overrides: Pick<BadgeElement, 'type' | 'content' | 'x' | 'y' | 'width' | 'height'> &
    Partial<BadgeElement>,
): BadgeElement {
  return {
    id: createId(),
    fontSize: 24,
    fontFamily: FONT_OPTIONS[0].value,
    fontWeight: 'normal',
    textAlign: 'left',
    color: '#000000',
    backgroundColor: 'transparent',
    overflow: 'visible',
    rotation: 0,
    zIndex: 1,
    ...overrides,
  };
}

function sortByZOrder(elements: BadgeElement[]): BadgeElement[] {
  return elements
    .map((el, index) => ({ el, index }))
    .sort((a, b) => (a.el.zIndex ?? 0) - (b.el.zIndex ?? 0) || a.index - b.index)
    .map((item) => item.el);
}

function assignZOrder(elements: BadgeElement[], ordered: BadgeElement[]): BadgeElement[] {
  const rankMap = new Map<string, number>();
  ordered.forEach((el, idx) => rankMap.set(el.id, idx + 1));
  return elements.map((el) => ({ ...el, zIndex: rankMap.get(el.id) ?? 1 }));
}

/** 將元素 zIndex 正規化為 1..N（維持原有相對順序） */
export function normalizeZOrder(elements: BadgeElement[]): BadgeElement[] {
  return assignZOrder(elements, sortByZOrder(elements));
}

export type LayerAction = 'front' | 'back' | 'forward' | 'backward';

/** 調整單一元素圖層順序 */
export function moveElementLayer(
  elements: BadgeElement[],
  id: string,
  action: LayerAction,
): BadgeElement[] {
  const ordered = sortByZOrder(elements);
  const idx = ordered.findIndex((el) => el.id === id);
  if (idx === -1) return elements;

  const next = [...ordered];
  const [target] = next.splice(idx, 1);

  if (action === 'front') next.push(target);
  else if (action === 'back') next.unshift(target);
  else if (action === 'forward') next.splice(Math.min(ordered.length - 1, idx + 1), 0, target);
  else next.splice(Math.max(0, idx - 1), 0, target);

  return assignZOrder(elements, next);
}

export interface HslaColor {
  h: number;
  s: number;
  l: number;
  a: number;
}

export function rgbToHsla(r: number, g: number, b: number, a: number): HslaColor {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r:
        h = (g - b) / d + (g < b ? 6 : 0);
        break;
      case g:
        h = (b - r) / d + 2;
        break;
      default:
        h = (r - g) / d + 4;
        break;
    }
  }
  return {
    h: Math.round(h * 60),
    s: Math.round(s * 100),
    l: Math.round(l * 100),
    a: Math.max(0, Math.min(1, a)),
  };
}

export function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const sn = s / 100;
  const ln = l / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = sn * Math.min(ln, 1 - ln);
  const f = (n: number) =>
    ln - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(255 * f(0)), Math.round(255 * f(8)), Math.round(255 * f(4))];
}

/** 驗證並正規化 Hex 色碼（支援 #RGB / #RRGGBB / #RRGGBBAA），不合法回傳 null */
export function normalizeHex(input: string): string | null {
  const trimmed = input.trim();
  const match = trimmed.match(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/);
  if (!match) return null;
  let hex = match[1].toLowerCase();
  if (hex.length === 3 || hex.length === 4) {
    hex = hex
      .split('')
      .map((c) => c + c)
      .join('');
  }
  return `#${hex}`;
}

export function parseColor(color: string): HslaColor {
  if (!color) {
    return { h: 0, s: 0, l: 0, a: 0 };
  }
  const trimmed = color.trim();
  const lower = trimmed.toLowerCase();
  if (!lower || lower === 'transparent') {
    return { h: 0, s: 0, l: 0, a: 0 };
  }
  if (trimmed.startsWith('#')) {
    const normalized = normalizeHex(trimmed);
    if (normalized) {
      const hex = normalized.slice(1);
      const r = parseInt(hex.substring(0, 2), 16) / 255;
      const g = parseInt(hex.substring(2, 4), 16) / 255;
      const b = parseInt(hex.substring(4, 6), 16) / 255;
      const a = hex.length === 8 ? parseInt(hex.substring(6, 8), 16) / 255 : 1;
      return rgbToHsla(r, g, b, a);
    }
  }
  if (lower.startsWith('rgb')) {
    const match = lower.match(
      /^rgba?\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)(?:\s*,\s*(-?\d+(?:\.\d+)?))?\s*\)$/,
    );
    if (match) {
      const r = Math.max(0, Math.min(255, parseFloat(match[1]))) / 255;
      const g = Math.max(0, Math.min(255, parseFloat(match[2]))) / 255;
      const b = Math.max(0, Math.min(255, parseFloat(match[3]))) / 255;
      const rawA = match[4] !== undefined ? parseFloat(match[4]) : 1;
      const a = Number.isFinite(rawA) ? Math.max(0, Math.min(1, rawA)) : 1;
      return rgbToHsla(r, g, b, a);
    }
  }
  if (lower.startsWith('hsl')) {
    const match = lower.match(
      /^hsla?\(\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)%\s*,\s*(-?\d+(?:\.\d+)?)%(?:\s*,\s*(-?\d+(?:\.\d+)?))?\s*\)$/,
    );
    if (match) {
      const rawH = parseFloat(match[1]);
      const rawS = parseFloat(match[2]);
      const rawL = parseFloat(match[3]);
      const rawA = match[4] !== undefined ? parseFloat(match[4]) : 1;
      if (
        Number.isFinite(rawH) &&
        Number.isFinite(rawS) &&
        Number.isFinite(rawL) &&
        Number.isFinite(rawA)
      ) {
        return {
          h: ((Math.round(rawH) % 360) + 360) % 360,
          s: Math.max(0, Math.min(100, Math.round(rawS))),
          l: Math.max(0, Math.min(100, Math.round(rawL))),
          a: Math.max(0, Math.min(1, rawA)),
        };
      }
    }
  }
  // 非法色碼回退為透明，避免產出 NaN 或誤轉成不透明純黑
  return { h: 0, s: 0, l: 0, a: 0 };
}

export function hslaToString(h: number, s: number, l: number, a: number): string {
  if (a <= 0) return 'transparent';
  const [r, g, b] = hslToRgb(h, s, l);
  if (a >= 1) {
    return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
  }
  return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(2))})`;
}

export function hslaToHex(h: number, s: number, l: number): string {
  return hslaToString(h, s, l, 1);
}

/** 取得 Hex 輸入框顯示文字，保留原始 Hex 避免經 HSL 取整造成色偏 */
export function colorToHexInput(color: string): string {
  if (!color || color.toLowerCase() === 'transparent') return 'transparent';
  const normalized = normalizeHex(color);
  if (normalized) return normalized;
  const parsed = parseColor(color);
  return parsed.a <= 0 ? 'transparent' : hslaToHex(parsed.h, parsed.s, parsed.l);
}

/** 將已驗證的 Hex 字串轉為正確輸出色碼（不經過 HSL 取整避免色偏） */
export function hexToOutputColor(normalizedHex: string, allowTransparent: boolean): string {
  const hex = normalizedHex.slice(1);
  if (hex.length === 6) return normalizedHex;
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  const a = parseInt(hex.substring(6, 8), 16) / 255;
  if (a <= 0) return allowTransparent ? 'transparent' : `rgba(${r}, ${g}, ${b}, 0.01)`;
  if (a >= 1) return `#${hex.substring(0, 6)}`;
  return `rgba(${r}, ${g}, ${b}, ${Number(a.toFixed(2))})`;
}

export interface BadgeTemplateFile {
  version: 1;
  badgeConfig: BadgeConfig;
  printConfig?: Partial<PrintConfig>;
}

/** 序列化範本 JSON（供 localStorage 暫存與匯出檔案共用） */
export function serializeTemplateJson(
  badgeConfig: BadgeConfig,
  printConfig: PrintConfig,
  pretty = false,
): string {
  return JSON.stringify({ version: 1, badgeConfig, printConfig }, null, pretty ? 2 : undefined);
}

const VALID_PAGE_SIZES = new Set<string>(Object.keys(PAGE_SIZES));
const VALID_ELEMENT_TYPES = new Set<string>(['text', 'data', 'image', 'shape']);
const VALID_ALIGNS = new Set<string>(['left', 'center', 'right', 'justify']);
const VALID_OVERFLOWS = new Set<string>(['visible', 'hidden', 'shrink', 'wrap']);
const VALID_SHAPES = new Set<string>(['line', 'rect', 'ellipse', 'triangle', 'wave']);
const VALID_STROKE_STYLES = new Set<string>(['solid', 'dashed', 'dotted']);

/** 在匯入邊界驗證範本 JSON，失敗時拋出明確錯誤訊息 */
export function parseTemplateJson(raw: unknown): BadgeTemplateFile {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('範本格式錯誤：內容必須為 JSON 物件');
  }
  const obj = raw as Record<string, unknown>;
  const bc = obj.badgeConfig as Record<string, unknown> | undefined;
  if (!bc || typeof bc !== 'object') {
    throw new Error('範本格式錯誤：缺少 badgeConfig');
  }
  const isFiniteNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

  if (!isFiniteNum(bc.width) || !isFiniteNum(bc.height) || bc.width <= 0 || bc.height <= 0) {
    throw new Error('範本格式錯誤：名牌寬高必須為正數');
  }
  if (!Array.isArray(bc.elements)) {
    throw new Error('範本格式錯誤：elements 必須為陣列');
  }

  const seenIds = new Set<string>();
  const elements: BadgeElement[] = bc.elements.map((item, idx) => {
    if (typeof item !== 'object' || item === null) {
      throw new Error(`範本格式錯誤：第 ${idx + 1} 個元素無效`);
    }
    const el = item as Record<string, unknown>;
    if (typeof el.type !== 'string' || !VALID_ELEMENT_TYPES.has(el.type)) {
      throw new Error(`範本格式錯誤：第 ${idx + 1} 個元素類型無效`);
    }
    const num = (key: string, fallback: number) =>
      typeof el[key] === 'number' && Number.isFinite(el[key]) ? (el[key] as number) : fallback;
    const rawId = typeof el.id === 'string' && el.id ? el.id : '';
    let id = rawId && !seenIds.has(rawId) ? rawId : createId();
    while (seenIds.has(id)) id = createId();
    seenIds.add(id);
    return {
      id,
      type: el.type as BadgeElement['type'],
      content: typeof el.content === 'string' ? el.content : '',
      x: num('x', 0),
      y: num('y', 0),
      width: Math.max(4, num('width', 120)),
      height: Math.max(4, num('height', 40)),
      fontSize: Math.max(6, num('fontSize', 24)),
      fontFamily: typeof el.fontFamily === 'string' ? el.fontFamily : FONT_OPTIONS[0].value,
      fontWeight: typeof el.fontWeight === 'string' ? el.fontWeight : 'normal',
      letterSpacing: isFiniteNum(el.letterSpacing)
        ? Math.max(-20, Math.min(100, el.letterSpacing))
        : undefined,
      lineHeight: isFiniteNum(el.lineHeight)
        ? Math.max(0.5, Math.min(5, el.lineHeight))
        : undefined,
      textAlign:
        typeof el.textAlign === 'string' && VALID_ALIGNS.has(el.textAlign)
          ? (el.textAlign as BadgeElement['textAlign'])
          : 'left',
      color: typeof el.color === 'string' ? el.color : '#000000',
      backgroundColor:
        typeof el.backgroundColor === 'string' ? el.backgroundColor : 'transparent',
      textGlowColor:
        typeof el.textGlowColor === 'string' ? el.textGlowColor : 'transparent',
      overflow:
        typeof el.overflow === 'string' && VALID_OVERFLOWS.has(el.overflow)
          ? (el.overflow as BadgeElement['overflow'])
          : 'visible',
      rotation: isFiniteNum(el.rotation)
        ? Math.max(-180, Math.min(180, el.rotation))
        : 0,
      imageUrl: typeof el.imageUrl === 'string' ? el.imageUrl : undefined,
      opacity: isFiniteNum(el.opacity) ? Math.max(0, Math.min(100, el.opacity)) : undefined,
      flipX: el.flipX === true ? true : undefined,
      flipY: el.flipY === true ? true : undefined,
      imageAdjust: parseImageAdjust(el.imageAdjust),
      zIndex: num('zIndex', idx + 1),
      scale: isFiniteNum(el.scale) && el.scale > 0 ? el.scale : undefined,
      origWidth: isFiniteNum(el.origWidth) && el.origWidth > 0 ? el.origWidth : undefined,
      origHeight: isFiniteNum(el.origHeight) && el.origHeight > 0 ? el.origHeight : undefined,
      shapeKind:
        typeof el.shapeKind === 'string' && VALID_SHAPES.has(el.shapeKind)
          ? (el.shapeKind as ShapeKind)
          : undefined,
      fillColor: typeof el.fillColor === 'string' ? el.fillColor : undefined,
      strokeColor: typeof el.strokeColor === 'string' ? el.strokeColor : undefined,
      strokeWidth: isFiniteNum(el.strokeWidth) ? Math.max(0, el.strokeWidth) : undefined,
      strokeStyle:
        typeof el.strokeStyle === 'string' && VALID_STROKE_STYLES.has(el.strokeStyle)
          ? (el.strokeStyle as StrokeStyle)
          : undefined,
      borderRadius: isFiniteNum(el.borderRadius) ? Math.max(0, el.borderRadius) : undefined,
      triangleApex: isFiniteNum(el.triangleApex)
        ? Math.max(0, Math.min(100, el.triangleApex))
        : undefined,
      waveCount: isFiniteNum(el.waveCount)
        ? Math.max(1, Math.min(20, Math.round(el.waveCount)))
        : undefined,
      waveFill: typeof el.waveFill === 'boolean' ? el.waveFill : undefined,
      decoId:
        typeof el.decoId === 'string' && el.decoId.trim() !== ''
          ? (el.decoId.trim() as ShapeDecoId)
          : undefined,
    };
  });

  const bgPattern = parseBgPattern(bc.bgPattern);
  const rawBgImage =
    typeof bc.backgroundImage === 'string' && bc.backgroundImage !== ''
      ? bc.backgroundImage
      : null;
  const bgImageName =
    !bgPattern && typeof bc.bgImageName === 'string' && bc.bgImageName.trim() !== ''
      ? bc.bgImageName.trim()
      : undefined;
  const bgImageAdjust = !bgPattern ? parseImageAdjust(bc.bgImageAdjust) : undefined;
  const badgeConfig: BadgeConfig = {
    width: bc.width,
    height: bc.height,
    backgroundImage:
      rawBgImage ?? (bgPattern ? buildBackgroundSvg(bgPattern, bc.width, bc.height) : null),
    ...(bgImageName ? { bgImageName } : {}),
    ...(bgPattern ? { bgPattern } : {}),
    ...(bc.bgFlipX === true ? { bgFlipX: true } : {}),
    ...(bc.bgFlipY === true ? { bgFlipY: true } : {}),
    ...(bgImageAdjust ? { bgImageAdjust } : {}),
    bgOpacity: isFiniteNum(bc.bgOpacity) ? Math.max(0, Math.min(100, bc.bgOpacity)) : 100,
    bgOriginalWidth:
      isFiniteNum(bc.bgOriginalWidth) && bc.bgOriginalWidth > 0 ? bc.bgOriginalWidth : undefined,
    bgOriginalHeight:
      isFiniteNum(bc.bgOriginalHeight) && bc.bgOriginalHeight > 0
        ? bc.bgOriginalHeight
        : undefined,
    backgroundMode:
      bc.backgroundMode === 'repeat' || bc.backgroundMode === 'custom'
        ? bc.backgroundMode
        : 'stretch',
    backgroundScale: isFiniteNum(bc.backgroundScale)
      ? Math.max(0, Math.min(1000, bc.backgroundScale))
      : 100,
    backgroundPosition:
      typeof bc.backgroundPosition === 'string' ? bc.backgroundPosition : 'left top',
    backgroundX: isFiniteNum(bc.backgroundX) ? bc.backgroundX : 0,
    backgroundY: isFiniteNum(bc.backgroundY) ? bc.backgroundY : 0,
    elements: normalizeZOrder(elements),
  };

  let printConfig: Partial<PrintConfig> | undefined;
  if (obj.printConfig && typeof obj.printConfig === 'object') {
    const pc = obj.printConfig as Record<string, unknown>;
    printConfig = {
      ...(typeof pc.pageSize === 'string' && VALID_PAGE_SIZES.has(pc.pageSize)
        ? { pageSize: pc.pageSize as PageSizeKey }
        : {}),
      ...(pc.orientation === 'portrait' || pc.orientation === 'landscape'
        ? { orientation: pc.orientation }
        : {}),
      ...(isFiniteNum(pc.marginTop) ? { marginTop: Math.max(0, pc.marginTop) } : {}),
      ...(isFiniteNum(pc.marginBottom) ? { marginBottom: Math.max(0, pc.marginBottom) } : {}),
      ...(isFiniteNum(pc.marginLeft) ? { marginLeft: Math.max(0, pc.marginLeft) } : {}),
      ...(isFiniteNum(pc.marginRight) ? { marginRight: Math.max(0, pc.marginRight) } : {}),
      ...(isFiniteNum(pc.spacingX) ? { spacingX: Math.max(0, pc.spacingX) } : {}),
      ...(isFiniteNum(pc.spacingY) ? { spacingY: Math.max(0, pc.spacingY) } : {}),
      ...(isFiniteNum(pc.extraBlankBadges)
        ? { extraBlankBadges: Math.min(500, Math.max(0, Math.floor(pc.extraBlankBadges))) }
        : {}),
      ...(pc.cropMarks === 'none' || pc.cropMarks === 'dashed' || pc.cropMarks === 'marks'
        ? { cropMarks: pc.cropMarks }
        : {}),
      ...(typeof pc.centerX === 'boolean' ? { centerX: pc.centerX } : {}),
      ...(typeof pc.centerY === 'boolean' ? { centerY: pc.centerY } : {}),
      ...(typeof pc.outputFilename === 'string' ? { outputFilename: pc.outputFilename } : {}),
    };
  }

  return { version: 1, badgeConfig, printConfig };
}

export type ResizeHandleDir =
  | 'top'
  | 'right'
  | 'bottom'
  | 'left'
  | 'topLeft'
  | 'topRight'
  | 'bottomLeft'
  | 'bottomRight';

export interface ResizeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

const HANDLE_AXIS: Record<ResizeHandleDir, readonly [hx: -1 | 0 | 1, hy: -1 | 0 | 1]> = {
  top: [0, -1],
  right: [1, 0],
  bottom: [0, 1],
  left: [-1, 0],
  topLeft: [-1, -1],
  topRight: [1, -1],
  bottomLeft: [-1, 1],
  bottomRight: [1, 1],
};

const HANDLE_BASE_ANGLE: Record<ResizeHandleDir, number> = {
  right: 0,
  bottomRight: 45,
  bottom: 90,
  bottomLeft: 135,
  left: 180,
  topLeft: 225,
  top: 270,
  topRight: 315,
};

const ROTATED_CURSORS = ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'] as const;

/** 依元件旋轉角度將畫布拖曳位移投影至區域軸，固定對側邊／角計算新矩形 */
export function computeRotatedResize(
  start: ResizeRect,
  rotationDeg: number,
  dir: ResizeHandleDir,
  dxCanvas: number,
  dyCanvas: number,
  minSize = 4,
): ResizeRect {
  const [hx, hy] = HANDLE_AXIS[dir];
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);

  const du = dxCanvas * cos + dyCanvas * sin;
  const dv = -dxCanvas * sin + dyCanvas * cos;

  const width = hx !== 0 ? Math.round(Math.max(minSize, start.width + hx * du)) : start.width;
  const height = hy !== 0 ? Math.round(Math.max(minSize, start.height + hy * dv)) : start.height;
  const dw = width - start.width;
  const dh = height - start.height;

  const cx = start.x + start.width / 2 + (hx * dw * cos - hy * dh * sin) / 2;
  const cy = start.y + start.height / 2 + (hx * dw * sin + hy * dh * cos) / 2;

  const round1 = (v: number) => Math.round(v * 10) / 10 || 0;
  return {
    x: round1(cx - width / 2),
    y: round1(cy - height / 2),
    width,
    height,
  };
}

/** 依控制點方向與旋轉角度回傳最貼近的 CSS 縮放游標 */
export function getRotatedResizeCursor(dir: ResizeHandleDir, rotationDeg: number): string {
  const angle = (((HANDLE_BASE_ANGLE[dir] + rotationDeg) % 180) + 180) % 180;
  return ROTATED_CURSORS[Math.round(angle / 45) % 4];
}
