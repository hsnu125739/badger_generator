export interface BadgeElement {
  id: string;
  type: 'text' | 'data' | 'image';
  content: string; // text content or column name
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
  overflow: 'visible' | 'hidden' | 'shrink';
  imageUrl?: string;
  zIndex?: number;
  scale?: number;
  origWidth?: number;
  origHeight?: number;
}

export interface BadgeConfig {
  width: number; // mm
  height: number; // mm
  backgroundImage: string | null;
  bgOpacity?: number; // 0-100 or percentage
  bgOriginalWidth?: number; // mm
  bgOriginalHeight?: number; // mm
  backgroundMode?: 'stretch' | 'repeat' | 'custom';
  backgroundScale?: number;
  backgroundPosition?: string;
  backgroundX?: number;
  backgroundY?: number;
  elements: BadgeElement[];
}

export interface PrintConfig {
  pageSize: 'A4' | 'B4' | 'Letter';
  marginTop: number; // mm
  marginBottom: number; // mm
  marginLeft: number; // mm
  marginRight: number; // mm
  spacingX: number; // mm
  spacingY: number; // mm
  extraBlankBadges?: number;
}

export interface AppState {
  step: number;
  excelData: Record<string, any>[];
  columns: string[];
  badgeConfig: BadgeConfig;
  printConfig: PrintConfig;
}
