import { useState, useRef, useMemo, useEffect } from 'react';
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
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import type { AppState, CropMarkMode, Orientation, PageSizeKey } from '../types.ts';
import type { UpdateStateFn } from '../App.tsx';
import ElementContent from './ElementContent.tsx';
import NumberInput from './NumberInput.tsx';
import {
  PAGE_SIZES,
  SCALE,
  calculatePrintLayout,
  getBackgroundStyles,
  getCropMarkSegments,
  sanitizePdfFilename,
  type CropMarkSegment,
} from '../utils/badge.ts';

interface Props {
  state: AppState;
  updateState: UpdateStateFn;
}

interface BadgeItem {
  data: Record<string, string>;
  isBlank: boolean;
}

const PREVIEW_PX_PER_MM = 2;

function nextFrame(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  });
}

async function waitForImages(container: HTMLElement): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map((img) => {
      if (img.complete && img.naturalWidth > 0) return Promise.resolve();
      return new Promise<void>((resolve) => {
        img.addEventListener('load', () => resolve(), { once: true });
        img.addEventListener('error', () => resolve(), { once: true });
      });
    }),
  );
}

function preloadBackgroundImage(url: string | null): Promise<void> {
  if (!url) return Promise.resolve();
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve();
    img.onerror = () => resolve();
    img.src = url;
  });
}

/** 將單張名牌渲染為純 inline style 的 DOM，避免 Tailwind v4 oklch() 干擾 html2canvas */
function BadgeSurface({
  badgeConfig,
  data,
  isBlank,
  showBorder = false,
}: {
  badgeConfig: AppState['badgeConfig'];
  data: Record<string, string>;
  isBlank: boolean;
  showBorder?: boolean;
}) {
  return (
    <div
      style={{
        position: 'relative',
        backgroundColor: '#ffffff',
        overflow: 'hidden',
        width: `${badgeConfig.width * SCALE}px`,
        height: `${badgeConfig.height * SCALE}px`,
        boxSizing: 'border-box',
        border: showBorder ? '1px solid #e5e7eb' : 'none',
      }}
    >
      {badgeConfig.backgroundImage && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 0,
            opacity: (badgeConfig.bgOpacity ?? 100) / 100,
            ...getBackgroundStyles(badgeConfig),
          }}
        />
      )}
      {badgeConfig.elements.map((el) => {
        if (isBlank && el.type === 'data') return null;
        const displayText =
          el.type === 'data' ? (el.content in data ? data[el.content] : '') : el.content;
        return (
          <div
            key={el.id}
            style={{
              position: 'absolute',
              left: `${el.x}px`,
              top: `${el.y}px`,
              width: `${el.width}px`,
              height: `${el.height}px`,
              zIndex: el.zIndex,
            }}
          >
            <ElementContent element={el} displayText={displayText} />
          </div>
        );
      })}
    </div>
  );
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
  const stroke = '0.6px solid #6b7280';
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
  pdf: jsPDF,
  mode: CropMarkMode,
  count: number,
  cols: number,
  offsetX: number,
  offsetY: number,
  badgeWidth: number,
  badgeHeight: number,
  spacingX: number,
  spacingY: number,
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
  );
  for (const s of segments) {
    pdf.line(s.x1, s.y1, s.x2, s.y2);
  }
}

export default function Step3({ state, updateState }: Props) {
  const { badgeConfig, printConfig, excelData, selectedRowIndices } = state;
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState(0);
  const [captureItem, setCaptureItem] = useState<BadgeItem | null>(null);

  const captureRef = useRef<HTMLDivElement>(null);
  const cancelRef = useRef(false);
  const captureResolveRef = useRef<(() => void) | null>(null);

  const layout = calculatePrintLayout(badgeConfig.width, badgeConfig.height, printConfig);

  const allBadgesData = useMemo<BadgeItem[]>(() => {
    const selectedRows =
      selectedRowIndices.length > 0
        ? selectedRowIndices
            .map((i) => excelData[i])
            .filter((r): r is Record<string, string> => r !== undefined)
        : [];
    const blankCount = printConfig.extraBlankBadges ?? 0;
    return [
      ...selectedRows.map((data) => ({ data, isBlank: false })),
      ...Array.from({ length: blankCount }, () => ({ data: {}, isBlank: true })),
    ];
  }, [excelData, selectedRowIndices, printConfig.extraBlankBadges]);

  const totalBadges = allBadgesData.length;
  const totalPages =
    layout.fitsOnPage && layout.badgesPerPage > 0
      ? Math.ceil(totalBadges / layout.badgesPerPage)
      : 0;
  const safeCurrentPage = totalPages > 0 ? Math.min(currentPage, totalPages - 1) : 0;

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
    return () => {
      cancelRef.current = true;
      if (captureResolveRef.current) {
        const resolve = captureResolveRef.current;
        captureResolveRef.current = null;
        resolve();
      }
    };
  }, []);

  // 動態注入 @page 尺寸以支援原生向量列印
  useEffect(() => {
    const styleEl = document.createElement('style');
    styleEl.setAttribute('data-badge-print-page', 'true');
    styleEl.textContent = `@media print { @page { size: ${layout.pageWidth}mm ${layout.pageHeight}mm; margin: 0; } }`;
    document.head.appendChild(styleEl);
    return () => {
      document.head.removeChild(styleEl);
    };
  }, [layout.pageWidth, layout.pageHeight]);

  const canExport = layout.fitsOnPage && totalBadges > 0;

  const renderSingleBadgeToCanvas = async (item: BadgeItem): Promise<HTMLCanvasElement> => {
    await new Promise<void>((resolve) => {
      captureResolveRef.current = resolve;
      setCaptureItem(item);
    });
    await nextFrame();
    const container = captureRef.current;
    if (!container || !container.firstElementChild) {
      throw new Error('無法取得名牌渲染容器');
    }
    await waitForImages(container);
    return html2canvas(container.firstElementChild as HTMLElement, {
      scale: 2,
      useCORS: true,
      logging: false,
      backgroundColor: '#ffffff',
    });
  };

  const generatePDF = async () => {
    if (!canExport) return;
    setIsGenerating(true);
    setProgress(0);
    setErrorMsg(null);
    cancelRef.current = false;

    try {
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }
      await preloadBackgroundImage(badgeConfig.backgroundImage);

      const baseSize = PAGE_SIZES[printConfig.pageSize];
      const pdf = new jsPDF({
        orientation: printConfig.orientation,
        unit: 'mm',
        format: [baseSize.width, baseSize.height],
      });

      for (let i = 0; i < totalBadges; i++) {
        if (cancelRef.current) break;

        const indexOnPage = i % layout.badgesPerPage;
        const col = indexOnPage % layout.cols;
        const row = Math.floor(indexOnPage / layout.cols);
        const x = layout.offsetX + col * (badgeConfig.width + printConfig.spacingX);
        const y = layout.offsetY + row * (badgeConfig.height + printConfig.spacingY);

        if (i > 0 && indexOnPage === 0) {
          pdf.addPage([baseSize.width, baseSize.height], printConfig.orientation);
        }

        const canvas = await renderSingleBadgeToCanvas(allBadgesData[i]);
        if (cancelRef.current) break;
        const imgData = canvas.toDataURL('image/png');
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
          );
        }

        setProgress(Math.round(((i + 1) / totalBadges) * 100));
      }

      if (!cancelRef.current) {
        pdf.save(sanitizePdfFilename(printConfig.outputFilename));
      }
    } catch (error) {
      console.error('Error generating PDF:', error);
      setErrorMsg(
        `生成 PDF 時發生錯誤：${error instanceof Error ? error.message : '未知錯誤'}。建議改用「瀏覽器向量列印」輸出。`,
      );
    } finally {
      setCaptureItem(null);
      setIsGenerating(false);
      setProgress(0);
    }
  };

  const handlePrint = () => {
    if (!canExport) return;
    window.print();
  };

  const updatePrint = (patch: Partial<AppState['printConfig']>) => {
    updateState((prev) => ({ printConfig: { ...prev.printConfig, ...patch } }));
  };

  return (
    <>
      {/* 螢幕操作介面（列印時隱藏） */}
      <div className="no-print flex-1 flex flex-col lg:flex-row overflow-hidden bg-gray-100">
        {/* 單張按需渲染的離屏容器（不可用 opacity-0，避免 html2canvas 抓到透明圖） */}
        <div
          ref={captureRef}
          aria-hidden="true"
          style={{
            position: 'fixed',
            left: '-10000px',
            top: 0,
            pointerEvents: 'none',
            zIndex: -1,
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

        {/* Main Preview Area */}
        <div className="flex-1 overflow-auto flex flex-col items-center py-4 lg:py-6 px-4 gap-4">
          <div className="text-center">
            <h2 className="text-xl lg:text-2xl font-bold text-gray-800">預覽與輸出</h2>
            <p className="text-sm text-gray-500 mt-1">
              共 {totalBadges} 張名牌（{Math.max(0, totalBadges - (printConfig.extraBlankBadges ?? 0))} 張資料
              {(printConfig.extraBlankBadges ?? 0) > 0 ? ` + ${printConfig.extraBlankBadges} 張空白` : ''}）
              {layout.fitsOnPage
                ? `，共 ${totalPages} 頁 ${printConfig.pageSize}（${printConfig.orientation === 'landscape' ? '橫式' : '直式'}）`
                : '，目前設定無法放入任何名牌'}
            </p>
          </div>

          {!layout.fitsOnPage && (
            <div role="alert" className="max-w-lg w-full flex items-start gap-2 bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <span>
                可用範圍（{Math.round(layout.availableWidth * 10) / 10} ×{' '}
                {Math.round(layout.availableHeight * 10) / 10} mm）小於名牌尺寸（
                {badgeConfig.width} × {badgeConfig.height} mm），請縮小名牌尺寸、調整邊界、改用更大紙張或切換為橫式。
              </span>
            </div>
          )}

          {totalBadges === 0 && (
            <div role="alert" className="max-w-lg w-full flex items-start gap-2 bg-amber-50 border border-amber-200 text-amber-800 px-4 py-3 rounded-xl text-sm">
              <AlertTriangle size={18} className="shrink-0 mt-0.5" />
              <span>
                目前沒有任何待輸出的名牌。請返回步驟 1 匯入／勾選資料，或在右側增加「額外空白名牌數量」。
              </span>
            </div>
          )}

          {errorMsg && (
            <div role="alert" className="max-w-lg w-full bg-red-50 border border-red-200 text-red-700 px-4 py-3 rounded-xl text-sm">
              {errorMsg}
            </div>
          )}

          {/* 翻頁控制 */}
          {totalPages > 1 && (
            <div className="flex items-center gap-3 bg-white border border-gray-200 rounded-full px-3 py-1.5 shadow-sm text-sm">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(0, p - 1))}
                disabled={safeCurrentPage === 0}
                className="p-1 rounded-full hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                aria-label="上一頁"
              >
                <ChevronLeft size={16} />
              </button>
              <span className="tabular-nums font-medium text-gray-700">
                第 {safeCurrentPage + 1} / {totalPages} 頁
              </span>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages - 1, p + 1))}
                disabled={safeCurrentPage >= totalPages - 1}
                className="p-1 rounded-full hover:bg-gray-100 disabled:opacity-40 cursor-pointer"
                aria-label="下一頁"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}

          {/* 單頁預覽 */}
          <div
            className="bg-white shadow-xl relative shrink-0"
            style={{
              width: `${layout.pageWidth * PREVIEW_PX_PER_MM}px`,
              height: `${layout.pageHeight * PREVIEW_PX_PER_MM}px`,
            }}
          >
            {/* 邊界虛線框 */}
            <div
              className="absolute border border-blue-200 border-dashed pointer-events-none"
              style={{
                top: `${printConfig.marginTop * PREVIEW_PX_PER_MM}px`,
                bottom: `${printConfig.marginBottom * PREVIEW_PX_PER_MM}px`,
                left: `${printConfig.marginLeft * PREVIEW_PX_PER_MM}px`,
                right: `${printConfig.marginRight * PREVIEW_PX_PER_MM}px`,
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
                    left: `${xMm * PREVIEW_PX_PER_MM}px`,
                    top: `${yMm * PREVIEW_PX_PER_MM}px`,
                    width: `${badgeConfig.width * PREVIEW_PX_PER_MM}px`,
                    height: `${badgeConfig.height * PREVIEW_PX_PER_MM}px`,
                    border:
                      printConfig.cropMarks === 'dashed'
                        ? '1px dashed #6b7280'
                        : '1px solid #e5e7eb',
                    boxSizing: 'border-box',
                  }}
                >
                  <div
                    style={{
                      transform: `scale(${PREVIEW_PX_PER_MM / SCALE})`,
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
                )}
                unitScale={PREVIEW_PX_PER_MM}
                unit="px"
              />
            )}
          </div>
        </div>

        {/* Right/Bottom Properties Panel */}
        <div className="w-full lg:w-80 h-[45vh] lg:h-full bg-white border-t lg:border-t-0 lg:border-l border-gray-200 flex flex-col shadow-lg z-20 shrink-0">
          <div className="p-3.5 border-b border-gray-200 bg-gray-50 flex items-center">
            <button
              type="button"
              onClick={() => updateState({ step: 2 })}
              className="mr-2.5 text-gray-500 hover:text-indigo-600 transition-colors cursor-pointer"
              title="返回設計"
              aria-label="返回設計"
            >
              <ArrowLeft size={20} />
            </button>
            <Settings size={18} className="text-gray-500 mr-2" />
            <h3 className="font-bold text-gray-800 text-sm">輸出設定</h3>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-5">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="page-size" className="block text-xs font-medium text-gray-600 mb-1">
                  紙張大小
                </label>
                <select
                  id="page-size"
                  value={printConfig.pageSize}
                  onChange={(e) => updatePrint({ pageSize: e.target.value as PageSizeKey })}
                  className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                >
                  {(Object.keys(PAGE_SIZES) as PageSizeKey[]).map((size) => (
                    <option key={size} value={size}>
                      {size}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="page-orient" className="block text-xs font-medium text-gray-600 mb-1">
                  紙張方向
                </label>
                <select
                  id="page-orient"
                  value={printConfig.orientation}
                  onChange={(e) => updatePrint({ orientation: e.target.value as Orientation })}
                  className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                >
                  <option value="portrait">直式</option>
                  <option value="landscape">橫式</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="crop-marks" className="block text-xs font-medium text-gray-600 mb-1">
                裁切線樣式
              </label>
              <select
                id="crop-marks"
                value={printConfig.cropMarks}
                onChange={(e) => updatePrint({ cropMarks: e.target.value as CropMarkMode })}
                className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
              >
                <option value="none">無</option>
                <option value="dashed">虛線外框</option>
                <option value="marks">角落裁切標記</option>
              </select>
            </div>

            <div>
              <span className="block text-xs font-medium text-gray-600 mb-1.5">整批置中</span>
              <div className="flex gap-3">
                <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printConfig.centerX}
                    onChange={(e) => updatePrint({ centerX: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                  />
                  <span>水平置中</span>
                </label>
                <label className="flex items-center gap-1.5 text-sm text-gray-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={printConfig.centerY}
                    onChange={(e) => updatePrint({ centerY: e.target.checked })}
                    className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                  />
                  <span>垂直置中</span>
                </label>
              </div>
            </div>

            <div>
              <label htmlFor="extra-blank" className="block text-xs font-medium text-gray-600 mb-1">
                額外空白名牌數量
              </label>
              <NumberInput
                id="extra-blank"
                value={printConfig.extraBlankBadges ?? 0}
                min={0}
                max={500}
                onChange={(val) => updatePrint({ extraBlankBadges: Math.round(val) })}
                className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
              <p className="text-[11px] text-gray-500 mt-1">在名單後方附加不含資料方塊的空白名牌</p>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-gray-700 mb-2 border-b border-gray-100 pb-1">
                邊界設定 (mm)
              </h4>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="m-top" className="block text-xs text-gray-500 mb-1">上邊界</label>
                  <NumberInput
                    id="m-top"
                    min={0}
                    step={0.5}
                    value={printConfig.marginTop}
                    onChange={(val) => updatePrint({ marginTop: val })}
                    className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="m-bottom" className="block text-xs text-gray-500 mb-1">下邊界</label>
                  <NumberInput
                    id="m-bottom"
                    min={0}
                    step={0.5}
                    value={printConfig.marginBottom}
                    onChange={(val) => updatePrint({ marginBottom: val })}
                    className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="m-left" className="block text-xs text-gray-500 mb-1">左邊界</label>
                  <NumberInput
                    id="m-left"
                    min={0}
                    step={0.5}
                    value={printConfig.marginLeft}
                    onChange={(val) => updatePrint({ marginLeft: val })}
                    className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="m-right" className="block text-xs text-gray-500 mb-1">右邊界</label>
                  <NumberInput
                    id="m-right"
                    min={0}
                    step={0.5}
                    value={printConfig.marginRight}
                    onChange={(val) => updatePrint({ marginRight: val })}
                    className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>
            </div>

            <div>
              <h4 className="text-xs font-semibold text-gray-700 mb-2 border-b border-gray-100 pb-1">
                間距設定 (mm)
              </h4>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="sp-x" className="block text-xs text-gray-500 mb-1">水平間距</label>
                  <NumberInput
                    id="sp-x"
                    min={0}
                    step={0.5}
                    value={printConfig.spacingX}
                    onChange={(val) => updatePrint({ spacingX: val })}
                    className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="sp-y" className="block text-xs text-gray-500 mb-1">垂直間距</label>
                  <NumberInput
                    id="sp-y"
                    min={0}
                    step={0.5}
                    value={printConfig.spacingY}
                    onChange={(val) => updatePrint({ spacingY: val })}
                    className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="pdf-filename" className="block text-xs font-medium text-gray-600 mb-1">
                PDF 檔案名稱
              </label>
              <input
                id="pdf-filename"
                type="text"
                value={printConfig.outputFilename}
                onChange={(e) => updatePrint({ outputFilename: e.target.value })}
                placeholder="badges"
                className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
              />
              <p className="text-[11px] text-gray-400 mt-1 truncate">
                輸出檔名：{sanitizePdfFilename(printConfig.outputFilename)}
              </p>
            </div>

            <div className="bg-blue-50 p-3.5 rounded-xl border border-blue-100">
              <h4 className="text-xs font-semibold text-blue-800 mb-1.5">版面資訊</h4>
              <ul className="text-xs text-blue-700 space-y-1">
                <li>
                  紙張尺寸：{layout.pageWidth} × {layout.pageHeight} mm
                </li>
                <li>
                  名牌尺寸：{badgeConfig.width} × {badgeConfig.height} mm
                </li>
                <li>
                  每頁可印：{layout.cols} × {layout.rows} = {layout.badgesPerPage} 張
                </li>
                <li>總計頁數：{totalPages} 頁</li>
              </ul>
            </div>
          </div>

          <div className="p-3.5 border-t border-gray-200 bg-gray-50 space-y-2">
            <button
              type="button"
              onClick={handlePrint}
              disabled={!canExport || isGenerating}
              className={`w-full font-bold py-2.5 px-4 rounded-xl shadow-sm transition-colors flex items-center justify-center gap-2 ${
                !canExport || isGenerating
                  ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                  : 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
              }`}
            >
              <Printer size={18} />
              <span>瀏覽器向量列印（推薦）</span>
            </button>
            <p className="text-[10px] text-gray-500 text-center">
              列印視窗請設：邊界「無」、縮放「100%」、開啟「背景圖形」
            </p>

            <div className="flex gap-2 pt-1">
              <button
                type="button"
                onClick={generatePDF}
                disabled={!canExport || isGenerating}
                className={`flex-1 font-semibold py-2 px-3 rounded-xl border transition-colors flex items-center justify-center gap-2 text-sm ${
                  !canExport || isGenerating
                    ? 'bg-gray-100 border-gray-200 text-gray-400 cursor-not-allowed'
                    : 'bg-indigo-600 hover:bg-indigo-700 border-indigo-600 text-white cursor-pointer'
                }`}
              >
                {isGenerating ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    <span>產生中 {progress}%</span>
                  </>
                ) : (
                  <>
                    <Download size={16} />
                    <span>下載 PDF</span>
                  </>
                )}
              </button>
              {isGenerating && (
                <button
                  type="button"
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                  className="px-3 py-2 text-xs font-medium text-red-600 border border-red-200 bg-red-50 hover:bg-red-100 rounded-xl cursor-pointer"
                >
                  取消
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* 原生向量列印專用容器（螢幕隱藏，列印時依實際 mm 尺寸輸出） */}
      <div className="print-only">
        {allPages.map((items, pageIndex) => (
          <div
            key={pageIndex}
            className="print-sheet"
            style={{
              width: `${layout.pageWidth}mm`,
              height: `${layout.pageHeight}mm`,
            }}
          >
            {items.map((item, idx) => {
              const col = idx % layout.cols;
              const row = Math.floor(idx / layout.cols);
              const xMm = layout.offsetX + col * (badgeConfig.width + printConfig.spacingX);
              const yMm = layout.offsetY + row * (badgeConfig.height + printConfig.spacingY);
              // CSS 96dpi: 1mm = 96/25.4 px ≈ 3.7795275591px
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
                    border: printConfig.cropMarks === 'dashed' ? '0.6px dashed #6b7280' : 'none',
                    boxSizing: 'border-box',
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
