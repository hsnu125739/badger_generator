import { useEffect, useState } from 'react';
import type { ImageAdjust, ImageRecolorMode } from '../types.ts';
import { hslToRgb, parseColor } from './badge.ts';
import { resolveImageUrl } from './imageLibrary.ts';

const MAX_FILTER_DIM = 1200; // 限制單邊最大像素，兼顧 300 DPI 與拖曳流暢度
const MAX_RESULT_CACHE = 60;
const MAX_SOURCE_CACHE = 20;

const resultCache = new Map<string, string>();
const inFlightCache = new Map<string, Promise<string>>();
const sourceImageCache = new Map<string, Promise<HTMLImageElement>>();
const transparencyCache = new Map<string, boolean>();
const transparencyInFlight = new Map<string, Promise<boolean>>();

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, Math.round(v)));
}

/** 判斷是否含有任何非預設的色彩／重新著色調整 */
export function hasImageAdjust(adjust?: ImageAdjust): boolean {
  if (!adjust) return false;
  if (adjust.brightness) return true;
  if (adjust.contrast) return true;
  if (adjust.saturation) return true;
  if (adjust.hue) return true;
  if (adjust.invert) return true;
  if ((adjust.recolorMode === 'solid' || adjust.recolorMode === 'tint') && adjust.recolorColor) {
    return true;
  }
  return false;
}

/** 正規化調整參數：清除預設值，若全為預設則回傳 undefined */
export function normalizeImageAdjust(raw?: ImageAdjust): ImageAdjust | undefined {
  if (!raw) return undefined;
  const next: ImageAdjust = {};
  if (typeof raw.brightness === 'number' && Number.isFinite(raw.brightness)) {
    const v = clampNum(raw.brightness, -100, 100);
    if (v !== 0) next.brightness = v;
  }
  if (typeof raw.contrast === 'number' && Number.isFinite(raw.contrast)) {
    const v = clampNum(raw.contrast, -100, 100);
    if (v !== 0) next.contrast = v;
  }
  if (typeof raw.saturation === 'number' && Number.isFinite(raw.saturation)) {
    const v = clampNum(raw.saturation, -100, 100);
    if (v !== 0) next.saturation = v;
  }
  if (typeof raw.hue === 'number' && Number.isFinite(raw.hue)) {
    const v = clampNum(raw.hue, -180, 180);
    if (v !== 0) next.hue = v;
  }
  if (raw.invert === true) {
    next.invert = true;
  }
  if (
    (raw.recolorMode === 'solid' || raw.recolorMode === 'tint') &&
    typeof raw.recolorColor === 'string' &&
    raw.recolorColor.trim() !== ''
  ) {
    next.recolorMode = raw.recolorMode;
    next.recolorColor = raw.recolorColor.trim();
  }
  return Object.keys(next).length > 0 ? next : undefined;
}

/** 供範本 JSON 邊界解析使用 */
export function parseImageAdjust(raw: unknown): ImageAdjust | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const obj = raw as Record<string, unknown>;
  const mode: ImageRecolorMode | undefined =
    obj.recolorMode === 'solid' || obj.recolorMode === 'tint' ? obj.recolorMode : undefined;
  return normalizeImageAdjust({
    brightness: typeof obj.brightness === 'number' ? obj.brightness : undefined,
    contrast: typeof obj.contrast === 'number' ? obj.contrast : undefined,
    saturation: typeof obj.saturation === 'number' ? obj.saturation : undefined,
    hue: typeof obj.hue === 'number' ? obj.hue : undefined,
    invert: obj.invert === true ? true : undefined,
    recolorMode: mode,
    recolorColor: typeof obj.recolorColor === 'string' ? obj.recolorColor : undefined,
  });
}

function getAdjustKey(adjust: ImageAdjust): string {
  return [
    adjust.brightness ?? 0,
    adjust.contrast ?? 0,
    adjust.saturation ?? 0,
    adjust.hue ?? 0,
    adjust.invert ? 1 : 0,
    adjust.recolorMode ?? 'none',
    adjust.recolorColor ?? '',
  ].join('|');
}

function cacheSet<K, V>(map: Map<K, V>, key: K, val: V, limit: number): void {
  if (map.has(key)) map.delete(key);
  map.set(key, val);
  if (map.size > limit) {
    const oldest = map.keys().next().value;
    if (oldest !== undefined) map.delete(oldest);
  }
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

/**
 * 統計核心像素的明度區間 [min, max] 並回傳中點 (min + max) / 2（0..1）
 * - 僅當圖片確實含全透明像素（alpha === 0）且提供寬高時，先排除緊貼透明區 1px 內的去背毛邊
 * - 取 5% ～ 95% 分位數避免零星雜點拉歪中點（實際轉換時全部非透明像素仍依公式映射）
 * - 核心全為極暗（maxBin <= 25）或極亮（minBin >= 230）時貼齊 0 / 1，讓單色黑／白 Logo 精準染成目標色
 */
function computeCoreLuminanceMidpoint(
  data: Uint8ClampedArray,
  width?: number,
  height?: number,
): number {
  const hist = new Uint32Array(256);
  const canCheckNeighbors =
    typeof width === 'number' &&
    typeof height === 'number' &&
    width > 0 &&
    height > 0 &&
    width * height * 4 === data.length;

  let hasTransparent = false;
  if (canCheckNeighbors) {
    for (let i = 3; i < data.length; i += 4) {
      if (data[i] === 0) {
        hasTransparent = true;
        break;
      }
    }
  }

  let total = 0;

  // 若確實含全透明像素，優先只統計距離透明邊緣 > 1px 的高不透明核心像素
  if (hasTransparent && width && height) {
    for (let y = 0; y < height; y++) {
      const yMin = y > 0 ? y - 1 : 0;
      const yMax = y < height - 1 ? y + 1 : height - 1;
      for (let x = 0; x < width; x++) {
        const idx = (y * width + x) * 4;
        if (data[idx + 3] < 200) continue;
        const xMin = x > 0 ? x - 1 : 0;
        const xMax = x < width - 1 ? x + 1 : width - 1;
        let touchesCutout = false;
        for (let ny = yMin; ny <= yMax && !touchesCutout; ny++) {
          const rowOff = ny * width;
          for (let nx = xMin; nx <= xMax; nx++) {
            if (data[(rowOff + nx) * 4 + 3] < 200) {
              touchesCutout = true;
              break;
            }
          }
        }
        if (touchesCutout) continue;
        const bin = clampByte(0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2]);
        hist[bin]++;
        total++;
      }
    }
  }

  // 無透明像素、或 1px 細線導致內縮後無像素時，依序退回全部核心／半透明／非透明像素
  if (total === 0) {
    const thresholds = [200, 32, 1];
    for (const minAlpha of thresholds) {
      hist.fill(0);
      total = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < minAlpha) continue;
        const bin = clampByte(0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]);
        hist[bin]++;
        total++;
      }
      if (total > 0) break;
    }
  }

  if (total === 0) return 0.5;

  const lowTarget = Math.max(1, Math.floor(total * 0.05) + 1);
  const highTarget = Math.max(lowTarget, Math.ceil(total * 0.95));

  let acc = 0;
  let minBin = 0;
  let maxBin = 255;
  let foundMin = false;
  for (let b = 0; b < 256; b++) {
    acc += hist[b];
    if (!foundMin && acc >= lowTarget) {
      minBin = b;
      foundMin = true;
    }
    if (acc >= highTarget) {
      maxBin = b;
      break;
    }
  }
  if (maxBin <= 25) return 0;
  if (minBin >= 230) return 1;
  return (minBin + maxBin) / (2 * 255);
}

function writeHslToPixel(data: Uint8ClampedArray, offset: number, h: number, s: number, l: number): void {
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((h / 60) % 2) - 1));
  const m = l - c / 2;
  let rr = 0;
  let gg = 0;
  let bb = 0;
  if (h < 60) {
    rr = c;
    gg = x;
  } else if (h < 120) {
    rr = x;
    gg = c;
  } else if (h < 180) {
    gg = c;
    bb = x;
  } else if (h < 240) {
    gg = x;
    bb = c;
  } else if (h < 300) {
    rr = x;
    bb = c;
  } else {
    rr = c;
    bb = x;
  }
  data[offset] = clampByte((rr + m) * 255);
  data[offset + 1] = clampByte((gg + m) * 255);
  data[offset + 2] = clampByte((bb + m) * 255);
}

/**
 * 純像素濾鏡管線（原地修改 RGBA 陣列，全瀏覽器一致且不依賴 ctx.filter）
 * 順序：亮度 → 對比 → 飽和度／色相 → 反相 → 重新著色（單色覆蓋／色調染色）
 */
export function applyImageAdjustToPixels(
  data: Uint8ClampedArray,
  adjust: ImageAdjust,
  width?: number,
  height?: number,
): void {
  const brightness = adjust.brightness ?? 0;
  const contrast = adjust.contrast ?? 0;
  const saturation = adjust.saturation ?? 0;
  const hue = adjust.hue ?? 0;
  const invert = adjust.invert === true;
  const recolorMode =
    (adjust.recolorMode === 'solid' || adjust.recolorMode === 'tint') && adjust.recolorColor
      ? adjust.recolorMode
      : 'none';

  const needPrePass =
    brightness !== 0 || contrast !== 0 || saturation !== 0 || hue !== 0 || invert || recolorMode === 'solid';
  const needHsl = saturation !== 0 || hue !== 0;
  const contrastFactor = contrast >= 0 ? 1 + (contrast / 100) * 2 : 1 + contrast / 100;

  let tr = 0;
  let tg = 0;
  let tb = 0;
  let th = 0;
  let ts = 0;
  let tx = 0;
  if (recolorMode !== 'none' && adjust.recolorColor) {
    const parsed = parseColor(adjust.recolorColor);
    th = ((parsed.h % 360) + 360) % 360;
    ts = parsed.s / 100;
    tx = parsed.l / 100;
    const rgb = hslToRgb(parsed.h, parsed.s, parsed.l);
    tr = rgb[0];
    tg = rgb[1];
    tb = rgb[2];
  }

  if (needPrePass) {
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue; // 完全透明像素直接略過

      let r = data[i];
      let g = data[i + 1];
      let b = data[i + 2];

      // 1. 亮度 (-100..100)：負值往黑縮放、正值平滑提亮至白
      if (brightness !== 0) {
        const bf = brightness / 100;
        if (bf < 0) {
          const k = 1 + bf;
          r *= k;
          g *= k;
          b *= k;
        } else {
          r += (255 - r) * bf;
          g += (255 - g) * bf;
          b += (255 - b) * bf;
        }
      }

      // 2. 對比 (-100..100)：以中間灰 128 為軸心縮放
      if (contrast !== 0) {
        r = (r - 128) * contrastFactor + 128;
        g = (g - 128) * contrastFactor + 128;
        b = (b - 128) * contrastFactor + 128;
      }

      r = r < 0 ? 0 : r > 255 ? 255 : r;
      g = g < 0 ? 0 : g > 255 ? 255 : g;
      b = b < 0 ? 0 : b > 255 ? 255 : b;

      // 3. 飽和度 (-100..100) 與色相旋轉 (-180..180)
      if (needHsl) {
        const rn = r / 255;
        const gn = g / 255;
        const bn = b / 255;
        const max = rn > gn ? (rn > bn ? rn : bn) : gn > bn ? gn : bn;
        const min = rn < gn ? (rn < bn ? rn : bn) : gn < bn ? gn : bn;
        const d = max - min;
        const l = (max + min) / 2;
        let h = 0;
        let s = 0;
        if (d !== 0) {
          s = d / (1 - Math.abs(2 * l - 1));
          if (max === rn) h = ((gn - bn) / d + (gn < bn ? 6 : 0)) * 60;
          else if (max === gn) h = ((bn - rn) / d + 2) * 60;
          else h = ((rn - gn) / d + 4) * 60;
        }

        if (hue !== 0) {
          h = (h + hue + 360) % 360;
        }
        if (saturation !== 0) {
          const sf = saturation / 100;
          s = sf < 0 ? s * (1 + sf) : s + (1 - s) * sf;
          if (s < 0) s = 0;
          else if (s > 1) s = 1;
        }

        writeHslToPixel(data, i, h, s, l);
        r = data[i];
        g = data[i + 1];
        b = data[i + 2];
      }

      // 4. 顏色反相
      if (invert) {
        r = 255 - r;
        g = 255 - g;
        b = 255 - b;
      }

      // 5a. 單色覆蓋（保留 alpha 通道）
      if (recolorMode === 'solid') {
        r = tr;
        g = tg;
        b = tb;
      }

      data[i] = clampByte(r);
      data[i + 1] = clampByte(g);
      data[i + 2] = clampByte(b);
    }
  }

  // 5b. 色調染色：以核心像素 5%～95% 區間中點 m 對應目標色明度 x，全部非透明像素依分段線性公式映射
  if (recolorMode === 'tint') {
    const mid = computeCoreLuminanceMidpoint(data, width, height);
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] === 0) continue;
      const lum = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
      let lOut: number;
      if (lum < mid) {
        lOut = tx * (lum / mid);
      } else if (lum > mid) {
        lOut = tx + (1 - tx) * ((lum - mid) / (1 - mid));
      } else {
        lOut = tx;
      }
      writeHslToPixel(data, i, th, ts, lOut);
    }
  }
}

function loadSourceImage(url: string): Promise<HTMLImageElement> {
  const cached = sourceImageCache.get(url);
  if (cached) return cached;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    if (/^https?:\/\//i.test(url)) img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (img.naturalWidth > 0 && img.naturalHeight > 0) {
        resolve(img);
      } else {
        reject(new Error('圖片尺寸無效'));
      }
    };
    img.onerror = () => reject(new Error('載入圖片失敗'));
    img.src = url;
  });
  cacheSet(sourceImageCache, url, promise, MAX_SOURCE_CACHE);
  promise.catch(() => {
    if (sourceImageCache.get(url) === promise) sourceImageCache.delete(url);
  });
  return promise;
}

/** 同步查詢已快取的濾鏡結果；無調整時直接回傳原 URL */
export function getCachedFilteredImageUrl(
  rawUrl: string | undefined,
  adjust?: ImageAdjust,
): string | undefined {
  const resolved = resolveImageUrl(rawUrl);
  if (!resolved || !hasImageAdjust(adjust)) return resolved;
  const key = `${resolved}::${getAdjustKey(adjust!)}`;
  return resultCache.get(key);
}

/** 確保圖片套用濾鏡並寫入快取（供 React hook 與 Step 3 列印／PDF 匯出前預載共用） */
export async function ensureFilteredImageUrl(
  rawUrl: string | undefined,
  adjust?: ImageAdjust,
): Promise<string | undefined> {
  const resolved = resolveImageUrl(rawUrl);
  if (!resolved || !hasImageAdjust(adjust)) return resolved;
  if (typeof document === 'undefined') return resolved;

  const key = `${resolved}::${getAdjustKey(adjust!)}`;
  const cached = resultCache.get(key);
  if (cached) return cached;

  const inflight = inFlightCache.get(key);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const img = await loadSourceImage(resolved);
      const srcW = img.naturalWidth;
      const srcH = img.naturalHeight;
      const scale = Math.min(1, MAX_FILTER_DIM / Math.max(srcW, srcH));
      const w = Math.max(1, Math.round(srcW * scale));
      const h = Math.max(1, Math.round(srcH * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return resolved;

      ctx.drawImage(img, 0, 0, w, h);
      const imageData = ctx.getImageData(0, 0, w, h);
      applyImageAdjustToPixels(imageData.data, adjust!, w, h);
      ctx.putImageData(imageData, 0, 0);

      const outUrl = canvas.toDataURL('image/png');
      cacheSet(resultCache, key, outUrl, MAX_RESULT_CACHE);
      return outUrl;
    } catch {
      // 跨域無 CORS 或解碼失敗時回退原圖，避免破圖
      return resolved;
    } finally {
      inFlightCache.delete(key);
    }
  })();

  inFlightCache.set(key, task);
  return task;
}

/** React hook：同步回傳快取濾鏡結果，未命中時非同步計算並保留上一張畫面避免拖曳閃爍 */
export function useFilteredImageUrl(
  rawUrl: string | undefined,
  adjust?: ImageAdjust,
): string | undefined {
  const resolved = resolveImageUrl(rawUrl);
  const active = Boolean(resolved && hasImageAdjust(adjust));
  const adjustKey = active && adjust ? getAdjustKey(adjust) : '';
  const cacheKey = active && resolved ? `${resolved}::${adjustKey}` : '';
  const syncHit = cacheKey ? resultCache.get(cacheKey) : undefined;

  const [rendered, setRendered] = useState<{ src: string; url: string } | null>(null);

  useEffect(() => {
    if (!active || !resolved || syncHit) return;
    let mounted = true;
    void ensureFilteredImageUrl(rawUrl, adjust).then((out) => {
      if (mounted && out) {
        setRendered({ src: resolved, url: out });
      }
    });
    return () => {
      mounted = false;
    };
    // adjustKey 已完整編碼所有調整欄位，避免物件參照變動造成重複觸發
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, resolved, cacheKey, syncHit]);

  if (!resolved) return undefined;
  if (!active) return resolved;
  if (syncHit) return syncHit;
  if (rendered && rendered.src === resolved) return rendered.url;
  return resolved;
}

function isDefinitelyOpaqueUrl(url: string): boolean {
  return /^data:image\/jpe?g\b/i.test(url) || /\.jpe?g(\?|#|$)/i.test(url);
}

/** 偵測圖片是否含有透明像素（alpha < 250），供介面決定是否顯示「單色覆蓋」 */
export async function detectImageHasTransparency(rawUrl: string | undefined): Promise<boolean> {
  const resolved = resolveImageUrl(rawUrl);
  if (!resolved || isDefinitelyOpaqueUrl(resolved)) return false;
  if (typeof document === 'undefined') return false;

  const cached = transparencyCache.get(resolved);
  if (cached !== undefined) return cached;

  const inflight = transparencyInFlight.get(resolved);
  if (inflight) return inflight;

  const task = (async () => {
    try {
      const img = await loadSourceImage(resolved);
      const scale = Math.min(1, 512 / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return false;
      ctx.drawImage(img, 0, 0, w, h);
      const { data } = ctx.getImageData(0, 0, w, h);
      let hasTransparent = false;
      for (let i = 3; i < data.length; i += 4) {
        if (data[i] < 250) {
          hasTransparent = true;
          break;
        }
      }
      cacheSet(transparencyCache, resolved, hasTransparent, MAX_RESULT_CACHE);
      return hasTransparent;
    } catch {
      return false;
    } finally {
      transparencyInFlight.delete(resolved);
    }
  })();

  transparencyInFlight.set(resolved, task);
  return task;
}

/** React hook：按需偵測圖片是否含透明像素（傳入 undefined 時不執行掃描） */
export function useImageHasTransparency(rawUrl: string | undefined): boolean {
  const resolved = resolveImageUrl(rawUrl);
  const syncHit =
    !resolved || isDefinitelyOpaqueUrl(resolved) ? false : transparencyCache.get(resolved);
  const [detected, setDetected] = useState<{ src: string; value: boolean } | null>(null);

  useEffect(() => {
    if (!resolved || syncHit !== undefined) return;
    let mounted = true;
    void detectImageHasTransparency(rawUrl).then((value) => {
      if (mounted) setDetected({ src: resolved, value });
    });
    return () => {
      mounted = false;
    };
  }, [rawUrl, resolved, syncHit]);

  if (syncHit !== undefined) return syncHit;
  if (detected && resolved && detected.src === resolved) return detected.value;
  return false;
}
