import type { ImageLibraryData, ImageLibraryItem } from '../types.ts';
import { getCatalogPublishEndpoint } from './catalog.ts';

export type ImageLibraryBucket = 'images' | 'backgrounds';

export const MAX_LIBRARY_IMAGE_BYTES = 1 * 1024 * 1024; // 單張常用圖片上限 1 MB
export const MAX_BACKGROUND_IMAGE_BYTES = 2 * 1024 * 1024; // 單張內建背景圖片上限 2 MB

const IMAGE_LIBRARY_RECENT_KEY = 'badge-generator-image-library-recent-v1';
const IMAGE_PREVIEW_CACHE_KEY = 'badge-generator-image-preview-cache-v1';
const RECENT_TTL_MS = 5 * 60 * 1000; // 5 分鐘（涵蓋 GitHub Pages 重建時間窗）
const SAFE_IMAGE_FILE_RE = /^[a-z0-9][a-z0-9_-]{0,60}\.(png|jpe?g|webp|gif|svg)$/i;

const MIME_TO_EXT: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
};

const recentPreviewMap = new Map<string, { dataUrl: string; savedAt: number }>();

function hydrateRecentPreviews(): void {
  if (typeof sessionStorage === 'undefined' || recentPreviewMap.size > 0) return;
  try {
    const raw = sessionStorage.getItem(IMAGE_PREVIEW_CACHE_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as Record<string, { dataUrl?: unknown; savedAt?: unknown }>;
    const now = Date.now();
    for (const [url, entry] of Object.entries(parsed)) {
      if (
        entry &&
        typeof entry.dataUrl === 'string' &&
        typeof entry.savedAt === 'number' &&
        now - entry.savedAt <= RECENT_TTL_MS
      ) {
        recentPreviewMap.set(url, { dataUrl: entry.dataUrl, savedAt: entry.savedAt });
      }
    }
  } catch {
    // 忽略儲存區讀取失敗
  }
}

function persistRecentPreviews(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const now = Date.now();
    const obj: Record<string, { dataUrl: string; savedAt: number }> = {};
    for (const [url, entry] of recentPreviewMap.entries()) {
      if (now - entry.savedAt <= RECENT_TTL_MS) {
        obj[url] = entry;
      } else {
        recentPreviewMap.delete(url);
      }
    }
    sessionStorage.setItem(IMAGE_PREVIEW_CACHE_KEY, JSON.stringify(obj));
  } catch {
    // sessionStorage 空間不足時仍保留記憶體內 Map
  }
}

/** 取得常用圖片庫項目的標準相對路徑（用於寫入畫布與範本 JSON） */
export function getLibraryImageUrl(file: string): string {
  return `./images/${file}`;
}

/** 登記剛上傳圖片的本機 Data URL 預覽（5 分鐘內避免 GitHub Pages 尚未重建完畢造成破圖） */
export function registerRecentImagePreview(file: string, dataUrl: string): void {
  const url = getLibraryImageUrl(file);
  recentPreviewMap.set(url, { dataUrl, savedAt: Date.now() });
  persistRecentPreviews();
}

/** 將圖片網址解析為實際可顯示的 src（若為 5 分鐘內剛上傳的 ./images/... 則優先回傳本機預覽） */
export function resolveImageUrl(url: string | undefined): string | undefined {
  if (!url || !url.startsWith('./images/')) return url;
  hydrateRecentPreviews();
  const entry = recentPreviewMap.get(url);
  if (!entry) return url;
  if (Date.now() - entry.savedAt > RECENT_TTL_MS) {
    recentPreviewMap.delete(url);
    return url;
  }
  return entry.dataUrl;
}

/** 驗證上傳檔案副檔名與大小限制，回傳正規化副檔名與純 Base64 內容 */
export function extractUploadableImage(
  file: File,
  dataUrl: string,
  maxBytes: number = MAX_LIBRARY_IMAGE_BYTES,
): { ext: string; base64: string } {
  if (file.size > maxBytes) {
    const limitMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    throw new Error(
      `圖片超過 ${limitMb} MB 上限（目前 ${(file.size / (1024 * 1024)).toFixed(2)} MB），請先壓縮或縮小尺寸再上傳`,
    );
  }
  const fromMime = MIME_TO_EXT[file.type.toLowerCase()];
  const nameMatch = file.name.toLowerCase().match(/\.(png|jpe?g|webp|gif|svg)$/);
  const ext = fromMime ?? (nameMatch ? (nameMatch[1] === 'jpeg' ? 'jpg' : nameMatch[1]) : '');
  if (!ext) {
    throw new Error('僅支援 PNG、JPG、WebP、GIF 或 SVG 圖片格式');
  }
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0 || !dataUrl.slice(0, commaIdx).includes(';base64')) {
    throw new Error('圖片編碼格式不支援，請換一張圖片');
  }
  return { ext, base64: dataUrl.slice(commaIdx + 1) };
}

function parseImageItemList(rawList: unknown): ImageLibraryItem[] {
  if (!Array.isArray(rawList)) return [];
  const seenIds = new Set<string>();
  const items: ImageLibraryItem[] = [];
  for (const item of rawList) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const label = typeof rec.label === 'string' ? rec.label.trim() : '';
    const file = typeof rec.file === 'string' ? rec.file.trim() : '';
    const width =
      typeof rec.width === 'number' && Number.isFinite(rec.width) && rec.width > 0
        ? Math.round(rec.width)
        : 120;
    const height =
      typeof rec.height === 'number' && Number.isFinite(rec.height) && rec.height > 0
        ? Math.round(rec.height)
        : 120;
    if (!id || !label || !SAFE_IMAGE_FILE_RE.test(file) || seenIds.has(id)) continue;
    seenIds.add(id);
    items.push({ id, label, file, width, height });
  }
  return items;
}

/** 驗證並正規化常用圖片庫索引 JSON */
export function parseImageLibraryJson(raw: unknown): ImageLibraryData {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('圖片庫格式錯誤：內容必須為 JSON 物件');
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.images)) {
    throw new Error('圖片庫格式錯誤：缺少 images 陣列');
  }
  return {
    version: 1,
    images: parseImageItemList(obj.images),
    backgrounds: parseImageItemList(obj.backgrounds),
  };
}

export function saveRecentImageLibrary(library: ImageLibraryData): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.setItem(
      IMAGE_LIBRARY_RECENT_KEY,
      JSON.stringify({ savedAt: Date.now(), library }),
    );
  } catch {
    // 忽略儲存區寫入失敗
  }
}

export function clearRecentImageLibrary(): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    sessionStorage.removeItem(IMAGE_LIBRARY_RECENT_KEY);
  } catch {
    // 忽略
  }
}

export function loadRecentImageLibrary(): ImageLibraryData | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(IMAGE_LIBRARY_RECENT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: unknown; library?: unknown };
    if (typeof parsed.savedAt !== 'number' || Date.now() - parsed.savedAt > RECENT_TTL_MS) {
      clearRecentImageLibrary();
      return null;
    }
    return parseImageLibraryJson(parsed.library);
  } catch {
    clearRecentImageLibrary();
    return null;
  }
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/** 按需讀取同源 ./images/index.json（首頁絕不呼叫，僅點開步驟 2 圖片選單時載入） */
export async function fetchImageLibrary(isAdminMode = false): Promise<ImageLibraryData> {
  if (isAdminMode) {
    const recent = loadRecentImageLibrary();
    if (recent) return recent;
  }
  try {
    const res = await fetchWithTimeout('./images/index.json', { cache: 'no-cache' }, 10000);
    if (!res.ok) return { version: 1, images: [], backgrounds: [] };
    const json: unknown = await res.json();
    return parseImageLibraryJson(json);
  } catch {
    return { version: 1, images: [], backgrounds: [] };
  }
}

/** 管理模式手動同步 GitHub 最新圖片庫索引（經 GAS doGet?target=images） */
export async function fetchAdminImageLibrary(): Promise<ImageLibraryData> {
  const endpoint = getCatalogPublishEndpoint();
  if (!endpoint) {
    throw new Error('尚未設定 GAS 發布網址');
  }
  const sep = endpoint.includes('?') ? '&' : '?';
  const res = await fetchWithTimeout(
    `${endpoint}${sep}target=images&t=${Date.now()}`,
    { method: 'GET', cache: 'no-store' },
    15000,
  );
  if (!res.ok) {
    throw new Error(`讀取線上圖庫失敗（HTTP ${res.status}）`);
  }
  const parsed = (await res.json()) as { ok?: boolean; error?: string; library?: unknown };
  if (!parsed.ok || !('library' in parsed)) {
    throw new Error(parsed.error || '請確認 GAS 已部署支援圖片庫的最新版本');
  }
  const library =
    parsed.library === null
      ? { version: 1 as const, images: [], backgrounds: [] }
      : parseImageLibraryJson(parsed.library);
  saveRecentImageLibrary(library);
  return library;
}

async function postImageActionToGas(
  body: Record<string, unknown>,
  bucket: ImageLibraryBucket = 'images',
): Promise<{ library: ImageLibraryData; item?: ImageLibraryItem }> {
  const endpoint = getCatalogPublishEndpoint();
  if (!endpoint) {
    throw new Error('尚未設定 GAS 發布網址');
  }
  let res: Response;
  try {
    res = await fetchWithTimeout(
      endpoint,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(body),
      },
      25000,
    );
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('圖片庫操作逾時（25 秒），請稍後重新同步確認結果');
    }
    throw err;
  }
  const text = await res.text();
  let parsed: { ok?: boolean; error?: string; library?: unknown; item?: unknown };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new Error(`GAS 回應格式異常（HTTP ${res.status}）`);
  }
  if (!res.ok || !parsed.ok || !parsed.library) {
    throw new Error(parsed.error || `圖庫操作失敗（HTTP ${res.status}）`);
  }
  const library = parseImageLibraryJson(parsed.library);
  saveRecentImageLibrary(library);
  const item =
    parsed.item && typeof parsed.item === 'object'
      ? library[bucket].find((x) => x.id === (parsed.item as { id?: string }).id)
      : undefined;
  return { library, ...(item ? { item } : {}) };
}

export async function uploadLibraryImageToGas(params: {
  label: string;
  ext: string;
  base64: string;
  width: number;
  height: number;
  dataUrl: string;
  bucket?: ImageLibraryBucket;
}): Promise<{ library: ImageLibraryData; item: ImageLibraryItem }> {
  const bucket: ImageLibraryBucket = params.bucket ?? 'images';
  const { library, item } = await postImageActionToGas(
    {
      mode: 'image-upload',
      bucket,
      label: params.label.trim() || (bucket === 'backgrounds' ? '內建背景' : '常用圖片'),
      ext: params.ext,
      base64: params.base64,
      width: Math.round(params.width),
      height: Math.round(params.height),
    },
    bucket,
  );
  if (!item) {
    throw new Error('上傳完成但未取得圖片項目資訊，請點同步按鈕重新整理');
  }
  registerRecentImagePreview(item.file, params.dataUrl);
  return { library, item };
}

export async function renameLibraryImageInGas(
  id: string,
  label: string,
  bucket: ImageLibraryBucket = 'images',
): Promise<ImageLibraryData> {
  const { library } = await postImageActionToGas(
    {
      mode: 'image-rename',
      bucket,
      id,
      label: label.trim(),
    },
    bucket,
  );
  return library;
}

export async function reorderLibraryImagesInGas(
  order: string[],
  bucket: ImageLibraryBucket = 'images',
): Promise<ImageLibraryData> {
  const { library } = await postImageActionToGas(
    {
      mode: 'image-reorder',
      bucket,
      order,
    },
    bucket,
  );
  return library;
}

export async function deleteLibraryImageInGas(
  id: string,
  bucket: ImageLibraryBucket = 'images',
): Promise<ImageLibraryData> {
  const { library } = await postImageActionToGas(
    {
      mode: 'image-delete',
      bucket,
      id,
    },
    bucket,
  );
  return library;
}
