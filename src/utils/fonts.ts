import { FONT_OPTIONS } from './badge.ts';

export interface FontOption {
  label: string;
  value: string;
}

/** 免費商用 Google Fonts 按需載入對照表（未使用時不發送任何網路請求） */
const GOOGLE_FONT_LINKS: { match: string; href: string }[] = [
  {
    match: 'Noto Sans TC',
    href: 'https://fonts.googleapis.com/css2?family=Noto+Sans+TC:wght@400;700;900&display=swap',
  },
  {
    match: 'Noto Serif TC',
    href: 'https://fonts.googleapis.com/css2?family=Noto+Serif+TC:wght@400;700&display=swap',
  },
  {
    match: 'LXGW WenKai TC',
    href: 'https://fonts.googleapis.com/css2?family=LXGW+WenKai+TC:wght@400;700&display=swap',
  },
  {
    match: 'Zen Maru Gothic',
    href: 'https://fonts.googleapis.com/css2?family=Zen+Maru+Gothic:wght@400;700&display=swap',
  },
  {
    match: 'Montserrat',
    href: 'https://fonts.googleapis.com/css2?family=Montserrat:wght@400;700;900&display=swap',
  },
  {
    match: 'Playfair Display',
    href: 'https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;700&display=swap',
  },
  {
    match: 'Roboto',
    href: 'https://fonts.googleapis.com/css2?family=Roboto:wght@400;700&display=swap',
  },
  {
    match: 'Lora',
    href: 'https://fonts.googleapis.com/css2?family=Lora:wght@400;700&display=swap',
  },
];

/** 完整字型清單（保留原有預設並擴充免費商用雲端繁中與英文字型） */
export const EXTENDED_FONT_OPTIONS: FontOption[] = [
  ...FONT_OPTIONS.map((f) => ({ label: f.label, value: f.value })),
  {
    label: '霞鶩文楷繁體（雲端・手寫感）',
    value: "'LXGW WenKai TC', 'DFKai-SB', serif",
  },
  {
    label: 'Zen Maru 圓體（雲端・可愛）',
    value: "'Zen Maru Gothic', 'Noto Sans TC', 'PingFang TC', sans-serif",
  },
  {
    label: 'Montserrat（雲端・英文幾何）',
    value: "'Montserrat', 'Noto Sans TC', sans-serif",
  },
  {
    label: 'Playfair Display（雲端・英文典雅）',
    value: "'Playfair Display', 'Noto Serif TC', serif",
  },
  {
    label: 'Roboto（雲端・英文現代）',
    value: "'Roboto', 'Noto Sans TC', sans-serif",
  },
  {
    label: 'Lora（雲端・英文襯線）',
    value: "'Lora', 'Noto Serif TC', serif",
  },
];

const loadingPromises = new Map<string, Promise<void>>();

/** 動態按需注入對應的 Google Fonts <link>，避免首屏多餘請求與並發下載競態 */
export function ensureFontLoaded(fontFamily: string): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  const matched = GOOGLE_FONT_LINKS.filter((entry) => fontFamily.includes(entry.match));
  const pending: Promise<void>[] = [];

  for (const entry of matched) {
    const existing = loadingPromises.get(entry.href);
    if (existing) {
      pending.push(existing);
      continue;
    }
    if (document.querySelector(`link[data-badge-font="${entry.match}"]`)) {
      const resolved = Promise.resolve();
      loadingPromises.set(entry.href, resolved);
      continue;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = entry.href;
    link.setAttribute('data-badge-font', entry.match);
    const loadPromise = new Promise<void>((resolve) => {
      // 加上 3s 超時防護，避免離線或字型 CDN 過慢時卡死 PDF 生成
      const timer = window.setTimeout(resolve, 3000);
      const done = (failed: boolean) => {
        window.clearTimeout(timer);
        if (failed) {
          loadingPromises.delete(entry.href);
          link.remove();
        }
        resolve();
      };
      link.addEventListener('load', () => done(false), { once: true });
      link.addEventListener('error', () => done(true), { once: true });
    });
    loadingPromises.set(entry.href, loadPromise);
    pending.push(loadPromise);
    document.head.appendChild(link);
  }

  return Promise.all(pending).then(async () => {
    if (document.fonts?.ready) {
      let timer = 0;
      await Promise.race([
        document.fonts.ready.then(() => window.clearTimeout(timer)),
        new Promise<void>((resolve) => {
          timer = window.setTimeout(resolve, 3000);
        }),
      ]);
    }
  });
}

/** 一次預載多組字型（用於輸出 PDF 或列印前） */
export async function ensureFontsLoaded(fontFamilies: string[]): Promise<void> {
  const unique = Array.from(new Set(fontFamilies));
  await Promise.all(unique.map((f) => ensureFontLoaded(f)));
}

/** 透過瀏覽器 FontFace API 載入使用者本機字型檔（僅本次工作階段使用，不上傳） */
export async function loadLocalFontFile(file: File): Promise<{ label: string; value: string }> {
  const baseName = file.name.replace(/\.(ttf|otf|woff2?|ttc)$/i, '').trim() || '自訂字型';
  const safeFamily = baseName.replace(/['"\\]/g, '').trim() || 'CustomBadgeFont';
  const buffer = await file.arrayBuffer();
  const fontFace = new FontFace(safeFamily, buffer);
  await fontFace.load();
  document.fonts.add(fontFace);
  return {
    label: `${safeFamily}（本機上傳）`,
    value: `'${safeFamily}', sans-serif`,
  };
}
