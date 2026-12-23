import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Rnd } from 'react-rnd';
import {
  Type,
  Database,
  Image as ImageIcon,
  Undo2,
  Redo2,
  ChevronLeft,
  ChevronRight,
  Grid2x2,
  Shapes,
  Minus,
  Square,
  Circle,
  Triangle,
  Waves,
  Upload,
  Plus,
  Pencil,
  Trash2,
  RefreshCw,
  Loader2,
} from 'lucide-react';
import type {
  AppState,
  BadgeConfig,
  BadgeElement,
  CatalogShapeDeco,
  ImageLibraryItem,
  PrintConfig,
  ShapeKind,
} from '../types.ts';
import type { UpdateStateFn } from '../App.tsx';
import BadgeSurface from './BadgeSurface.tsx';
import ElementContent from './ElementContent.tsx';
import NumberInput from './NumberInput.tsx';
import Step2Inspector, { readImageFile, type TemplateMsg } from './Step2Inspector.tsx';
import {
  SCALE,
  SHAPE_LABELS,
  computeRotatedResize,
  computeSnap,
  createBadgeElement,
  createId,
  getRotatedResizeCursor,
  normalizeZOrder,
  type ResizeHandleDir,
  type ResizeRect,
} from '../utils/badge.ts';
import { EXTENDED_FONT_OPTIONS, type FontOption } from '../utils/fonts.ts';
import {
  deleteLibraryImageInGas,
  extractUploadableImage,
  fetchAdminImageLibrary,
  fetchImageLibrary,
  getLibraryImageUrl,
  renameLibraryImageInGas,
  reorderLibraryImagesInGas,
  resolveImageUrl,
  uploadLibraryImageToGas,
} from '../utils/imageLibrary.ts';

interface Props {
  state: AppState;
  updateState: UpdateStateFn;
  customFonts: FontOption[];
  onAddCustomFont: (font: FontOption) => void;
  shapeDecos: CatalogShapeDeco[];
  adminPreviewData?: Record<string, string> | null;
  editingTargetLabel?: string | null;
  isAdminMode?: boolean;
  onAdminPackDeco?: () => void;
  onAdminEditDeco?: (deco: CatalogShapeDeco) => void;
  onAdminDeleteDeco?: (id: string) => void;
  onAdminMoveDeco?: (id: string, dir: -1 | 1) => void;
}

const MAX_HISTORY = 50;
const ZOOM_PRESETS = [50, 75, 100, 125, 150, 200] as const;
const DESKTOP_PX_PER_MM = 4.3;
const MOBILE_PX_PER_MM = 5.9;
const MOBILE_DENSITY_QUERY = '(pointer: coarse) and (max-width: 767px)';

function getDisplayPxPerMm(): number {
  if (typeof window === 'undefined') return DESKTOP_PX_PER_MM;
  return window.matchMedia(MOBILE_DENSITY_QUERY).matches ? MOBILE_PX_PER_MM : DESKTOP_PX_PER_MM;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'range',
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'color',
  'file',
]);

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    return !NON_TEXT_INPUT_TYPES.has((target as HTMLInputElement).type.toLowerCase());
  }
  return false;
}

function isArrowNavigationTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.tagName === 'SELECT') return true;
  return target.tagName === 'INPUT' && (target as HTMLInputElement).type.toLowerCase() === 'range';
}

function getRotatedAABB(
  rect: { x: number; y: number; width: number; height: number },
  rotationDeg = 0,
): { x: number; y: number; width: number; height: number } {
  if (!rotationDeg) return rect;
  const rad = (rotationDeg * Math.PI) / 180;
  const cos = Math.abs(Math.cos(rad));
  const sin = Math.abs(Math.sin(rad));
  const width = rect.width * cos + rect.height * sin;
  const height = rect.width * sin + rect.height * cos;
  const cx = rect.x + rect.width / 2;
  const cy = rect.y + rect.height / 2;
  return { x: cx - width / 2, y: cy - height / 2, width, height };
}

function areElementsEqual(a: BadgeElement[], b: BadgeElement[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const ea = a[i];
    const eb = b[i];
    if (ea === eb) continue;
    const keysA = Object.keys(ea) as (keyof BadgeElement)[];
    const keysB = Object.keys(eb) as (keyof BadgeElement)[];
    if (keysA.length !== keysB.length) return false;
    for (const k of keysA) {
      if (ea[k] !== eb[k]) return false;
    }
  }
  return true;
}

export default function Step2({
  state,
  updateState,
  customFonts,
  onAddCustomFont,
  shapeDecos,
  adminPreviewData = null,
  editingTargetLabel = null,
  isAdminMode = false,
  onAdminPackDeco,
  onAdminEditDeco,
  onAdminDeleteDeco,
  onAdminMoveDeco,
}: Props) {
  const { badgeConfig, printConfig, columns, excludedColumns, excelData, selectedRowIndices } =
    state;
  const activeColumns = useMemo(() => {
    const excluded = new Set(excludedColumns);
    return columns.filter((col) => !excluded.has(col));
  }, [columns, excludedColumns]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [fitZoom, setFitZoom] = useState(1);
  const [displayPxPerMm, setDisplayPxPerMm] = useState(getDisplayPxPerMm);
  const [showGuides, setShowGuides] = useState(true);
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [imageMenuOpen, setImageMenuOpen] = useState(false);
  const [libraryImages, setLibraryImages] = useState<ImageLibraryItem[] | null>(null);
  const [libraryLoading, setLibraryLoading] = useState(false);
  const [libraryBusy, setLibraryBusy] = useState(false);
  const [libraryError, setLibraryError] = useState<string | null>(null);
  const [snapGuides, setSnapGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [elementDraft, setElementDraft] = useState<{
    id: string;
    patch: Partial<BadgeElement>;
  } | null>(null);
  const [dragPreview, setDragPreview] = useState<{ id: string; x: number; y: number } | null>(null);
  const [templateMsg, setTemplateMsg] = useState<TemplateMsg>(null);

  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });
  const historyRef = useRef<{
    past: { badgeConfig: BadgeConfig; printConfig: PrintConfig }[];
    future: { badgeConfig: BadgeConfig; printConfig: PrintConfig }[];
  }>({
    past: [],
    future: [],
  });
  const viewportRef = useRef<HTMLDivElement>(null);
  const shapeMenuRef = useRef<HTMLDivElement>(null);
  const imageMenuRef = useRef<HTMLDivElement>(null);
  const localImageInputRef = useRef<HTMLInputElement>(null);
  const libraryUploadInputRef = useRef<HTMLInputElement>(null);
  const badgeConfigRef = useRef(badgeConfig);
  const printConfigRef = useRef(printConfig);
  const dragMovedRef = useRef(false);
  const resizeCleanupRef = useRef<(() => void) | null>(null);
  badgeConfigRef.current = badgeConfig;
  printConfigRef.current = printConfig;

  useEffect(() => () => resizeCleanupRef.current?.(), []);

  const allFontOptions = useMemo(
    () => [...EXTENDED_FONT_OPTIONS, ...customFonts],
    [customFonts],
  );

  // 點擊外部或 Esc 關閉形狀／圖片選擇選單
  useEffect(() => {
    if (!shapeMenuOpen && !imageMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (shapeMenuOpen && shapeMenuRef.current && !shapeMenuRef.current.contains(target)) {
        setShapeMenuOpen(false);
      }
      if (imageMenuOpen && imageMenuRef.current && !imageMenuRef.current.contains(target)) {
        setImageMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setShapeMenuOpen(false);
        setImageMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [shapeMenuOpen, imageMenuOpen]);

  // 首次點開圖片選單才按需載入 ./images/index.json（首頁零負擔）
  useEffect(() => {
    if (!imageMenuOpen || libraryImages !== null) return;
    let active = true;
    setLibraryLoading(true);
    setLibraryError(null);
    void fetchImageLibrary(isAdminMode)
      .then((lib) => {
        if (!active) return;
        setLibraryImages(lib.images);
      })
      .finally(() => {
        if (active) setLibraryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [imageMenuOpen, libraryImages, isAdminMode]);

  const syncHistoryCounts = useCallback(() => {
    setHistoryCounts({
      past: historyRef.current.past.length,
      future: historyRef.current.future.length,
    });
  }, []);

  const previewRows = useMemo(() => {
    if (excelData.length === 0 || selectedRowIndices.length === 0) return [];
    return selectedRowIndices
      .map((i) => excelData[i])
      .filter((r): r is Record<string, string> => r !== undefined);
  }, [excelData, selectedRowIndices]);

  const safePreviewIdx = previewRows.length > 0 ? Math.min(previewIdx, previewRows.length - 1) : 0;
  const previewData = useMemo(() => {
    // 編輯模板／裝飾時優先顯示示範資料，避免真實名單個資被誤轉成固定文字
    if (adminPreviewData !== null) return adminPreviewData;
    const raw = previewRows[safePreviewIdx] ?? null;
    if (!raw || excludedColumns.length === 0) return raw;
    const excluded = new Set(excludedColumns);
    const filtered: Record<string, string> = {};
    for (const key of Object.keys(raw)) {
      if (!excluded.has(key)) filtered[key] = raw[key];
    }
    return filtered;
  }, [previewRows, safePreviewIdx, adminPreviewData, excludedColumns]);

  const missingDataFields = useMemo(() => {
    if (excelData.length === 0 || adminPreviewData !== null) return [];
    const activeSet = new Set(activeColumns);
    const missing: string[] = [];
    const seen = new Set<string>();
    for (const el of badgeConfig.elements) {
      if (el.type !== 'data') continue;
      if (!activeSet.has(el.content) && !seen.has(el.content)) {
        seen.add(el.content);
        missing.push(el.content);
      }
    }
    return missing;
  }, [excelData.length, adminPreviewData, activeColumns, badgeConfig.elements]);

  const badgePxWidth = badgeConfig.width * SCALE;
  const badgePxHeight = badgeConfig.height * SCALE;

  // 計算自動符合視窗的縮放比例（並依裝置更新顯示密度基準）
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateFit = () => {
      setDisplayPxPerMm(getDisplayPxPerMm());
      const availW = Math.max(100, el.clientWidth - 64);
      const availH = Math.max(100, el.clientHeight - 64);
      const next = Math.min(availW / badgePxWidth, availH / badgePxHeight, 2);
      setFitZoom(Math.max(0.25, Math.round(next * 100) / 100));
    };
    updateFit();
    const ro = new ResizeObserver(updateFit);
    ro.observe(el);
    const mql = window.matchMedia(MOBILE_DENSITY_QUERY);
    const onMediaChange = () => setDisplayPxPerMm(getDisplayPxPerMm());
    if (typeof mql.addEventListener === 'function') {
      mql.addEventListener('change', onMediaChange);
    } else {
      mql.addListener(onMediaChange);
    }
    return () => {
      ro.disconnect();
      if (typeof mql.removeEventListener === 'function') {
        mql.removeEventListener('change', onMediaChange);
      } else {
        mql.removeListener(onMediaChange);
      }
    };
  }, [badgePxWidth, badgePxHeight]);

  // 僅影響顯示縮放：不更動內部 SCALE = 4 座標系，100% 對應目前裝置的預估實體密度 (px/mm)
  const displayMultiplier = displayPxPerMm / SCALE;
  const displayPct =
    zoomMode === 'fit'
      ? Math.max(25, Math.min(400, Math.round((fitZoom / displayMultiplier) * 100)))
      : zoomMode;
  const effectiveZoom = zoomMode === 'fit' ? fitZoom : (zoomMode / 100) * displayMultiplier;
  const isPresetZoom =
    zoomMode !== 'fit' && (ZOOM_PRESETS as readonly number[]).includes(zoomMode);

  // 唯一版型更新與復原歷史入口（同步快照 badgeConfig 與 printConfig；replaceLast 用於暫時預覽切換不堆積歷史）
  const commitBadgeConfig = useCallback(
    (
      updater: (prev: BadgeConfig) => BadgeConfig,
      printConfigPatch?: Partial<PrintConfig>,
      replaceLast = false,
    ) => {
      const currentBadge = badgeConfigRef.current;
      const currentPrint = printConfigRef.current;
      const nextBadge = updater(currentBadge);
      const nextPrint = printConfigPatch ? { ...currentPrint, ...printConfigPatch } : currentPrint;
      const printChanged =
        printConfigPatch !== undefined &&
        (Object.keys(printConfigPatch) as (keyof PrintConfig)[]).some(
          (k) => printConfigPatch[k] !== currentPrint[k],
        );
      const badgeUnchanged =
        nextBadge === currentBadge ||
        (Object.keys(nextBadge).length === Object.keys(currentBadge).length &&
          (Object.keys(nextBadge) as (keyof BadgeConfig)[]).every((k) =>
            k === 'elements'
              ? areElementsEqual(currentBadge.elements, nextBadge.elements)
              : nextBadge[k] === currentBadge[k],
          ));
      if (badgeUnchanged && !printChanged) return;
      if (!replaceLast || historyRef.current.past.length === 0) {
        historyRef.current.past = [
          ...historyRef.current.past.slice(-(MAX_HISTORY - 1)),
          { badgeConfig: currentBadge, printConfig: currentPrint },
        ];
      }
      historyRef.current.future = [];
      badgeConfigRef.current = nextBadge;
      printConfigRef.current = nextPrint;
      syncHistoryCounts();
      updateState({
        badgeConfig: nextBadge,
        ...(printChanged ? { printConfig: nextPrint } : {}),
      });
    },
    [updateState, syncHistoryCounts],
  );

  const clearInteraction = useCallback(() => {
    resizeCleanupRef.current?.();
    setElementDraft(null);
    setDragPreview(null);
    setSnapGuides({ x: [], y: [] });
  }, []);

  const handleUndo = useCallback(() => {
    clearInteraction();
    const h = historyRef.current;
    if (h.past.length === 0) return;
    const previous = h.past[h.past.length - 1];
    h.past = h.past.slice(0, -1);
    h.future = [
      { badgeConfig: badgeConfigRef.current, printConfig: printConfigRef.current },
      ...h.future.slice(0, MAX_HISTORY - 1),
    ];
    badgeConfigRef.current = previous.badgeConfig;
    printConfigRef.current = previous.printConfig;
    syncHistoryCounts();
    updateState(previous);
  }, [updateState, syncHistoryCounts, clearInteraction]);

  const handleRedo = useCallback(() => {
    clearInteraction();
    const h = historyRef.current;
    if (h.future.length === 0) return;
    const next = h.future[0];
    h.future = h.future.slice(1);
    h.past = [
      ...h.past.slice(-(MAX_HISTORY - 1)),
      { badgeConfig: badgeConfigRef.current, printConfig: printConfigRef.current },
    ];
    badgeConfigRef.current = next.badgeConfig;
    printConfigRef.current = next.printConfig;
    syncHistoryCounts();
    updateState(next);
  }, [updateState, syncHistoryCounts, clearInteraction]);

  const handleAddElement = (type: 'text' | 'data') => {
    let content = '固定文字';
    if (type === 'data') {
      if (isAdminMode || activeColumns.length === 0) {
        const input = window.prompt(
          '請輸入此資料欄位的標題（例如：姓名、單位、職稱）：',
          activeColumns[0] || '資料欄位',
        );
        if (input === null) return;
        const trimmed = input.trim();
        if (!trimmed) return;
        content = trimmed;
      } else {
        content = activeColumns[0];
      }
    }
    const count = badgeConfigRef.current.elements.length;
    const offset = (count % 6) * 12;
    const newElement = createBadgeElement({
      type,
      content,
      x: Math.min(Math.max(0, badgePxWidth - 120), 20 + offset),
      y: Math.min(Math.max(0, badgePxHeight - 40), 20 + offset),
      width: 120,
      height: 40,
      zIndex: count + 1,
    });
    commitBadgeConfig((prev) => ({
      ...prev,
      elements: normalizeZOrder([...prev.elements, newElement]),
    }));
    setSelectedId(newElement.id);
  };

  const handleUpdateElement = useCallback(
    (id: string, updates: Partial<BadgeElement>, replaceLast = false) => {
      commitBadgeConfig(
        (prev) => {
          const target = prev.elements.find((el) => el.id === id);
          if (!target) return prev;
          const changed = (Object.keys(updates) as (keyof BadgeElement)[]).some(
            (key) => target[key] !== updates[key],
          );
          if (!changed) return prev;
          return {
            ...prev,
            elements: prev.elements.map((el) => (el.id === id ? { ...el, ...updates } : el)),
          };
        },
        undefined,
        replaceLast,
      );
    },
    [commitBadgeConfig],
  );

  const handleDeleteElement = useCallback(
    (id: string) => {
      clearInteraction();
      commitBadgeConfig((prev) => {
        if (!prev.elements.some((el) => el.id === id)) return prev;
        return {
          ...prev,
          elements: normalizeZOrder(prev.elements.filter((el) => el.id !== id)),
        };
      });
      setSelectedId((curr) => (curr === id ? null : curr));
    },
    [commitBadgeConfig, clearInteraction],
  );

  const handleAddShape = (kind: ShapeKind) => {
    const count = badgeConfigRef.current.elements.length;
    const offset = (count % 6) * 10;
    const isLine = kind === 'line';
    const isWave = kind === 'wave';
    const width = isWave ? badgePxWidth : isLine ? 180 : 120;
    const height = isLine ? 16 : isWave ? 56 : kind === 'rect' ? 60 : 80;
    const newElement = createBadgeElement({
      type: 'shape',
      content: SHAPE_LABELS[kind],
      x: isWave ? 0 : Math.round((badgePxWidth - width) / 2) + offset,
      y: isWave ? badgePxHeight - height : Math.round((badgePxHeight - height) / 2) + offset,
      width,
      height,
      zIndex: count + 1,
      shapeKind: kind,
      fillColor: isLine ? 'transparent' : '#4f46e5',
      strokeColor: isLine ? '#4f46e5' : 'transparent',
      strokeWidth: isLine || isWave ? 4 : 0,
      strokeStyle: 'solid',
      borderRadius: kind === 'rect' ? 8 : 0,
      waveCount: 2,
      waveFill: true,
    });
    commitBadgeConfig((prev) => ({
      ...prev,
      elements: normalizeZOrder([...prev.elements, newElement]),
    }));
    setSelectedId(newElement.id);
    setShapeMenuOpen(false);
  };

  const handleDuplicateElement = useCallback(
    (id: string) => {
      const source = badgeConfigRef.current.elements.find((el) => el.id === id);
      if (!source) return;
      const { decoId: _decoId, ...rest } = source;
      const copy: BadgeElement = {
        ...rest,
        id: createId(),
        x: source.x + 12,
        y: source.y + 12,
        zIndex: badgeConfigRef.current.elements.length + 1,
      };
      commitBadgeConfig((prev) => ({
        ...prev,
        elements: normalizeZOrder([...prev.elements, copy]),
      }));
      setSelectedId(copy.id);
    },
    [commitBadgeConfig],
  );

  // 鍵盤快速鍵：方向鍵微調、Delete 刪除、Ctrl+D 複製、Ctrl+Z/Y Undo/Redo、Esc 取消選取
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isEditableTarget(e.target)) return;

      const mod = e.ctrlKey || e.metaKey;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }
      if (!selectedId) return;

      if (e.key === 'Escape') {
        clearInteraction();
        setSelectedId(null);
        return;
      }
      if (mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        handleDuplicateElement(selectedId);
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        handleDeleteElement(selectedId);
        return;
      }

      if (e.altKey || mod || isArrowNavigationTarget(e.target)) return;

      const step = e.shiftKey ? 10 : 1;
      const el = badgeConfigRef.current.elements.find((item) => item.id === selectedId);
      if (!el) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleUpdateElement(selectedId, { x: el.x - step }, e.repeat);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleUpdateElement(selectedId, { x: el.x + step }, e.repeat);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleUpdateElement(selectedId, { y: el.y - step }, e.repeat);
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleUpdateElement(selectedId, { y: el.y + step }, e.repeat);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    selectedId,
    clearInteraction,
    handleDeleteElement,
    handleDuplicateElement,
    handleUpdateElement,
    handleUndo,
    handleRedo,
  ]);

  const handleImageElementUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const { dataUrl, width, height } = await readImageFile(file);
      const curW = badgeConfigRef.current.width * SCALE;
      const curH = badgeConfigRef.current.height * SCALE;
      const initialScale = Math.min(1, curW / width, curH / height);
      const newElement = createBadgeElement({
        type: 'image',
        content: file.name,
        x: 20,
        y: 20,
        width: width * initialScale,
        height: height * initialScale,
        imageUrl: dataUrl,
        zIndex: badgeConfigRef.current.elements.length + 1,
        scale: initialScale,
        origWidth: width,
        origHeight: height,
      });
      commitBadgeConfig((prev) => ({
        ...prev,
        elements: normalizeZOrder([...prev.elements, newElement]),
      }));
      setSelectedId(newElement.id);
      setImageMenuOpen(false);
    } catch (err) {
      setTemplateMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '讀取圖片失敗',
      });
    }
  };

  const handleInsertLibraryImage = (item: ImageLibraryItem) => {
    const curW = badgeConfigRef.current.width * SCALE;
    const curH = badgeConfigRef.current.height * SCALE;
    // 常用小圖／Logo 預設最多佔畫布 45%（不放大超過原尺寸），置中插入方便微調
    const initialScale = Math.min(1, (curW * 0.45) / item.width, (curH * 0.45) / item.height);
    const w = Math.max(8, Math.round(item.width * initialScale * 10) / 10);
    const h = Math.max(8, Math.round(item.height * initialScale * 10) / 10);
    const newElement = createBadgeElement({
      type: 'image',
      content: item.label,
      x: Math.round(((curW - w) / 2) * 10) / 10,
      y: Math.round(((curH - h) / 2) * 10) / 10,
      width: w,
      height: h,
      imageUrl: getLibraryImageUrl(item.file),
      zIndex: badgeConfigRef.current.elements.length + 1,
      scale: initialScale,
      origWidth: item.width,
      origHeight: item.height,
    });
    commitBadgeConfig((prev) => ({
      ...prev,
      elements: normalizeZOrder([...prev.elements, newElement]),
    }));
    setSelectedId(newElement.id);
    setImageMenuOpen(false);
  };

  const handleAdminUploadLibraryImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file || libraryBusy) return;
    setLibraryError(null);
    try {
      const { dataUrl, width, height } = await readImageFile(file);
      const { ext, base64 } = extractUploadableImage(file, dataUrl);
      const defaultName = file.name.replace(/\.[^.]+$/, '').trim() || '常用圖片';
      const label = window.prompt('請輸入這張常用圖片的顯示名稱：', defaultName);
      if (label === null) return;
      setLibraryBusy(true);
      const { library } = await uploadLibraryImageToGas({
        label: label.trim() || defaultName,
        ext,
        base64,
        width,
        height,
        dataUrl,
      });
      setLibraryImages(library.images);
      setTemplateMsg({
        type: 'ok',
        text: `已新增常用圖片「${label.trim() || defaultName}」（約 1–3 分鐘對所有人生效）`,
      });
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : '上傳常用圖片失敗');
    } finally {
      setLibraryBusy(false);
    }
  };

  const handleAdminSyncLibrary = async () => {
    if (libraryBusy) return;
    setLibraryBusy(true);
    setLibraryError(null);
    try {
      const lib = await fetchAdminImageLibrary();
      setLibraryImages(lib.images);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : '同步圖庫失敗');
    } finally {
      setLibraryBusy(false);
    }
  };

  const handleAdminRenameLibraryImage = async (item: ImageLibraryItem) => {
    if (libraryBusy) return;
    const next = window.prompt('修改常用圖片名稱：', item.label);
    if (next === null) return;
    const trimmed = next.trim();
    if (!trimmed || trimmed === item.label) return;
    setLibraryBusy(true);
    setLibraryError(null);
    try {
      const lib = await renameLibraryImageInGas(item.id, trimmed);
      setLibraryImages(lib.images);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : '更名失敗');
    } finally {
      setLibraryBusy(false);
    }
  };

  const handleAdminMoveLibraryImage = async (id: string, dir: -1 | 1) => {
    if (libraryBusy || !libraryImages) return;
    const idx = libraryImages.findIndex((x) => x.id === id);
    const nextIdx = idx + dir;
    if (idx === -1 || nextIdx < 0 || nextIdx >= libraryImages.length) return;
    const reordered = [...libraryImages];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(nextIdx, 0, moved);
    setLibraryBusy(true);
    setLibraryError(null);
    try {
      const lib = await reorderLibraryImagesInGas(reordered.map((x) => x.id));
      setLibraryImages(lib.images);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : '調整順序失敗');
    } finally {
      setLibraryBusy(false);
    }
  };

  const handleAdminDeleteLibraryImage = async (item: ImageLibraryItem) => {
    if (libraryBusy) return;
    if (
      !window.confirm(
        `確定要從常用圖庫刪除「${item.label}」嗎？（已引用此圖片的現有模板可能會無法顯示該圖片）`,
      )
    ) {
      return;
    }
    setLibraryBusy(true);
    setLibraryError(null);
    try {
      const lib = await deleteLibraryImageInGas(item.id);
      setLibraryImages(lib.images);
    } catch (err) {
      setLibraryError(err instanceof Error ? err.message : '刪除圖片失敗');
    } finally {
      setLibraryBusy(false);
    }
  };

  const selectedElement = badgeConfig.elements.find((el) => el.id === selectedId);
  const invZoom = 1 / effectiveZoom;

  const guidesLayer = (
    <>
      {showGuides && (
        <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 1 }}>
          <div
            className="absolute top-0 bottom-0 left-1/2 border-l border-dashed border-indigo-400/40"
            style={{ borderLeftWidth: `${Math.max(0.5, invZoom)}px` }}
          />
          <div
            className="absolute left-0 right-0 top-1/2 border-t border-dashed border-indigo-400/40"
            style={{ borderTopWidth: `${Math.max(0.5, invZoom)}px` }}
          />
        </div>
      )}
      {badgeConfig.elements.length === 0 && !badgeConfig.backgroundImage && (
        <div
          className="absolute inset-0 flex items-center justify-center pointer-events-none px-4 text-center"
          style={{ zIndex: 1 }}
        >
          <p className="text-[11px] text-slate-400 leading-relaxed">
            點擊左側「文字 / 資料 / 圖片」新增元素，或在右側上傳背景圖片
          </p>
        </div>
      )}
    </>
  );

  const topLayer =
    snapGuides.x.length > 0 || snapGuides.y.length > 0 ? (
      <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 10000 }}>
        {snapGuides.x.map((gx, idx) => (
          <div
            key={`gx-${idx}`}
            className="absolute top-0 bottom-0 border-l border-rose-500"
            style={{
              left: `${gx}px`,
              borderLeftWidth: `${Math.max(0.75, 1.25 * invZoom)}px`,
            }}
          />
        ))}
        {snapGuides.y.map((gy, idx) => (
          <div
            key={`gy-${idx}`}
            className="absolute left-0 right-0 border-t border-rose-500"
            style={{
              top: `${gy}px`,
              borderTopWidth: `${Math.max(0.75, 1.25 * invZoom)}px`,
            }}
          />
        ))}
      </div>
    ) : null;

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
      {/* Left/Top Toolbar */}
      <div className="w-full lg:w-[72px] bg-white border-b lg:border-b-0 lg:border-r border-slate-200 flex flex-row lg:flex-col items-center justify-center lg:justify-start py-1.5 lg:py-3 gap-1 lg:gap-1.5 z-10 shrink-0 px-2 lg:px-1.5">
        <button
          type="button"
          onClick={() => handleAddElement('text')}
          className="flex flex-col items-center justify-center gap-0.5 w-14 lg:w-full py-1.5 lg:py-2 text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-xl transition-colors cursor-pointer"
          title="新增文字方塊"
          aria-label="新增文字方塊"
        >
          <Type size={18} />
          <span className="text-[10px] font-medium">文字</span>
        </button>
        <button
          type="button"
          onClick={() => handleAddElement('data')}
          className="flex flex-col items-center justify-center gap-0.5 w-14 lg:w-full py-1.5 lg:py-2 text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-xl transition-colors cursor-pointer"
          title="新增資料方塊"
          aria-label="新增資料方塊"
        >
          <Database size={18} />
          <span className="text-[10px] font-medium">資料</span>
        </button>
        {/* 圖片選單（上傳本機圖片 ＋ 常用圖片庫） */}
        <div className="relative lg:w-full" ref={imageMenuRef}>
          <input
            ref={localImageInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={handleImageElementUpload}
          />
          {isAdminMode && (
            <input
              ref={libraryUploadInputRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
              className="hidden"
              onChange={handleAdminUploadLibraryImage}
            />
          )}
          <button
            type="button"
            onClick={() => {
              setShapeMenuOpen(false);
              setImageMenuOpen((v) => !v);
            }}
            aria-expanded={imageMenuOpen}
            aria-label="插入圖片物件"
            title="插入圖片（上傳本機或挑選常用圖庫）"
            className={`flex flex-col items-center justify-center gap-0.5 w-14 lg:w-full py-1.5 lg:py-2 rounded-xl transition-colors cursor-pointer ${
              imageMenuOpen
                ? 'bg-indigo-50 text-indigo-700'
                : 'text-slate-600 hover:text-indigo-700 hover:bg-indigo-50'
            }`}
          >
            <ImageIcon size={18} />
            <span className="text-[10px] font-medium">圖片</span>
          </button>

          {imageMenuOpen && (
            <div
              role="dialog"
              aria-label="插入圖片"
              className="absolute top-full lg:top-0 left-1/2 -translate-x-1/2 lg:translate-x-0 lg:left-full mt-1.5 lg:mt-0 lg:ml-2 w-[min(18rem,calc(100vw-1rem))] lg:w-72 bg-white border border-slate-200 rounded-xl shadow-xl p-2.5 z-[9999] space-y-2.5"
            >
              <button
                type="button"
                onClick={() => localImageInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold transition-colors cursor-pointer shadow-xs"
              >
                <Upload size={14} />
                <span>上傳本機圖片…</span>
              </button>

              <div className="border-t border-slate-100 pt-2 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-semibold text-slate-600">常用圖片庫</span>
                  {isAdminMode && (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={libraryBusy}
                        onClick={handleAdminSyncLibrary}
                        title="從 GitHub 同步最新常用圖庫"
                        aria-label="同步常用圖庫"
                        className="p-1 rounded text-amber-800 hover:bg-amber-100 disabled:opacity-40 cursor-pointer"
                      >
                        <RefreshCw size={12} className={libraryBusy ? 'animate-spin' : ''} />
                      </button>
                      <button
                        type="button"
                        disabled={libraryBusy}
                        onClick={() => libraryUploadInputRef.current?.click()}
                        className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-amber-300 bg-amber-50 hover:bg-amber-100 disabled:opacity-50 text-[10px] font-semibold text-amber-900 cursor-pointer"
                      >
                        <Plus size={11} />
                        <span>新增圖庫圖片</span>
                      </button>
                    </div>
                  )}
                </div>

                {libraryError && (
                  <p role="alert" className="text-[11px] text-rose-600 bg-rose-50 border border-rose-200 rounded-md px-2 py-1">
                    {libraryError}
                  </p>
                )}

                {libraryLoading ? (
                  <div className="py-5 flex items-center justify-center gap-1.5 text-xs text-slate-400">
                    <Loader2 size={14} className="animate-spin" />
                    <span>載入圖片庫中…</span>
                  </div>
                ) : !libraryImages || libraryImages.length === 0 ? (
                  <p className="py-4 text-center text-[11px] text-slate-400">
                    {isAdminMode
                      ? '尚無常用圖片，可點上方「新增圖庫圖片」上傳（單張上限 1 MB）'
                      : '目前尚無常用圖片'}
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5 max-h-60 overflow-y-auto thin-scroll pr-0.5">
                    {libraryImages.map((item, idx) => (
                      <div key={item.id} className="flex flex-col items-center gap-1">
                        <button
                          type="button"
                          disabled={libraryBusy}
                          onClick={() => handleInsertLibraryImage(item)}
                          title={`插入「${item.label}」（${item.width}×${item.height}）`}
                          className="group w-full flex flex-col items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <span
                            className="w-full h-12 rounded-md border border-slate-200 group-hover:border-indigo-400 overflow-hidden flex items-center justify-center p-1 transition-colors"
                            style={{
                              backgroundColor: '#f1f5f9',
                              backgroundImage:
                                'linear-gradient(45deg, #e2e8f0 25%, transparent 25%, transparent 75%, #e2e8f0 75%, #e2e8f0), linear-gradient(45deg, #e2e8f0 25%, transparent 25%, transparent 75%, #e2e8f0 75%, #e2e8f0)',
                              backgroundPosition: '0 0, 5px 5px',
                              backgroundSize: '10px 10px',
                            }}
                          >
                            <img
                              src={resolveImageUrl(getLibraryImageUrl(item.file))}
                              alt={item.label}
                              loading="lazy"
                              decoding="async"
                              className="max-w-full max-h-full object-contain pointer-events-none"
                            />
                          </span>
                          <span className="text-[10px] leading-tight text-slate-600 group-hover:text-indigo-700 truncate w-full text-center">
                            {item.label}
                          </span>
                        </button>

                        {isAdminMode && (
                          <div className="flex items-center justify-center gap-0.5 bg-amber-50 border border-amber-200 rounded px-0.5 py-0.5 w-full">
                            <button
                              type="button"
                              disabled={libraryBusy}
                              onClick={() => handleAdminRenameLibraryImage(item)}
                              title={`改名「${item.label}」`}
                              aria-label={`改名圖片「${item.label}」`}
                              className="p-0.5 text-amber-800 hover:bg-amber-200/70 rounded disabled:opacity-30 cursor-pointer"
                            >
                              <Pencil size={10} />
                            </button>
                            <button
                              type="button"
                              disabled={libraryBusy || idx === 0}
                              onClick={() => handleAdminMoveLibraryImage(item.id, -1)}
                              title="往前移動"
                              aria-label={`前移圖片「${item.label}」`}
                              className="p-0.5 text-amber-800 hover:bg-amber-200/70 rounded disabled:opacity-30 cursor-pointer disabled:cursor-default"
                            >
                              <ChevronLeft size={10} />
                            </button>
                            <button
                              type="button"
                              disabled={libraryBusy || idx === libraryImages.length - 1}
                              onClick={() => handleAdminMoveLibraryImage(item.id, 1)}
                              title="往後移動"
                              aria-label={`後移圖片「${item.label}」`}
                              className="p-0.5 text-amber-800 hover:bg-amber-200/70 rounded disabled:opacity-30 cursor-pointer disabled:cursor-default"
                            >
                              <ChevronRight size={10} />
                            </button>
                            <button
                              type="button"
                              disabled={libraryBusy}
                              onClick={() => handleAdminDeleteLibraryImage(item)}
                              title={`刪除「${item.label}」`}
                              aria-label={`刪除圖片「${item.label}」`}
                              className="p-0.5 text-rose-600 hover:bg-rose-100 rounded disabled:opacity-30 cursor-pointer"
                            >
                              <Trash2 size={10} />
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 形狀選單 */}
        <div className="relative lg:w-full" ref={shapeMenuRef}>
          <button
            type="button"
            onClick={() => {
              setImageMenuOpen(false);
              setShapeMenuOpen((v) => !v);
            }}
            aria-expanded={shapeMenuOpen}
            aria-label="新增形狀"
            title="新增形狀"
            className={`flex flex-col items-center justify-center gap-0.5 w-14 lg:w-full py-1.5 lg:py-2 rounded-xl transition-colors cursor-pointer ${
              shapeMenuOpen
                ? 'bg-indigo-50 text-indigo-700'
                : 'text-slate-600 hover:text-indigo-700 hover:bg-indigo-50'
            }`}
          >
            <Shapes size={18} />
            <span className="text-[10px] font-medium">形狀</span>
          </button>

          {shapeMenuOpen && (
            <div
              role="menu"
              aria-label="選擇形狀"
              className="absolute top-full lg:top-0 left-0 lg:left-full mt-1.5 lg:mt-0 lg:ml-2 w-40 bg-white border border-slate-200 rounded-xl shadow-xl p-1.5 z-[9999] space-y-0.5"
            >
              {(
                [
                  { kind: 'line', icon: Minus },
                  { kind: 'rect', icon: Square },
                  { kind: 'ellipse', icon: Circle },
                  { kind: 'triangle', icon: Triangle },
                  { kind: 'wave', icon: Waves },
                ] as const
              ).map(({ kind, icon: Icon }) => (
                <button
                  key={kind}
                  type="button"
                  role="menuitem"
                  onClick={() => handleAddShape(kind)}
                  className="w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700 transition-colors cursor-pointer"
                >
                  <Icon size={15} />
                  <span>{SHAPE_LABELS[kind]}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="w-px h-7 lg:w-9 lg:h-px bg-slate-200 mx-1 lg:mx-0 lg:my-1" />

        <button
          type="button"
          onClick={handleUndo}
          disabled={historyCounts.past === 0}
          className={`flex flex-col items-center justify-center gap-0.5 w-12 lg:w-full py-1.5 lg:py-2 rounded-xl transition-colors ${
            historyCounts.past === 0
              ? 'text-slate-300 cursor-not-allowed'
              : 'text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 cursor-pointer'
          }`}
          title="復原 (Ctrl+Z)"
          aria-label="復原"
        >
          <Undo2 size={17} />
          <span className="text-[10px] font-medium">復原</span>
        </button>
        <button
          type="button"
          onClick={handleRedo}
          disabled={historyCounts.future === 0}
          className={`flex flex-col items-center justify-center gap-0.5 w-12 lg:w-full py-1.5 lg:py-2 rounded-xl transition-colors ${
            historyCounts.future === 0
              ? 'text-slate-300 cursor-not-allowed'
              : 'text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 cursor-pointer'
          }`}
          title="重做 (Ctrl+Y / Ctrl+Shift+Z)"
          aria-label="重做"
        >
          <Redo2 size={17} />
          <span className="text-[10px] font-medium">重做</span>
        </button>
      </div>

      {/* Main Editor Column */}
      <div className="flex-1 min-h-0 flex flex-col overflow-hidden min-w-0">
        {/* Compact Canvas Bar */}
        <div className="bg-white border-b border-slate-200 px-3 lg:px-4 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          <div className="flex items-center gap-1.5">
            {adminPreviewData !== null ? (
              <span className="text-amber-700 font-medium">預覽：模板示範資料</span>
            ) : previewRows.length > 0 ? (
              <>
                <span className="text-slate-500">預覽</span>
                <button
                  type="button"
                  onClick={() => setPreviewIdx((i) => Math.max(0, i - 1))}
                  disabled={safePreviewIdx === 0}
                  className="p-1 rounded border border-slate-300 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  aria-label="上一筆資料"
                >
                  <ChevronLeft size={14} />
                </button>
                <span className="tabular-nums font-medium text-slate-700 min-w-[6ch] text-center">
                  {safePreviewIdx + 1} / {previewRows.length}
                </span>
                <button
                  type="button"
                  onClick={() => setPreviewIdx((i) => Math.min(previewRows.length - 1, i + 1))}
                  disabled={safePreviewIdx >= previewRows.length - 1}
                  className="p-1 rounded border border-slate-300 hover:bg-slate-50 disabled:opacity-40 cursor-pointer"
                  aria-label="下一筆資料"
                >
                  <ChevronRight size={14} />
                </button>
              </>
            ) : excelData.length > 0 ? (
              <span className="text-amber-700">未勾選任何名單</span>
            ) : (
              <span className="text-slate-400">尚未匯入名單</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowGuides((v) => !v)}
              aria-pressed={showGuides}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs transition-colors cursor-pointer ${
                showGuides
                  ? 'bg-indigo-50 border-indigo-200 text-indigo-700'
                  : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
              }`}
              title="顯示中心對齊參考線（不影響輸出）"
            >
              <Grid2x2 size={13} />
              <span className="hidden sm:inline">參考線</span>
            </button>
            <select
              id="zoom-select"
              aria-label="畫布縮放"
              value={zoomMode === 'fit' ? 'fit' : isPresetZoom ? String(zoomMode) : 'custom'}
              onChange={(e) => {
                const v = e.target.value;
                if (v === 'fit') setZoomMode('fit');
                else if (v !== 'custom') setZoomMode(Number(v));
              }}
              className="border border-slate-300 rounded-md px-2 py-1 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            >
              <option value="fit">符合視窗</option>
              {ZOOM_PRESETS.map((pct) => (
                <option key={pct} value={String(pct)}>
                  {pct}%
                </option>
              ))}
              {!isPresetZoom && zoomMode !== 'fit' && <option value="custom">自訂</option>}
            </select>
            <div className="inline-flex items-center border border-slate-300 rounded-md bg-white overflow-hidden focus-within:ring-2 focus-within:ring-indigo-500/30 focus-within:border-indigo-500">
              <NumberInput
                id="zoom-custom"
                aria-label="自訂顯示比例 (%)"
                min={25}
                max={400}
                step={1}
                decimals={0}
                value={displayPct}
                onChange={(val) => setZoomMode(val)}
                className="w-12 px-1.5 py-1 text-xs text-right tabular-nums bg-transparent focus:outline-none"
              />
              <span className="pr-1.5 text-[11px] text-slate-400 select-none">%</span>
            </div>
            <span className="text-slate-400 hidden sm:inline tabular-nums">
              {badgeConfig.width}×{badgeConfig.height} mm
            </span>
          </div>
        </div>

        {missingDataFields.length > 0 && (
          <div
            role="status"
            className="bg-amber-50 border-b border-amber-200 px-3 lg:px-4 py-1.5 text-xs text-amber-800 shrink-0"
          >
            部分資料欄位未對應或已停用（{missingDataFields.join('、')}），輸出時將留空。
          </div>
        )}

        {/* Main Editor Area */}
        <div
          ref={viewportRef}
          className="flex-1 min-h-0 overflow-auto thin-scroll canvas-workspace flex p-6 lg:p-8 relative"
          onPointerDown={() => {
            clearInteraction();
            setSelectedId(null);
          }}
        >
          <div
            className="m-auto shadow-[0_12px_36px_-12px_rgba(15,23,42,0.24)] ring-1 ring-slate-900/5 bg-white"
            style={{
              width: `${badgePxWidth * effectiveZoom}px`,
              height: `${badgePxHeight * effectiveZoom}px`,
              position: 'relative',
              flexShrink: 0,
            }}
          >
            <div
              style={{
                width: `${badgePxWidth}px`,
                height: `${badgePxHeight}px`,
                transform: `scale(${effectiveZoom})`,
                transformOrigin: 'top left',
              }}
            >
              <BadgeSurface
                badgeConfig={badgeConfig}
                data={previewData}
                missingFieldMode="bracket"
                guidesLayer={guidesLayer}
                topLayer={topLayer}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  clearInteraction();
                  setSelectedId(null);
                }}
                overlayLayer={(() => {
                  if (!selectedElement) return null;
                  const el = selectedElement;
                  const canResize = el.type !== 'image';
                  const isTriangle = el.type === 'shape' && el.shapeKind === 'triangle';
                  const activePatch =
                    elementDraft && elementDraft.id === el.id ? elementDraft.patch : null;
                  const dragPos = dragPreview && dragPreview.id === el.id ? dragPreview : null;
                  const box: BadgeElement = {
                    ...el,
                    ...activePatch,
                    ...(dragPos ? { x: dragPos.x, y: dragPos.y } : {}),
                  };
                  const rotation = el.rotation ?? 0;
                  const apexPct = Math.max(0, Math.min(100, box.triangleApex ?? 50));
                  const isBottomWhileMultiple =
                    badgeConfig.elements.length > 1 && el.zIndex < badgeConfig.elements.length;
                  const selAabb = getRotatedAABB(box, rotation);
                  const placeTagBelow = selAabb.y < 28 * invZoom;
                  const cornerHit = Math.min(12 * invZoom, box.width * 0.25, box.height * 0.25);
                  const handleSize = Math.min(8 * invZoom, Math.max(3, Math.min(box.width, box.height) * 0.35));
                  const edgeOut = 3 * invZoom;
                  const edgeInY = Math.min(3 * invZoom, box.height / 4);
                  const edgeInX = Math.min(3 * invZoom, box.width / 4);
                  const strokeW = Math.max(1, 2 * invZoom);
                  const whiteHaloW = strokeW + Math.max(0.75, 1.25 * invZoom);
                  const borderW = Math.max(0.75, 1.5 * invZoom);

                  const startResize = (dir: ResizeHandleDir) => (e: React.PointerEvent) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    e.preventDefault();
                    resizeCleanupRef.current?.();
                    setSelectedId(el.id);

                    const pointerId = e.pointerId;
                    const start: ResizeRect = { x: el.x, y: el.y, width: el.width, height: el.height };
                    const startX = e.clientX;
                    const startY = e.clientY;
                    const zoom = effectiveZoom;
                    let latest = start;
                    let moved = false;

                    const onMove = (ev: PointerEvent) => {
                      if (ev.pointerId !== pointerId) return;
                      const dx = (ev.clientX - startX) / zoom;
                      const dy = (ev.clientY - startY) / zoom;
                      latest = computeRotatedResize(start, rotation, dir, dx, dy);
                      moved = true;
                      setElementDraft({ id: el.id, patch: latest });
                    };

                    const cleanup = () => {
                      window.removeEventListener('pointermove', onMove);
                      window.removeEventListener('pointerup', onUp);
                      window.removeEventListener('pointercancel', onCancel);
                      if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null;
                    };

                    const onUp = (ev: PointerEvent) => {
                      if (ev.pointerId !== pointerId) return;
                      cleanup();
                      setElementDraft(null);
                      if (moved) handleUpdateElement(el.id, latest);
                    };

                    const onCancel = (ev: PointerEvent) => {
                      if (ev.pointerId !== pointerId) return;
                      cleanup();
                      setElementDraft(null);
                    };

                    resizeCleanupRef.current = cleanup;
                    window.addEventListener('pointermove', onMove);
                    window.addEventListener('pointerup', onUp);
                    window.addEventListener('pointercancel', onCancel);
                  };

                  const startApexDrag = (e: React.PointerEvent) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    e.preventDefault();
                    resizeCleanupRef.current?.();
                    setSelectedId(el.id);

                    const pointerId = e.pointerId;
                    const startApex = Math.max(0, Math.min(100, el.triangleApex ?? 50));
                    const startX = e.clientX;
                    const startY = e.clientY;
                    const zoom = effectiveZoom;
                    const width = Math.max(4, el.width);
                    const rad = (rotation * Math.PI) / 180;
                    const cos = Math.cos(rad);
                    const sin = Math.sin(rad);
                    let latest = startApex;
                    let moved = false;

                    const onMove = (ev: PointerEvent) => {
                      if (ev.pointerId !== pointerId) return;
                      const dx = (ev.clientX - startX) / zoom;
                      const dy = (ev.clientY - startY) / zoom;
                      const du = dx * cos + dy * sin;
                      latest = Math.max(0, Math.min(100, Math.round(startApex + (du / width) * 100)));
                      moved = true;
                      setElementDraft({ id: el.id, patch: { triangleApex: latest } });
                    };

                    const cleanup = () => {
                      window.removeEventListener('pointermove', onMove);
                      window.removeEventListener('pointerup', onUp);
                      window.removeEventListener('pointercancel', onCancel);
                      if (resizeCleanupRef.current === cleanup) resizeCleanupRef.current = null;
                    };

                    const onUp = (ev: PointerEvent) => {
                      if (ev.pointerId !== pointerId) return;
                      cleanup();
                      setElementDraft(null);
                      if (moved) handleUpdateElement(el.id, { triangleApex: latest });
                    };

                    const onCancel = (ev: PointerEvent) => {
                      if (ev.pointerId !== pointerId) return;
                      cleanup();
                      setElementDraft(null);
                    };

                    resizeCleanupRef.current = cleanup;
                    window.addEventListener('pointermove', onMove);
                    window.addEventListener('pointerup', onUp);
                    window.addEventListener('pointercancel', onCancel);
                  };

                  const handleBindings = (dir: ResizeHandleDir) => ({
                    'data-resize-handle': dir,
                    onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
                    onTouchStart: (e: React.TouchEvent) => e.stopPropagation(),
                    onPointerDown: startResize(dir),
                  });

                  const edgeHandles: {
                    dir: ResizeHandleDir;
                    style: React.CSSProperties;
                    showPill: boolean;
                    pillStyle: React.CSSProperties;
                  }[] = [
                    {
                      dir: 'top',
                      style: { top: -edgeOut, left: 0, right: 0, height: edgeOut + edgeInY },
                      showPill: box.width >= 24 * invZoom,
                      pillStyle: {
                        width: Math.min(16 * invZoom, box.width * 0.4),
                        height: 6 * invZoom,
                        top: edgeOut - 3 * invZoom,
                      },
                    },
                    {
                      dir: 'bottom',
                      style: { bottom: -edgeOut, left: 0, right: 0, height: edgeOut + edgeInY },
                      showPill: box.width >= 24 * invZoom,
                      pillStyle: {
                        width: Math.min(16 * invZoom, box.width * 0.4),
                        height: 6 * invZoom,
                        bottom: edgeOut - 3 * invZoom,
                      },
                    },
                    {
                      dir: 'left',
                      style: { left: -edgeOut, top: 0, bottom: 0, width: edgeOut + edgeInX },
                      showPill: box.height >= 24 * invZoom,
                      pillStyle: {
                        height: Math.min(16 * invZoom, box.height * 0.4),
                        width: 6 * invZoom,
                        left: edgeOut - 3 * invZoom,
                      },
                    },
                    {
                      dir: 'right',
                      style: { right: -edgeOut, top: 0, bottom: 0, width: edgeOut + edgeInX },
                      showPill: box.height >= 24 * invZoom,
                      pillStyle: {
                        height: Math.min(16 * invZoom, box.height * 0.4),
                        width: 6 * invZoom,
                        right: edgeOut - 3 * invZoom,
                      },
                    },
                  ];

                  const cornerHandles: { dir: ResizeHandleDir; style: React.CSSProperties }[] = [
                    { dir: 'topLeft', style: { top: -cornerHit / 2, left: -cornerHit / 2 } },
                    { dir: 'topRight', style: { top: -cornerHit / 2, right: -cornerHit / 2 } },
                    { dir: 'bottomLeft', style: { bottom: -cornerHit / 2, left: -cornerHit / 2 } },
                    { dir: 'bottomRight', style: { bottom: -cornerHit / 2, right: -cornerHit / 2 } },
                  ];

                  return (
                    <div
                      className="pointer-events-none absolute inset-0"
                      style={{ zIndex: 20, overflow: 'visible' }}
                    >
                      {/* 正向選取標籤（依旋轉後 AABB 定位，不隨元素旋轉倒立） */}
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute flex items-center whitespace-nowrap rounded bg-indigo-600 text-white font-semibold shadow-sm"
                        style={{
                          left: `${selAabb.x}px`,
                          top: placeTagBelow
                            ? `${selAabb.y + selAabb.height + 6 * invZoom}px`
                            : `${selAabb.y - 6 * invZoom}px`,
                          transform: placeTagBelow ? undefined : 'translateY(-100%)',
                          fontSize: `${11 * invZoom}px`,
                          lineHeight: 1.2,
                          padding: `${2.5 * invZoom}px ${6 * invZoom}px`,
                        }}
                      >
                        {isBottomWhileMultiple
                          ? `選取中 · #${el.zIndex}（暫置頂）`
                          : `選取中 · #${el.zIndex}`}
                      </div>

                      {/* 選取外框與控制點置於 overflow: hidden 之外，貼邊/超界仍可操作 */}
                      <div
                        className="pointer-events-none absolute"
                        style={{
                          left: `${box.x}px`,
                          top: `${box.y}px`,
                          width: `${box.width}px`,
                          height: `${box.height}px`,
                          transform: rotation ? `rotate(${rotation}deg)` : undefined,
                          transformOrigin: 'center center',
                          boxShadow: `0 0 0 ${strokeW}px #4f46e5, 0 0 0 ${whiteHaloW}px rgba(255,255,255,0.92), 0 ${6 * invZoom}px ${18 * invZoom}px rgba(15,23,42,0.22)`,
                        }}
                      >
                        {canResize && (
                          <>
                            {edgeHandles.map(({ dir, style, showPill, pillStyle }) => (
                              <div
                                key={dir}
                                {...handleBindings(dir)}
                                className="absolute flex items-center justify-center pointer-events-auto touch-none"
                                style={{
                                  ...style,
                                  zIndex: 1,
                                  cursor: getRotatedResizeCursor(dir, rotation),
                                }}
                              >
                                {showPill && (
                                  <span
                                    aria-hidden="true"
                                    className="pointer-events-none absolute bg-white"
                                    style={{
                                      ...pillStyle,
                                      border: `${borderW}px solid #4f46e5`,
                                      borderRadius: '999px',
                                      boxSizing: 'border-box',
                                    }}
                                  />
                                )}
                              </div>
                            ))}

                            {cornerHandles.map(({ dir, style }) => (
                              <div
                                key={dir}
                                {...handleBindings(dir)}
                                className="absolute flex items-center justify-center pointer-events-auto touch-none"
                                style={{
                                  ...style,
                                  width: `${cornerHit}px`,
                                  height: `${cornerHit}px`,
                                  zIndex: 2,
                                  cursor: getRotatedResizeCursor(dir, rotation),
                                }}
                              >
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none bg-white block"
                                  style={{
                                    width: `${handleSize}px`,
                                    height: `${handleSize}px`,
                                    border: `${borderW}px solid #4f46e5`,
                                    borderRadius: `${2 * invZoom}px`,
                                    boxSizing: 'border-box',
                                  }}
                                />
                              </div>
                            ))}

                            {isTriangle && (
                              <div
                                data-triangle-apex-handle
                                title={`拖曳調整頂點位置 (${apexPct}%)`}
                                onMouseDown={(e) => e.stopPropagation()}
                                onTouchStart={(e) => e.stopPropagation()}
                                onPointerDown={startApexDrag}
                                className="absolute flex items-center justify-center pointer-events-auto touch-none"
                                style={{
                                  left: `${apexPct}%`,
                                  top: `${Math.min(8 * invZoom, box.height * 0.25)}px`,
                                  width: `${16 * invZoom}px`,
                                  height: `${16 * invZoom}px`,
                                  transform: 'translate(-50%, -50%)',
                                  zIndex: 3,
                                  cursor: getRotatedResizeCursor('right', rotation),
                                }}
                              >
                                <span
                                  aria-hidden="true"
                                  className="pointer-events-none block shadow-sm"
                                  style={{
                                    width: `${8.5 * invZoom}px`,
                                    height: `${8.5 * invZoom}px`,
                                    backgroundColor: '#f59e0b',
                                    border: `${borderW}px solid #ffffff`,
                                    borderRadius: `${1.5 * invZoom}px`,
                                    transform: 'rotate(45deg)',
                                    boxSizing: 'border-box',
                                  }}
                                />
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    </div>
                  );
                })()}
                renderElement={(el, displayText) => {
                  const isSelected = el.id === selectedId;
                  const activePatch =
                    elementDraft && elementDraft.id === el.id ? elementDraft.patch : null;
                  const renderedEl = activePatch ? { ...el, ...activePatch } : el;
                  const box = renderedEl;
                  const rotation = el.rotation ?? 0;
                  const moveThreshold = 2 * invZoom;
                  const snapAt = (x: number, y: number) => {
                    const movingAabb = getRotatedAABB(
                      { x, y, width: el.width, height: el.height },
                      rotation,
                    );
                    const otherAabbs = badgeConfigRef.current.elements
                      .filter((o) => o.id !== el.id)
                      .map((o) => getRotatedAABB(o, o.rotation ?? 0));
                    const snap = computeSnap(
                      movingAabb,
                      badgePxWidth,
                      badgePxHeight,
                      otherAabbs,
                      5 * invZoom,
                    );
                    return {
                      x: snap.x - (movingAabb.x - x),
                      y: snap.y - (movingAabb.y - y),
                      guidesX: snap.guidesX,
                      guidesY: snap.guidesY,
                    };
                  };

                  return (
                    <Rnd
                      scale={effectiveZoom}
                      size={{ width: box.width, height: box.height }}
                      position={{ x: box.x, y: box.y }}
                      minWidth={4}
                      minHeight={4}
                      enableResizing={false}
                      cancel="[data-resize-handle], [data-triangle-apex-handle]"
                      onDragStart={() => {
                        dragMovedRef.current = false;
                        setDragPreview(null);
                        setSelectedId(el.id);
                      }}
                      onDrag={(_e, d) => {
                        if (
                          !dragMovedRef.current &&
                          Math.abs(d.x - el.x) < moveThreshold &&
                          Math.abs(d.y - el.y) < moveThreshold
                        ) {
                          return;
                        }
                        dragMovedRef.current = true;
                        setDragPreview({ id: el.id, x: d.x, y: d.y });
                        if (!showGuides) {
                          if (snapGuides.x.length || snapGuides.y.length) {
                            setSnapGuides({ x: [], y: [] });
                          }
                          return;
                        }
                        const snap = snapAt(d.x, d.y);
                        setSnapGuides((prev) =>
                          prev.x.length === snap.guidesX.length &&
                          prev.y.length === snap.guidesY.length &&
                          prev.x.every((v, i) => v === snap.guidesX[i]) &&
                          prev.y.every((v, i) => v === snap.guidesY[i])
                            ? prev
                            : { x: snap.guidesX, y: snap.guidesY },
                        );
                      }}
                      onDragStop={(_e, d) => {
                        setSnapGuides({ x: [], y: [] });
                        setDragPreview(null);
                        if (!dragMovedRef.current) return;
                        dragMovedRef.current = false;
                        const pos = showGuides ? snapAt(d.x, d.y) : d;
                        handleUpdateElement(el.id, { x: Math.round(pos.x), y: Math.round(pos.y) });
                      }}
                      style={{
                        zIndex: isSelected ? 9999 : Math.max(1, el.zIndex),
                        pointerEvents: 'none',
                      }}
                    >
                      {/* 內層旋轉容器：視覺與點選範圍皆隨 rotate() 同步 */}
                      <div
                        onPointerDown={(e: React.PointerEvent) => {
                          e.stopPropagation();
                          setSelectedId(el.id);
                        }}
                        className={`w-full h-full relative ${
                          isSelected ? '' : 'hover:ring-1 hover:ring-slate-400/70'
                        }`}
                        style={{
                          pointerEvents: 'auto',
                          cursor: 'move',
                          transform: rotation ? `rotate(${rotation}deg)` : undefined,
                          transformOrigin: 'center center',
                        }}
                      >
                        <ElementContent element={renderedEl} displayText={displayText} />
                      </div>
                    </Rnd>
                  );
                }}
              />
            </div>
          </div>
        </div>
      </div>

      <Step2Inspector
        badgeConfig={badgeConfig}
        printConfig={printConfig}
        columns={activeColumns}
        hasExcelData={excelData.length > 0}
        previewData={previewData}
        editingTargetLabel={editingTargetLabel}
        shapeDecos={shapeDecos}
        isAdminMode={isAdminMode}
        onAdminPackDeco={onAdminPackDeco}
        onAdminEditDeco={onAdminEditDeco}
        onAdminDeleteDeco={onAdminDeleteDeco}
        onAdminMoveDeco={onAdminMoveDeco}
        selectedElement={selectedElement}
        allFontOptions={allFontOptions}
        templateMsg={templateMsg}
        onSetTemplateMsg={setTemplateMsg}
        onSelectElement={setSelectedId}
        onCommitBadgeConfig={commitBadgeConfig}
        onUpdateElement={handleUpdateElement}
        onDeleteElement={handleDeleteElement}
        onDuplicateElement={handleDuplicateElement}
        onAddCustomFont={onAddCustomFont}
        onStepChange={(step) => updateState({ step })}
      />
    </div>
  );
}
