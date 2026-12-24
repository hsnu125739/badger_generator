export type PageSizeKey = 'A4' | 'A3' | 'B4' | 'B5' | 'Letter';
export type Orientation = 'portrait' | 'landscape';
export type CropMarkMode = 'none' | 'dashed' | 'marks';
export type TextOverflowMode = 'visible' | 'hidden' | 'shrink' | 'wrap';
export type ShapeKind = 'line' | 'rect' | 'ellipse' | 'triangle' | 'wave';
export type StrokeStyle = 'solid' | 'dashed' | 'dotted';
export type BgTextureId =
  | 'soft-gradient'
  | 'corner-glow'
  | 'corner-curves'
  | 'low-poly'
  | 'dots'
  | 'stripes'
  | 'grid'
  | 'diamond'
  | 'paper';
export type ShapeDecoId = string;
export type GradientDir = 'diag-br' | 'right' | 'down' | 'diag-bl' | 'radial';
export type CornerPos = 'br' | 'bl' | 'tr' | 'tl';
export type GlowPos = 'tr-bl' | 'tl-br' | 'all';
export type ImageRecolorMode = 'none' | 'solid' | 'tint';

export interface ImageAdjust {
  brightness?: number; // -100..100（預設 0）
  contrast?: number; // -100..100（預設 0）
  saturation?: number; // -100..100（預設 0，-100 為灰階）
  hue?: number; // -180..180（預設 0）
  invert?: boolean; // 顏色反相
  recolorMode?: ImageRecolorMode; // none / solid（單色覆蓋）/ tint（色調染色）
  recolorColor?: string; // 重新著色顏色
}

export interface BgPatternConfig {
  id: BgTextureId;
  color1: string;
  color2?: string;
  gradientDir?: GradientDir;
  gradientMid?: number; // 0..100（soft-gradient 中間色比例位置）
  corner?: CornerPos;
  widthPct?: number; // 30..100（corner-curves 寬度限制）
  heightPct?: number; // 30..100（corner-curves 高度限制）
  washOpacity?: number; // 0..100（corner-curves 底色暈染）
  glowPos?: GlowPos;
  glowSize?: number; // 25..100
  polyHoriz?: number; // 2..16（low-poly 橫線密度）
  polyDiag?: number; // 3..24（low-poly 斜線密度）
  polyHorizOffset?: number; // 0..100（low-poly 橫線向下偏移百分比，0% 與 100% 皆切於交點）
  polyRandom?: number; // 0..100（low-poly 隨機度）
  polySeed?: number; // 0..999999（low-poly 亂數種子，調整橫線／斜線密度時重設）
  centerVeil?: number; // 0..100（low-poly 中央柔白遮罩）
  angle?: number; // 0..180（stripes / diamond 角度）
  size?: number; // 點半徑 / 線寬
  spacing?: number; // px 間距（dots / stripes / grid / diamond）
}

export interface BadgeElement {
  id: string;
  type: 'text' | 'data' | 'image' | 'shape';
  content: string; // 文字內容、資料欄位名稱或物件顯示名稱
  x: number; // px (1mm = 4px)，允許負數或超出名牌邊界
  y: number; // px
  width: number; // px
  height: number; // px
  fontSize: number; // px
  fontFamily: string;
  fontWeight: string;
  letterSpacing?: number; // 字距 (px)
  lineHeight?: number; // 行距 (倍數)
  textAlign: 'left' | 'center' | 'right' | 'justify';
  color: string;
  backgroundColor?: string;
  textGlowColor?: string; // 文字簡單光暈顏色（支援透明度）
  overflow: TextOverflowMode;
  rotation?: number; // 旋轉角度 (-180 ~ 180 度)，支援所有物件
  imageUrl?: string;
  opacity?: number; // 圖片不透明度 (0..100，預設 100)
  flipX?: boolean; // 圖片左右翻轉
  flipY?: boolean; // 圖片上下翻轉
  imageAdjust?: ImageAdjust; // 圖片色彩調整與重新著色
  zIndex: number;
  scale?: number;
  origWidth?: number;
  origHeight?: number;
  // 形狀專用屬性
  shapeKind?: ShapeKind;
  fillColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  strokeStyle?: StrokeStyle;
  borderRadius?: number;
  triangleApex?: number; // 三角形頂點水平位置百分比 (0..100，預設 50)
  waveCount?: number;
  waveFill?: boolean;
  decoId?: ShapeDecoId; // 內建形狀裝飾來源識別（複製元素時清除）
}

export interface BadgeConfig {
  width: number; // mm
  height: number; // mm
  backgroundImage: string | null;
  bgImageName?: string; // 背景圖片顯示名稱（上傳檔名或內建背景名稱，套用樣式或移除背景時清除）
  bgPattern?: BgPatternConfig; // 內建樣式背景參數（上傳自訂圖片或移除背景時清除）
  bgFlipX?: boolean; // 背景水平（左右）翻轉
  bgFlipY?: boolean; // 背景垂直（上下）翻轉
  bgImageAdjust?: ImageAdjust; // 背景圖片色彩調整與重新著色（套用樣式或移除背景時清除）
  bgOpacity: number; // 0-100
  bgOriginalWidth?: number; // mm
  bgOriginalHeight?: number; // mm
  backgroundMode: 'stretch' | 'repeat' | 'custom';
  backgroundScale: number; // 百分比
  backgroundPosition: string;
  backgroundX: number; // mm
  backgroundY: number; // mm
  elements: BadgeElement[];
}

export interface PrintConfig {
  pageSize: PageSizeKey;
  orientation: Orientation;
  marginTop: number; // mm
  marginBottom: number; // mm
  marginLeft: number; // mm
  marginRight: number; // mm
  spacingX: number; // mm
  spacingY: number; // mm
  extraBlankBadges: number;
  cropMarks: CropMarkMode;
  centerX: boolean;
  centerY: boolean;
  outputFilename: string;
}

export interface AppState {
  step: 1 | 2 | 3;
  excelData: Record<string, string>[];
  selectedRowIndices: number[];
  columns: string[];
  excludedColumns: string[];
  badgeConfig: BadgeConfig;
  printConfig: PrintConfig;
}

export interface CatalogTemplate {
  id: string;
  label: string;
  badgeConfig: BadgeConfig;
  previewData: Record<string, string>;
}

export interface CatalogShapeDeco {
  id: string;
  label: string;
  baseWidth: number; // mm
  baseHeight: number; // mm
  elements: BadgeElement[];
}

export interface CatalogData {
  version: 1;
  templates: CatalogTemplate[];
  shapeDecos: CatalogShapeDeco[];
}

export interface ImageLibraryItem {
  id: string;
  label: string;
  file: string; // public/images/ 下的單一檔名（如 img-abc123.png）
  width: number; // 原始像素寬度
  height: number; // 原始像素高度
}

export interface ImageLibraryData {
  version: 1;
  images: ImageLibraryItem[];
  backgrounds: ImageLibraryItem[];
}
