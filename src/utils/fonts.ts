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

interface LocalFontEntry {
  fontFace: FontFace;
  blobUrl: string;
  styleEl: HTMLStyleElement;
}

const loadingPromises = new Map<string, Promise<void>>();
const localFonts = new Map<string, LocalFontEntry>();
let fontPreconnected = false;

/** 首次需要雲端字型時才注入 preconnect，首頁零多餘連線、步驟 2/3 省一次字型檔 TLS 握手 */
function ensureFontPreconnect(): void {
  if (fontPreconnected || typeof document === 'undefined') return;
  fontPreconnected = true;
  const targets: { href: string; crossOrigin?: string }[] = [
    { href: 'https://fonts.googleapis.com' },
    { href: 'https://fonts.gstatic.com', crossOrigin: 'anonymous' },
  ];
  for (const t of targets) {
    if (document.head.querySelector(`link[rel="preconnect"][href="${t.href}"]`)) continue;
    const link = document.createElement('link');
    link.rel = 'preconnect';
    link.href = t.href;
    if (t.crossOrigin) link.crossOrigin = t.crossOrigin;
    document.head.appendChild(link);
  }
}

/** 解析 CSS font-family 清單為小寫精確名稱集合，避免子字串誤判觸發 Google Fonts 下載 */
function parseFontFamilies(fontFamily: string): Set<string> {
  const tokens = fontFamily.match(/(?:'[^']*'|"[^"]*"|[^,])+/g) ?? [];
  return new Set(
    tokens
      .map((part) => part.trim().replace(/^(['"])(.*)\1$/, '$2').trim().toLowerCase())
      .filter(Boolean),
  );
}

/** 動態按需注入對應的 Google Fonts <link>，避免首屏多餘請求與並發下載競態 */
export function ensureFontLoaded(fontFamily: string): Promise<void> {
  if (typeof document === 'undefined') return Promise.resolve();
  const families = parseFontFamilies(fontFamily);
  const matched = GOOGLE_FONT_LINKS.filter((entry) => families.has(entry.match.toLowerCase()));
  if (matched.length > 0) {
    ensureFontPreconnect();
  }
  const pending: Promise<void>[] = [];

  for (const entry of matched) {
    const existing = loadingPromises.get(entry.href);
    if (existing) {
      pending.push(existing);
      continue;
    }
    let link = document.querySelector<HTMLLinkElement>(`link[data-badge-font="${entry.match}"]`);
    if (link && (link.dataset.loaded === '1' || link.sheet)) {
      link.dataset.loaded = '1';
      const resolved = Promise.resolve();
      loadingPromises.set(entry.href, resolved);
      continue;
    }
    if (!link) {
      link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = entry.href;
      link.setAttribute('data-badge-font', entry.match);
      const created = link;
      created.addEventListener('load', () => {
        created.dataset.loaded = '1';
      }, { once: true });
      created.addEventListener('error', () => {
        loadingPromises.delete(entry.href);
        created.remove();
      }, { once: true });
      document.head.appendChild(created);
    }
    const targetLink = link;
    const loadPromise = new Promise<void>((resolve) => {
      // 加上 3s 超時防護，避免離線或字型 CDN 過慢時卡死 PDF 生成
      const finish = (onTimeout?: () => void) => {
        window.clearTimeout(timer);
        targetLink.removeEventListener('load', onLoad);
        targetLink.removeEventListener('error', onError);
        onTimeout?.();
        resolve();
      };
      const onLoad = () => finish();
      const onError = () => finish();
      // 超時時移除快取，讓後續列印或重試能真正等待字型載入完成
      const timer = window.setTimeout(() => finish(() => loadingPromises.delete(entry.href)), 3000);
      targetLink.addEventListener('load', onLoad, { once: true });
      targetLink.addEventListener('error', onError, { once: true });
    });
    loadingPromises.set(entry.href, loadPromise);
    pending.push(loadPromise);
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

/** 透過瀏覽器 FontFace API 與 @font-face style 載入使用者本機字型檔（僅本次工作階段使用，不上傳） */
export async function loadLocalFontFile(file: File): Promise<{ label: string; value: string }> {
  const baseName = file.name.replace(/\.(ttf|otf|woff2?|ttc)$/i, '').trim() || '自訂字型';
  const safeFamily = baseName.replace(/['"\\\r\n]/g, '').trim() || 'CustomBadgeFont';
  // 以 CSS 引號包裹 family，確保含括號或數字開頭的常見檔名符合 FontFace 語法
  const cssFamily = JSON.stringify(safeFamily);
  const buffer = await file.arrayBuffer();
  const blobUrl = URL.createObjectURL(new Blob([buffer]));
  const fontFace = new FontFace(cssFamily, `url("${blobUrl}")`);
  try {
    await fontFace.load();
  } catch (err) {
    URL.revokeObjectURL(blobUrl);
    throw err;
  }

  // 同名重傳時釋放舊的 FontFace、style 元素與 Blob URL，避免數十 MB 字型記憶體洩漏
  const prev = localFonts.get(safeFamily);
  if (prev) {
    document.fonts.delete(prev.fontFace);
    prev.styleEl.remove();
    URL.revokeObjectURL(prev.blobUrl);
  }

  document.fonts.add(fontFace);

  // 同步注入 @font-face style（使用 Blob URL），讓 html2canvas 複製 DOM 到 iframe 時也能載入並度量本機字型
  const styleEl = document.createElement('style');
  styleEl.setAttribute('data-custom-font', safeFamily);
  styleEl.textContent = `@font-face { font-family: ${cssFamily}; src: url("${blobUrl}"); font-display: swap; }`;
  document.head.appendChild(styleEl);

  localFonts.set(safeFamily, { fontFace, blobUrl, styleEl });

  return {
    label: `${safeFamily}（本機上傳）`,
    value: `'${safeFamily}', sans-serif`,
  };
}
