import { useState, useRef, useEffect, useMemo } from 'react';
import {
  Download,
  Printer,
  Settings,
  Loader2,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  AlertTriangle,
} from 'lucide-react';
import type { jsPDF as JsPdfType } from 'jspdf';
import type html2canvasType from 'html2canvas';
import type { AppState, CropMarkMode, Orientation, PageSizeKey } from '../types.ts';
import type { UpdateStateFn } from '../App.tsx';
import BadgeSurface from './BadgeSurface.tsx';
import NumberInput from './NumberInput.tsx';
import {
  PAGE_SIZES,
  SCALE,
  calculatePrintLayout,
  getCropMarkSegments,
  sanitizePdfFilename,
  type CropMarkSegment,
} from '../utils/badge.ts';
import { EXTENDED_FONT_OPTIONS, ensureFontsLoaded } from '../utils/fonts.ts';
import { resolveImageUrl } from '../utils/imageLibrary.ts';
import { ensureFilteredImageUrl } from '../utils/imageFilter.ts';

interface Props {
  state: AppState;
  updateState: UpdateStateFn;
}

interface BadgeItem {
  data: Record<string, string>;
  isBlank: boolean;
}

const hasOwn = (obj: Record<string, string>, key: string) =>
  Object.prototype.hasOwnProperty.call(obj, key);

const IMAGE_LOAD_TIMEOUT_MS = 8000;

const stripFontQuotes = (name: string) => name.trim().replace(/^(['"])(.*)\1$/, '$2').trim();

const extractPrimaryFontFamily = (fontFamily: string) => {
  const first = fontFamily.match(/(?:'[^']*'|"[^"]*"|[^,])+/);
  return first ? stripFontQuotes(first[0]) : '';
};

const KNOWN_FONT_OPTION_VALUES = new Set(EXTENDED_FONT_OPTIONS.map((f) => f.value));
const KNOWN_FONT_FAMILIES = new Set<string>([
  'sans-serif',
  'serif',
  'monospace',
  'cursive',
  'fantasy',
  'system-ui',
  'ui-sans-serif',
  'ui-serif',
  'ui-monospace',
  'arial',
  'helvetica',
  'times new roman',
  'georgia',
  'verdana',
  'courier new',
  'segoe ui',
  'mingliu',
  'heiti tc',
  'hiragino sans',
  'yu gothic',
  'meiryo',
  'malgun gothic',
]);
for (const opt of EXTENDED_FONT_OPTIONS) {
  const tokens = opt.value.match(/(?:'[^']*'|"[^"]*"|[^,])+/g) ?? [];
  for (const token of tokens) {
    const family = stripFontQuotes(token).toLowerCase();
    if (family) KNOWN_FONT_FAMILIES.add(family);
  }
}

async function withTimeout(promise: Promise<unknown>, ms: number): Promise<void> {
  let timer = 0;
  try {
    await Promise.race([
      promise,
      new Promise<void>((resolve) => {
        timer = window.setTimeout(resolve, ms);
      }),
    ]);
  } finally {
    window.clearTimeout(timer);
  }
}

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

async function waitForImages(
  container: HTMLElement,
  timeoutMs = IMAGE_LOAD_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) return;
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (signal?.aborted) {
            resolve();
            return;
          }
          let done = false;
          let timer = 0;
          const finish = () => {
            if (done) return;
            done = true;
            window.clearTimeout(timer);
            img.removeEventListener('load', onLoad);
            img.removeEventListener('error', finish);
            signal?.removeEventListener('abort', finish);
            resolve();
          };
          const onLoad = () => {
            if (img.naturalWidth > 0 && typeof img.decode === 'function') {
              img.decode().then(finish, finish);
            } else {
              finish();
            }
          };
          timer = window.setTimeout(finish, timeoutMs);
          signal?.addEventListener('abort', finish, { once: true });
          // img.complete 涵蓋已載入成功與已載入失敗（naturalWidth === 0），避免重用 DOM 時永久等待
          if (img.complete) {
            onLoad();
          } else {
            img.addEventListener('load', onLoad, { once: true });
            img.addEventListener('error', finish, { once: true });
          }
        }),
    ),
  );
}

function preloadBackgroundImage(
  url: string | null,
  timeoutMs = IMAGE_LOAD_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<void> {
  const resolved = resolveImageUrl(url ?? undefined);
  if (!resolved || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;
    let timer = 0;
    const finish = () => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      img.onload = null;
      img.onerror = null;
      signal?.removeEventListener('abort', onAbort);
      resolve();
    };
    const onAbort = () => {
      img.src = '';
      finish();
    };
    img.crossOrigin = 'anonymous';
    timer = window.setTimeout(finish, timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    img.onload = () => {
      if (img.naturalWidth > 0 && typeof img.decode === 'function') {
        img.decode().then(finish, finish);
      } else {
        finish();
      }
    };
    img.onerror = finish;
    img.src = resolved;
  });
}

async function preloadAdjustedAssets(
  badgeConfig: AppState['badgeConfig'],
  timeoutMs = IMAGE_LOAD_TIMEOUT_MS,
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) return;
  const tasks: Promise<unknown>[] = [];
  if (badgeConfig.backgroundImage) {
    tasks.push(
      ensureFilteredImageUrl(
        badgeConfig.backgroundImage,
        badgeConfig.bgPattern ? undefined : badgeConfig.bgImageAdjust,
      ).then((url) => preloadBackgroundImage(url ?? null, timeoutMs, signal)),
    );
  }
  for (const el of badgeConfig.elements) {
    if (el.type === 'image' && el.imageUrl && el.imageAdjust) {
      tasks.push(ensureFilteredImageUrl(el.imageUrl, el.imageAdjust));
    }
  }
  if (tasks.length > 0) {
    await withTimeout(Promise.all(tasks), timeoutMs);
  }
}

/** 依不重疊線段繪製裁切標記（支援預覽與原生列印） */
function CropMarkOverlay({
  segments,
  unitScale,
  unit,
}: {
  segments: CropMarkSegment[];
  unitScale: number;
  unit: 'px' | 'mm';
}) {
  const stroke = '0.6px solid #64748b';
  return (
    <>
      {segments.map((seg, i) => {
        const isHoriz = Math.abs(seg.y1 - seg.y2) < 1e-6;
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              pointerEvents: 'none',
              left: `${Math.min(seg.x1, seg.x2) * unitScale}${unit}`,
              top: `${Math.min(seg.y1, seg.y2) * unitScale}${unit}`,
              width: isHoriz ? `${Math.abs(seg.x2 - seg.x1) * unitScale}${unit}` : 0,
              height: isHoriz ? 0 : `${Math.abs(seg.y2 - seg.y1) * unitScale}${unit}`,
              borderTop: isHoriz ? stroke : undefined,
              borderLeft: isHoriz ? undefined : stroke,
            }}
          />
        );
      })}
    </>
  );
}

/** 繪製整頁 vector 裁切標記到 jsPDF 頁面（避免畫進相鄰名牌） */
function drawPdfPageCropMarks(
  pdf: JsPdfType,
  mode: CropMarkMode,
  count: number,
  cols: number,
  offsetX: number,
  offsetY: number,
  badgeWidth: number,
  badgeHeight: number,
  spacingX: number,
  spacingY: number,
  pageWidth?: number,
  pageHeight?: number,
) {
  if (mode === 'none' || count <= 0) return;
  pdf.setDrawColor(140, 140, 140);
  pdf.setLineWidth(0.2);

  if (mode === 'dashed') {
    pdf.setLineDashPattern([2, 1.5], 0);
    for (let i = 0; i < count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      pdf.rect(
        offsetX + col * (badgeWidth + spacingX),
        offsetY + row * (badgeHeight + spacingY),
        badgeWidth,
        badgeHeight,
      );
    }
    pdf.setLineDashPattern([], 0);
    return;
  }

  const segments = getCropMarkSegments(
    count,
    cols,
    offsetX,
    offsetY,
    badgeWidth,
    badgeHeight,
    spacingX,
    spacingY,
    undefined,
    undefined,
    pageWidth,
    pageHeight,
  );
  for (const s of segments) {
    pdf.line(s.x1, s.y1, s.x2, s.y2);
  }
}

export default function Step3({ state, updateState }: Props) {
  const { badgeConfig, printConfig, excelData, selectedRowIndices, excludedColumns, columns } = state;
  const [isGenerating, setIsGenerating] = useState(false);
  const [isPreparingPrint, setIsPreparingPrint] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(0);
  const [captureItem, setCaptureItem] = useState<BadgeItem | null>(null);
  const [previewPxPerMm, setPreviewPxPerMm] = useState(2);

  const previewViewportRef = useRef<HTMLDivElement>(null);
  const captureRef = useRef<HTMLDivElement>(null);
  const printOnlyRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);
  const captureResolveRef = useRef<(() => void) | null>(null);

  const layout = calculatePrintLayout(badgeConfig.width, badgeConfig.height, printConfig);

  // 依預覽視窗自動計算紙張顯示比例，確保手機、橫式與 A3 皆完整可見不溢出
  useEffect(() => {
    const el = previewViewportRef.current;
    if (!el) return;
    const updateScale = () => {
      const availW = Math.max(120, el.clientWidth - 32);
      const availH = Math.max(120, el.clientHeight - 32);
      const fit = Math.min(availW / layout.pageWidth, availH / layout.pageHeight, 2.6);
      setPreviewPxPerMm(Math.max(0.5, fit));
    };
    updateScale();
    const ro = new ResizeObserver(updateScale);
    ro.observe(el);
    return () => ro.disconnect();
  }, [layout.pageWidth, layout.pageHeight]);

  const allBadgesData = useMemo<BadgeItem[]>(() => {
    const excludedSet = new Set(excludedColumns);
    const hasExcluded = excludedSet.size > 0;
    const selectedRows =
      selectedRowIndices.length > 0
        ? selectedRowIndices
            .map((i) => excelData[i])
            .filter((r): r is Record<string, string> => r !== undefined)
            .map((row) => {
              if (!hasExcluded) return row;
              // 移除步驟 1 已停用欄位，確保不會被預覽、列印或匯出
              const filtered: Record<string, string> = Object.create(null);
              for (const key of Object.keys(row)) {
                if (!excludedSet.has(key)) filtered[key] = row[key];
              }
              return filtered;
            })
        : [];
    const blankCount = printConfig.extraBlankBadges ?? 0;
    return [
      ...selectedRows.map((data) => ({ data, isBlank: false })),
      ...Array.from({ length: blankCount }, () => ({ data: {}, isBlank: true })),
    ];
  }, [excelData, selectedRowIndices, excludedColumns, printConfig.extraBlankBadges]);

  const totalBadges = allBadgesData.length;
  const totalPages =
    layout.fitsOnPage && layout.badgesPerPage > 0
      ? Math.ceil(totalBadges / layout.badgesPerPage)
      : 0;
  const safeCurrentPage = Math.min(currentPage, Math.max(0, totalPages - 1));

  // 多頁變少頁時同步收斂頁碼，避免之後放大頁數跳回舊頁或出現空白頁
  useEffect(() => {
    if (currentPage !== safeCurrentPage) {
      setCurrentPage(safeCurrentPage);
    }
  }, [currentPage, safeCurrentPage]);

  const missingColumns = useMemo(() => {
    if (excelData.length === 0) return [];
    const validCols = new Set(columns);
    const excludedSet = new Set(excludedColumns);
    const missing = new Set<string>();
    for (const el of badgeConfig.elements) {
      if (el.type !== 'data') continue;
      if (excludedSet.has(el.content) || !validCols.has(el.content)) {
        missing.add(el.content || '（未指定欄位）');
      }
    }
    return Array.from(missing);
  }, [excelData.length, columns, excludedColumns, badgeConfig.elements]);

  const missingLocalFonts = useMemo(() => {
    const loadedFamilies = new Set<string>();
    if (typeof document !== 'undefined' && document.fonts) {
      for (const ff of document.fonts) {
        if (ff.status === 'loaded') {
          loadedFamilies.add(stripFontQuotes(ff.family).toLowerCase());
        }
      }
    }
    const missing = new Set<string>();
    for (const el of badgeConfig.elements) {
      if (el.type !== 'text' && el.type !== 'data') continue;
      if (!el.fontFamily || KNOWN_FONT_OPTION_VALUES.has(el.fontFamily)) continue;
      const primary = extractPrimaryFontFamily(el.fontFamily);
      if (!primary) continue;
      const key = primary.toLowerCase();
      if (!KNOWN_FONT_FAMILIES.has(key) && !loadedFamilies.has(key)) {
        missing.add(primary);
      }
    }
    return Array.from(missing);
  }, [badgeConfig.elements]);

  const pageBadges = useMemo(() => {
    if (!layout.fitsOnPage || layout.badgesPerPage === 0) return [];
    const start = safeCurrentPage * layout.badgesPerPage;
    return allBadgesData.slice(start, start + layout.badgesPerPage);
  }, [allBadgesData, layout.fitsOnPage, layout.badgesPerPage, safeCurrentPage]);

  const allPages = useMemo(() => {
    if (!layout.fitsOnPage || layout.badgesPerPage === 0) return [];
    const pages: BadgeItem[][] = [];
    for (let i = 0; i < totalBadges; i += layout.badgesPerPage) {
      pages.push(allBadgesData.slice(i, i + layout.badgesPerPage));
    }
    return pages;
  }, [allBadgesData, layout.fitsOnPage, layout.badgesPerPage, totalBadges]);

  // 當 React 完成單張 captureItem 的 render 時喚醒 generator
  useEffect(() => {
    if (captureItem && captureResolveRef.current) {
      const resolve = captureResolveRef.current;
      captureResolveRef.current = null;
      resolve();
    }
  }, [captureItem]);

  // 卸載時取消進行中的 PDF 生成並釋放等待中的 Promise
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      cancelRef.current = true;
      abortRef.current?.abort();
      if (captureResolveRef.current) {
        const resolve = captureResolveRef.current;
        captureResolveRef.current = null;
        resolve();
      }
    };
  }, []);

  // 動態注入頂層 @page 尺寸以支援原生向量列印（避免巢狀在 @media print 內導致舊版 Safari 失效）
  useEffect(() => {
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-badge-print-page', 'true');
    styleEl.textContent = `@page { size: ${layout.pageWidth}mm ${layout.pageHeight}mm; margin: 0; }`;
    document.head.appendChild(styleEl);
    return () => {
      document.head.removeChild(styleEl);
    };
  }, [layout.pageWidth, layout.pageHeight]);

  const canExport = layout.fitsOnPage && totalBadges > 0;

  // 列印／匯出前主動載入所有使用到的字型與實際文字分片（含批次名單字元與本機上傳字型）
  const prepareFontsForOutput = async () => {
    const textElements = badgeConfig.elements.filter((el) => el.type === 'text' || el.type === 'data');
    if (textElements.length === 0) return;
    await ensureFontsLoaded(textElements.map((el) => el.fontFamily));
    if (typeof document === 'undefined' || !document.fonts?.load) return;

    const buckets = new Map<string, { family: string; weight: string; chars: Set<string> }>();
    const addText = (chars: Set<string>, text: string) => {
      for (const ch of text) chars.add(ch);
    };

    for (const el of textElements) {
      if (!el.fontFamily) continue;
      const weight = el.fontWeight || '400';
      const key = `${weight}\0${el.fontFamily}`;
      let bucket = buckets.get(key);
      if (!bucket) {
        bucket = { family: el.fontFamily, weight, chars: new Set<string>() };
        buckets.set(key, bucket);
      }
      if (el.type === 'text') {
        addText(bucket.chars, el.content);
      } else {
        for (const item of allBadgesData) {
          if (!item.isBlank && hasOwn(item.data, el.content)) {
            addText(bucket.chars, item.data[el.content]);
          }
        }
      }
    }

    const loads: Promise<unknown>[] = [];
    for (const { family, weight, chars } of buckets.values()) {
      if (chars.size === 0) continue;
      loads.push(document.fonts.load(`${weight} 16px ${family}`, Array.from(chars).join('')).catch(() => []));
    }

    if (loads.length > 0) {
      await withTimeout(Promise.all(loads), 5000);
    }
    if (document.fonts.ready) {
      await withTimeout(document.fonts.ready, 3000);
    }
  };

  const renderSingleBadgeToCanvas = async (
    item: BadgeItem,
    h2c: typeof html2canvasType,
    signal: AbortSignal,
  ): Promise<HTMLCanvasElement | null> => {
    if (cancelRef.current || !mountedRef.current) return null;
    await new Promise<void>((resolve) => {
      captureResolveRef.current = resolve;
      setCaptureItem(item);
    });
    if (cancelRef.current || !mountedRef.current) return null;
    await nextFrame();
    if (cancelRef.current || !mountedRef.current) return null;
    const container = captureRef.current;
    if (!container || !container.firstElementChild) {
      throw new Error('無法取得名牌渲染容器');
    }
    await waitForImages(container, IMAGE_LOAD_TIMEOUT_MS, signal);
    if (cancelRef.current || !mountedRef.current) return null;
    const targetEl = container.firstElementChild as HTMLElement;
    const rect = targetEl.getBoundingClientRect();
    // 以實際寬高與邏輯寬高取小並對齊 0.5px，避免 CR80 等非整數 px 名牌因 html2canvas ceil 補出白邊
    const captureScale = 2;
    const exactWidth = Math.floor(Math.min(rect.width, badgeConfig.width * SCALE) * captureScale) / captureScale;
    const exactHeight = Math.floor(Math.min(rect.height, badgeConfig.height * SCALE) * captureScale) / captureScale;
    return h2c(targetEl, {
      scale: captureScale,
      width: exactWidth,
      height: exactHeight,
      useCORS: true,
      logging: false,
      backgroundColor: null,
      // 排除預先掛載全部名牌的 .print-only，避免大批次 O(N^2) 深克隆 DOM
      ignoreElements: (el) => el.classList?.contains('print-only'),
    });
  };

  const pdfPrefetchedRef = useRef(false);
  const prefetchPdfDeps = () => {
    if (pdfPrefetchedRef.current) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;
    pdfPrefetchedRef.current = true;
    void import('jspdf');
    void import('html2canvas');
  };

  const generatePDF = async () => {
    if (!canExport || isGenerating || isPreparingPrint) return;
    setIsGenerating(true);
    setProgress(0);
    setErrorMsg(null);
    cancelRef.current = false;
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // 按需動態載入 jsPDF 與 html2canvas，大幅縮小首屏 bundle
      const [{ jsPDF }, { default: html2canvas }] = await Promise.all([
        import('jspdf'),
        import('html2canvas'),
      ]);
      await prepareFontsForOutput();
      await preloadAdjustedAssets(badgeConfig, IMAGE_LOAD_TIMEOUT_MS, controller.signal);
      if (cancelRef.current || !mountedRef.current) return;

      const baseSize = PAGE_SIZES[printConfig.pageSize];
      const pdf = new jsPDF({
        orientation: printConfig.orientation,
        unit: 'mm',
        format: [baseSize.width, baseSize.height],
      });

      for (let i = 0; i < totalBadges; i++) {
        if (cancelRef.current || !mountedRef.current) break;

        const indexOnPage = i % layout.badgesPerPage;
        const col = indexOnPage % layout.cols;
        const row = Math.floor(indexOnPage / layout.cols);
        const x = layout.offsetX + col * (badgeConfig.width + printConfig.spacingX);
        const y = layout.offsetY + row * (badgeConfig.height + printConfig.spacingY);

        if (i > 0 && indexOnPage === 0) {
          pdf.addPage([baseSize.width, baseSize.height], printConfig.orientation);
        }

        const canvas = await renderSingleBadgeToCanvas(allBadgesData[i], html2canvas, controller.signal);
        if (!canvas) break;
        if (cancelRef.current || !mountedRef.current) {
          canvas.width = 0;
          canvas.height = 0;
          break;
        }
        let imgData: string;
        try {
          imgData = canvas.toDataURL('image/png');
        } finally {
          // 立即釋放 canvas 記憶體，避免大批次匯出觸發 Safari/iOS OOM
          canvas.width = 0;
          canvas.height = 0;
        }
        // 啟用無損 FAST 壓縮，避免大批次 PDF 膨脹成數十 MB 原始 RGB
        pdf.addImage(imgData, 'PNG', x, y, badgeConfig.width, badgeConfig.height, undefined, 'FAST');

        const isPageEnd = indexOnPage === layout.badgesPerPage - 1 || i === totalBadges - 1;
        if (isPageEnd) {
          drawPdfPageCropMarks(
            pdf,
            printConfig.cropMarks,
            indexOnPage + 1,
            layout.cols,
            layout.offsetX,
            layout.offsetY,
            badgeConfig.width,
            badgeConfig.height,
            printConfig.spacingX,
            printConfig.spacingY,
            layout.pageWidth,
            layout.pageHeight,
          );
        }

        if (mountedRef.current && !cancelRef.current) {
          setProgress(Math.round(((i + 1) / totalBadges) * 100));
        }
      }

      if (!cancelRef.current && mountedRef.current) {
        pdf.save(sanitizePdfFilename(printConfig.outputFilename));
      }
    } catch (error) {
      console.error('Error generating PDF:', error);
      if (mountedRef.current && !cancelRef.current) {
        setErrorMsg(
          `生成 PDF 時發生錯誤：${error instanceof Error ? error.message : '未知錯誤'}。建議改用「瀏覽器向量列印」輸出。`,
        );
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (mountedRef.current) {
        setCaptureItem(null);
        setIsGenerating(false);
        setProgress(0);
      }
    }
  };

  const handlePrint = async () => {
    if (!canExport || isGenerating || isPreparingPrint) return;
    setIsPreparingPrint(true);
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      await prepareFontsForOutput();
      if (!mountedRef.current || controller.signal.aborted) return;
      await Promise.all([
        preloadAdjustedAssets(badgeConfig, IMAGE_LOAD_TIMEOUT_MS, controller.signal),
        printOnlyRef.current
          ? waitForImages(printOnlyRef.current, IMAGE_LOAD_TIMEOUT_MS, controller.signal)
          : Promise.resolve(),
      ]);
      if (!mountedRef.current || controller.signal.aborted) return;
      // 等待兩幀讓字型與圖片載入後的 ElementContent shrink 量測完成
      await nextFrame();
      if (mountedRef.current && !controller.signal.aborted) {
        window.print();
      }
    } finally {
      if (abortRef.current === controller) abortRef.current = null;
      if (mountedRef.current) {
        setIsPreparingPrint(false);
      }
    }
  };

  const updatePrint = (patch: Partial<AppState['printConfig']>) => {
    updateState((prev) => ({ printConfig: { ...prev.printConfig, ...patch } }));
  };

  const dataBadgeCount = Math.max(0, totalBadges - (printConfig.extraBlankBadges ?? 0));

  return (
    <>
      {/* 螢幕操作介面（列印時隱藏） */}
      <div className="no-print flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* 單張按需渲染的離屏容器（不可用 opacity-0，避免 html2canvas 抓到透明圖） */}
        <div
          ref={captureRef}
          aria-hidden="true"
          className="badge-capture-root"
          style={{
            position: 'fixed',
            left: '-10000px',
            top: 0,
            pointerEvents: 'none',
            zIndex: -1,
            color: '#0f172a',
            backgroundColor: '#ffffff',
          }}
        >
          {captureItem && (
            <BadgeSurface
              badgeConfig={badgeConfig}
              data={captureItem.data}
              isBlank={captureItem.isBlank}
            />
          )}
        </div>

        {/* 左側／上方：預覽區 */}
        <div className="flex-1 min-h-0 min-w-0 flex flex-col overflow-hidden">
          {/* 精簡摘要與翻頁列 */}
          <div className="bg-white border-b border-slate-200 px-3 sm:px-4 py-2 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
            <div className="text-slate-600 tabular-nums">
              <strong className="text-slate-900">{totalBadges}</strong> 張名牌
              <span className="text-slate-400 mx-1">·</span>
              {dataBadgeCount} 資料
              {(printConfig.extraBlankBadges ?? 0) > 0 && ` + ${printConfig.extraBlankBadges} 空白`}
              {layout.fitsOnPage ? (
                <>
                  <span className="text-slate-400 mx-1">·</span>
                  每頁 {layout.cols}×{layout.rows} = {layout.badgesPerPage} 張
                  <span className="text-slate-400 mx-1">·</span>
                  {printConfig.pageSize} {printConfig.orientation === 'landscape' ? '橫式' : '直式'}
                  <span className="hidden sm:inline text-slate-400">
                    （{layout.pageWidth}×{layout.pageHeight} mm）
                  </span>
                </>
              ) : (
                <span className="text-red-600 font-medium ml-1.5">無法放入紙張</span>
              )}
            </div>

            {totalPages > 1 && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.max(0, safeCurrentPage - 1))}
                  disabled={safeCurrentPage === 0}
                  className="p-1 rounded border border-slate-300 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  aria-label="上一頁"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="tabular-nums font-medium text-slate-700 min-w-[7ch] text-center">
                  第 {safeCurrentPage + 1} / {totalPages} 頁
                </span>
                <button
                  type="button"
                  onClick={() => setCurrentPage(Math.min(totalPages - 1, safeCurrentPage + 1))}
                  disabled={safeCurrentPage >= totalPages - 1}
                  className="p-1 rounded border border-slate-300 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  aria-label="下一頁"
                >
                  <ChevronRight size={14} />
                </button>
              </div>
            )}
          </div>

          {/* 警告列 */}
          {(!layout.fitsOnPage ||
            totalBadges === 0 ||
            errorMsg ||
            missingColumns.length > 0 ||
            missingLocalFonts.length > 0) && (
            <div className="px-4 pt-3 space-y-2 canvas-workspace shrink-0">
              {!layout.fitsOnPage && (
                <div role="alert" className="max-w-xl mx-auto flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 px-3.5 py-2.5 rounded-lg text-xs">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  <span>
                    可用範圍（{Math.round(layout.availableWidth * 10) / 10} ×{' '}
                    {Math.round(layout.availableHeight * 10) / 10} mm）小於名牌尺寸（
                    {badgeConfig.width} × {badgeConfig.height} mm），請縮小名牌、調小邊界、改用更大紙張或切換橫式。
                  </span>
                </div>
              )}

              {totalBadges === 0 && (
                <div role="alert" className="max-w-xl mx-auto flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-800 px-3.5 py-2.5 rounded-lg text-xs">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  <span>
                    目前沒有待輸出的名牌，請返回步驟 1 匯入／勾選資料，或在右側增加「額外空白名牌」。
                  </span>
                </div>
              )}

              {missingColumns.length > 0 && (
                <div role="status" className="max-w-xl mx-auto flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-800 px-3.5 py-2.5 rounded-lg text-xs">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  <span>
                    以下欄位未對應或已於步驟 1 停用，印出時將留空：{missingColumns.join('、')}
                  </span>
                </div>
              )}

              {missingLocalFonts.length > 0 && (
                <div role="status" className="max-w-xl mx-auto flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-800 px-3.5 py-2.5 rounded-lg text-xs">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                  <span>
                    偵測到本機字型（{missingLocalFonts.join('、')}）未載入，輸出將退回系統字型；如需保留請回步驟 2 重新上傳。
                  </span>
                </div>
              )}

              {errorMsg && (
                <div role="alert" className="max-w-xl mx-auto bg-red-50 border border-red-200 text-red-700 px-3.5 py-2.5 rounded-lg text-xs">
                  {errorMsg}
                </div>
              )}
            </div>
          )}

          {/* 自適應縮放紙張預覽 */}
          <div
            ref={previewViewportRef}
            className="flex-1 min-h-0 overflow-hidden canvas-workspace flex items-center justify-center p-4"
          >
            <div
              className="bg-white relative shrink-0 overflow-hidden shadow-[0_10px_35px_-10px_rgba(15,23,42,0.22)] ring-1 ring-slate-900/5"
              style={{
                width: `${layout.pageWidth * previewPxPerMm}px`,
                height: `${layout.pageHeight * previewPxPerMm}px`,
              }}
            >
              {/* 邊界虛線框 */}
              <div
                className="absolute border border-indigo-200 border-dashed pointer-events-none"
                style={{
                  top: `${printConfig.marginTop * previewPxPerMm}px`,
                  bottom: `${printConfig.marginBottom * previewPxPerMm}px`,
                  left: `${printConfig.marginLeft * previewPxPerMm}px`,
                  right: `${printConfig.marginRight * previewPxPerMm}px`,
                }}
              />

              {pageBadges.map((item, idx) => {
                const col = idx % layout.cols;
                const row = Math.floor(idx / layout.cols);
                const xMm = layout.offsetX + col * (badgeConfig.width + printConfig.spacingX);
                const yMm = layout.offsetY + row * (badgeConfig.height + printConfig.spacingY);

                return (
                  <div
                    key={idx}
                    className="absolute overflow-hidden"
                    style={{
                      left: `${xMm * previewPxPerMm}px`,
                      top: `${yMm * previewPxPerMm}px`,
                      width: `${badgeConfig.width * previewPxPerMm}px`,
                      height: `${badgeConfig.height * previewPxPerMm}px`,
                      outline:
                        printConfig.cropMarks === 'dashed'
                          ? '1px dashed #64748b'
                          : '1px solid #e2e8f0',
                      outlineOffset: '-0.5px',
                    }}
                  >
                    <div
                      style={{
                        transform: `scale(${previewPxPerMm / SCALE})`,
                        transformOrigin: 'top left',
                      }}
                    >
                      <BadgeSurface
                        badgeConfig={badgeConfig}
                        data={item.data}
                        isBlank={item.isBlank}
                      />
                    </div>
                  </div>
                );
              })}

              {printConfig.cropMarks === 'marks' && pageBadges.length > 0 && (
                <CropMarkOverlay
                  segments={getCropMarkSegments(
                    pageBadges.length,
                    layout.cols,
                    layout.offsetX,
                    layout.offsetY,
                    badgeConfig.width,
                    badgeConfig.height,
                    printConfig.spacingX,
                    printConfig.spacingY,
                    undefined,
                    undefined,
                    layout.pageWidth,
                    layout.pageHeight,
                  )}
                  unitScale={previewPxPerMm}
                  unit="px"
                />
              )}
            </div>
          </div>
        </div>

        {/* 右側／底部：輸出設定面板 */}
        <div className="w-full lg:w-80 h-[44dvh] lg:h-full bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col z-20 shrink-0 min-h-0">
          <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center gap-2 shrink-0">
            <Settings size={16} className="text-slate-500" />
            <h3 className="font-semibold text-slate-800 text-sm">輸出設定</h3>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto thin-scroll p-4 space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="page-size" className="block text-xs font-medium text-slate-600 mb-1">
                  紙張大小
                </label>
                <select
                  id="page-size"
                  value={printConfig.pageSize}
                  onChange={(e) => updatePrint({ pageSize: e.target.value as PageSizeKey })}
                  className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                >
                  {(Object.keys(PAGE_SIZES) as PageSizeKey[]).map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="page-orient" className="block text-xs font-medium text-slate-600 mb-1">
                  紙張方向
                </label>
                <select
                  id="page-orient"
                  value={printConfig.orientation}
                  onChange={(e) => updatePrint({ orientation: e.target.value as Orientation })}
                  className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                >
                  <option value="portrait">直式</option>
                  <option value="landscape">橫式</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="crop-marks" className="block text-xs font-medium text-slate-600 mb-1">
                裁切線樣式
              </label>
              <select
                id="crop-marks"
                value={printConfig.cropMarks}
                onChange={(e) => updatePrint({ cropMarks: e.target.value as CropMarkMode })}
                className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              >
                <option value="none">無</option>
                <option value="dashed">虛線外框</option>
                <option value="marks">角落裁切標記</option>
              </select>
            </div>

            <div className="flex items-center justify-between gap-2 pt-0.5">
              <span className="text-xs font-medium text-slate-600 shrink-0">整批置中</span>
              <div className="flex gap-3">
                <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={printConfig.centerX}
                    onChange={(e) => updatePrint({ centerX: e.target.checked })}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span>水平</span>
                </label>
                <label className="flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={printConfig.centerY}
                    onChange={(e) => updatePrint({ centerY: e.target.checked })}
                    className="w-4 h-4 accent-indigo-600 rounded"
                  />
                  <span>垂直</span>
                </label>
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100">
              <h4 className="text-xs font-semibold text-slate-700 mb-2">邊界 (mm)</h4>
              <div className="grid grid-cols-4 gap-2">
                <div>
                  <label htmlFor="m-top" className="block text-[11px] text-slate-500 mb-1">上</label>
                  <NumberInput
                    id="m-top"
                    min={0}
                    value={printConfig.marginTop}
                    onChange={(val) => updatePrint({ marginTop: val })}
                    className="w-full h-8 border border-slate-300 rounded-md px-1.5 text-xs text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="m-bottom" className="block text-[11px] text-slate-500 mb-1">下</label>
                  <NumberInput
                    id="m-bottom"
                    min={0}
                    value={printConfig.marginBottom}
                    onChange={(val) => updatePrint({ marginBottom: val })}
                    className="w-full h-8 border border-slate-300 rounded-md px-1.5 text-xs text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="m-left" className="block text-[11px] text-slate-500 mb-1">左</label>
                  <NumberInput
                    id="m-left"
                    min={0}
                    value={printConfig.marginLeft}
                    onChange={(val) => updatePrint({ marginLeft: val })}
                    className="w-full h-8 border border-slate-300 rounded-md px-1.5 text-xs text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label htmlFor="m-right" className="block text-[11px] text-slate-500 mb-1">右</label>
                  <NumberInput
                    id="m-right"
                    min={0}
                    value={printConfig.marginRight}
                    onChange={(val) => updatePrint({ marginRight: val })}
                    className="w-full h-8 border border-slate-300 rounded-md px-1.5 text-xs text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="sp-x" className="block text-[11px] text-slate-500 mb-1">水平間距 (mm)</label>
                <NumberInput
                  id="sp-x"
                  min={0}
                  value={printConfig.spacingX}
                  onChange={(val) => updatePrint({ spacingX: val })}
                  className="w-full h-8 border border-slate-300 rounded-md px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              </div>
              <div>
                <label htmlFor="sp-y" className="block text-[11px] text-slate-500 mb-1">垂直間距 (mm)</label>
                <NumberInput
                  id="sp-y"
                  min={0}
                  value={printConfig.spacingY}
                  onChange={(val) => updatePrint({ spacingY: val })}
                  className="w-full h-8 border border-slate-300 rounded-md px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              </div>
            </div>

            <div className="pt-3 border-t border-slate-100 space-y-3">
              <div>
                <label htmlFor="extra-blank" className="block text-xs font-medium text-slate-600 mb-1">
                  額外空白名牌數量
                </label>
                <NumberInput
                  id="extra-blank"
                  value={printConfig.extraBlankBadges ?? 0}
                  min={0}
                  max={500}
                  decimals={0}
                  onChange={(val) => updatePrint({ extraBlankBadges: Math.round(val) })}
                  className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              </div>

              <div>
                <label htmlFor="pdf-filename" className="block text-xs font-medium text-slate-600 mb-1">
                  PDF 檔案名稱
                </label>
                <input
                  id="pdf-filename"
                  type="text"
                  value={printConfig.outputFilename}
                  onChange={(e) => updatePrint({ outputFilename: e.target.value })}
                  placeholder="badges"
                  className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
                <p className="text-[11px] text-slate-400 mt-1 truncate">
                  {sanitizePdfFilename(printConfig.outputFilename)}
                </p>
              </div>
            </div>
          </div>

          <div className="p-3 border-t border-slate-200 bg-slate-50/80 space-y-2 shrink-0">
            <button
              type="button"
              onClick={handlePrint}
              disabled={!canExport || isGenerating || isPreparingPrint}
              className={`w-full font-semibold py-2.5 px-4 rounded-xl shadow-xs transition-colors flex items-center justify-center gap-2 text-sm ${
                !canExport || isGenerating || isPreparingPrint
                  ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  : 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer'
              }`}
            >
              {isPreparingPrint ? (
                <>
                  <Loader2 size={17} className="animate-spin" />
                  <span>準備列印中...</span>
                </>
              ) : (
                <>
                  <Printer size={17} />
                  <span>瀏覽器向量列印（推薦）</span>
                </>
              )}
            </button>

            <div className="flex gap-2">
              <button
                type="button"
                onPointerEnter={prefetchPdfDeps}
                onFocus={prefetchPdfDeps}
                onClick={generatePDF}
                disabled={!canExport || isGenerating || isPreparingPrint}
                className={`flex-1 font-medium py-2 px-3 rounded-xl border transition-colors flex items-center justify-center gap-2 text-xs sm:text-sm ${
                  !canExport || isGenerating || isPreparingPrint
                    ? 'bg-slate-100 border-slate-200 text-slate-400 cursor-not-allowed'
                    : 'bg-white hover:bg-slate-50 border-slate-300 text-slate-700 cursor-pointer'
                }`}
              >
                {isGenerating ? (
                  <>
                    <Loader2 size={15} className="animate-spin" />
                    <span>產生中 {progress}%</span>
                  </>
                ) : (
                  <>
                    <Download size={15} />
                    <span>直接下載 PDF</span>
                  </>
                )}
              </button>
              {isGenerating && (
                <button
                  type="button"
                  onClick={() => {
                    cancelRef.current = true;
                    abortRef.current?.abort();
                  }}
                  className="px-3 py-2 text-xs font-medium text-red-600 border border-red-200 bg-red-50 hover:bg-red-100 rounded-xl cursor-pointer"
                >
                  取消
                </button>
              )}
            </div>

            <p className="text-[11px] text-slate-500 text-center leading-snug">
              列印請設：邊界「無」、縮放「100%」、背景圖形
            </p>

            <button
              type="button"
              onClick={() => updateState({ step: 2 })}
              className="w-full py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-indigo-700 hover:bg-slate-200/60 transition-colors flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ArrowLeft size={14} />
              <span>上一步：返回設計名牌</span>
            </button>
          </div>
        </div>
      </div>

      {/* 原生向量列印專用容器（螢幕離屏保留尺寸以支援 shrink 量測，列印時依實際 mm 尺寸輸出） */}
      <div ref={printOnlyRef} className="print-only">
        {allPages.map((items, pageIndex) => (
          <div
            key={pageIndex}
            className="print-sheet"
            style={{
              width: `${layout.pageWidth}mm`,
              // 微縮 0.5mm 防 sub-pixel 進位溢頁產生空白頁
              height: `${Math.max(1, layout.pageHeight - 0.5)}mm`,
              overflow: 'hidden',
            }}
          >
            {items.map((item, idx) => {
              const col = idx % layout.cols;
              const row = Math.floor(idx / layout.cols);
              const xMm = layout.offsetX + col * (badgeConfig.width + printConfig.spacingX);
              const yMm = layout.offsetY + row * (badgeConfig.height + printConfig.spacingY);
              const mmToCssPx = 96 / 25.4;

              return (
                <div
                  key={idx}
                  style={{
                    position: 'absolute',
                    left: `${xMm}mm`,
                    top: `${yMm}mm`,
                    width: `${badgeConfig.width}mm`,
                    height: `${badgeConfig.height}mm`,
                    overflow: 'hidden',
                    outline: printConfig.cropMarks === 'dashed' ? '0.6px dashed #64748b' : 'none',
                    outlineOffset: '-0.3px',
                  }}
                >
                  <div
                    style={{
                      transform: `scale(${mmToCssPx / SCALE})`,
                      transformOrigin: 'top left',
                    }}
                  >
                    <BadgeSurface
                      badgeConfig={badgeConfig}
                      data={item.data}
                      isBlank={item.isBlank}
                    />
                  </div>
                </div>
              );
            })}
            {printConfig.cropMarks === 'marks' && items.length > 0 && (
              <CropMarkOverlay
                segments={getCropMarkSegments(
                  items.length,
                  layout.cols,
                  layout.offsetX,
                  layout.offsetY,
                  badgeConfig.width,
                  badgeConfig.height,
                  printConfig.spacingX,
                  printConfig.spacingY,
                  undefined,
                  undefined,
                  layout.pageWidth,
                  layout.pageHeight,
                )}
                unitScale={1}
                unit="mm"
              />
            )}
          </div>
        ))}
      </div>
    </>
  );
}
