export type PageSizeKey = 'A4' | 'A3' | 'B4' | 'B5' | 'Letter';
export type Orientation = 'portrait' | 'landscape';
export type CropMarkMode = 'none' | 'dashed' | 'marks';
export type TextOverflowMode = 'visible' | 'hidden' | 'shrink' | 'wrap';

export interface BadgeElement {
  id: string;
  type: 'text' | 'data' | 'image';
  content: string; // 文字內容或資料欄位名稱
  x: number; // px (1mm = 4px)
  y: number; // px
  width: number; // px
  height: number; // px
  fontSize: number; // px
  fontFamily: string;
  fontWeight: string;
  textAlign: 'left' | 'center' | 'right' | 'justify';
  color: string;
  backgroundColor?: string;
  overflow: TextOverflowMode;
  imageUrl?: string;
  zIndex: number;
  scale?: number;
  origWidth?: number;
  origHeight?: number;
}

export interface BadgeConfig {
  width: number; // mm
  height: number; // mm
  backgroundImage: string | null;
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
  badgeConfig: BadgeConfig;
  printConfig: PrintConfig;
}
