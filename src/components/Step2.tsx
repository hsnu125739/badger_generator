import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { Rnd } from 'react-rnd';
import {
  Settings,
  Type,
  Database,
  Image as ImageIcon,
  Trash2,
  ArrowRight,
  ArrowLeft,
  AlignLeft,
  AlignCenter,
  AlignRight,
  AlignJustify,
  AlignHorizontalJustifyCenter,
  AlignVerticalJustifyCenter,
  AlignStartVertical,
  AlignEndVertical,
  AlignStartHorizontal,
  AlignEndHorizontal,
  Copy,
  Undo2,
  Redo2,
  Download,
  Upload,
  RotateCcw,
  Layers,
  ChevronLeft,
  ChevronRight,
  ArrowUp,
  ArrowDown,
  ArrowUpToLine,
  ArrowDownToLine,
  Grid2x2,
  Shapes,
  Minus,
  Square,
  Circle,
  Triangle,
  Waves,
  Scan,
} from 'lucide-react';
import type {
  AppState,
  BadgeConfig,
  BadgeElement,
  ShapeKind,
  StrokeStyle,
  TextOverflowMode,
} from '../types.ts';
import type { UpdateStateFn } from '../App.tsx';
import ElementContent from './ElementContent.tsx';
import NumberInput from './NumberInput.tsx';
import ColorPicker from './ColorPicker.tsx';
import {
  BADGE_PRESETS,
  FONT_OPTIONS,
  INITIAL_BADGE_CONFIG,
  SCALE,
  SHAPE_LABELS,
  computeSnap,
  createId,
  getBackgroundStyles,
  moveElementLayer,
  normalizeZOrder,
  parseTemplateJson,
  type LayerAction,
} from '../utils/badge.ts';
import {
  EXTENDED_FONT_OPTIONS,
  ensureFontLoaded,
  ensureFontsLoaded,
  loadLocalFontFile,
  type FontOption,
} from '../utils/fonts.ts';

interface Props {
  state: AppState;
  updateState: UpdateStateFn;
  customFonts: FontOption[];
  onAddCustomFont: (font: FontOption) => void;
}

const MAX_HISTORY = 50;
const ZOOM_OPTIONS: ('fit' | number)[] = ['fit', 0.5, 0.75, 1, 1.25, 1.5, 2];

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    target.isContentEditable
  );
}

export default function Step2({ state, updateState, customFonts, onAddCustomFont }: Props) {
  const { badgeConfig, columns, excelData, selectedRowIndices } = state;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [previewIdx, setPreviewIdx] = useState(0);
  const [zoomMode, setZoomMode] = useState<'fit' | number>('fit');
  const [fitZoom, setFitZoom] = useState(1);
  const [showGuides, setShowGuides] = useState(true);
  const [showPrintGuides, setShowPrintGuides] = useState(false);
  const [shapeMenuOpen, setShapeMenuOpen] = useState(false);
  const [snapGuides, setSnapGuides] = useState<{ x: number[]; y: number[] }>({ x: [], y: [] });
  const [templateMsg, setTemplateMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [historyCounts, setHistoryCounts] = useState({ past: 0, future: 0 });
  const historyRef = useRef<{ past: BadgeConfig[]; future: BadgeConfig[] }>({
    past: [],
    future: [],
  });
  const viewportRef = useRef<HTMLDivElement>(null);
  const shapeMenuRef = useRef<HTMLDivElement>(null);
  const badgeConfigRef = useRef(badgeConfig);
  badgeConfigRef.current = badgeConfig;

  const allFontOptions = useMemo(
    () => [...EXTENDED_FONT_OPTIONS, ...customFonts],
    [customFonts],
  );

  // 進入 Step 2 或匯入範本時按需載入已使用的雲端字型
  useEffect(() => {
    const families = badgeConfig.elements
      .filter((el) => el.type === 'text' || el.type === 'data')
      .map((el) => el.fontFamily);
    if (families.length > 0) {
      void ensureFontsLoaded(families);
    }
  }, [badgeConfig.elements]);

  // 點擊外部或 Esc 關閉形狀選擇選單
  useEffect(() => {
    if (!shapeMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (shapeMenuRef.current && !shapeMenuRef.current.contains(e.target as Node)) {
        setShapeMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShapeMenuOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [shapeMenuOpen]);

  const syncHistoryCounts = useCallback(() => {
    setHistoryCounts({
      past: historyRef.current.past.length,
      future: historyRef.current.future.length,
    });
  }, []);

  const previewRows = useMemo(() => {
    if (selectedRowIndices.length > 0) {
      return selectedRowIndices.map((i) => excelData[i]).filter((r): r is Record<string, string> => r !== undefined);
    }
    return excelData;
  }, [excelData, selectedRowIndices]);

  const safePreviewIdx = previewRows.length > 0 ? Math.min(previewIdx, previewRows.length - 1) : 0;
  const previewData = previewRows[safePreviewIdx] ?? null;

  const badgePxWidth = badgeConfig.width * SCALE;
  const badgePxHeight = badgeConfig.height * SCALE;

  // 計算自動符合視窗的縮放比例
  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateFit = () => {
      const availW = Math.max(100, el.clientWidth - 64);
      const availH = Math.max(100, el.clientHeight - 64);
      const next = Math.min(availW / badgePxWidth, availH / badgePxHeight, 2);
      setFitZoom(Math.max(0.25, Math.round(next * 100) / 100));
    };
    updateFit();
    const ro = new ResizeObserver(updateFit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [badgePxWidth, badgePxHeight]);

  const effectiveZoom = zoomMode === 'fit' ? fitZoom : zoomMode;

  // 包裝版型更新：記錄 Undo 歷史並清空 Redo（避免在 state updater 內呼叫其他 setState）
  const commitBadgeConfig = useCallback(
    (updater: (prev: BadgeConfig) => BadgeConfig) => {
      const current = badgeConfigRef.current;
      const next = updater(current);
      if (next === current) return;
      historyRef.current.past = [...historyRef.current.past.slice(-(MAX_HISTORY - 1)), current];
      historyRef.current.future = [];
      badgeConfigRef.current = next;
      syncHistoryCounts();
      updateState({ badgeConfig: next });
    },
    [updateState, syncHistoryCounts],
  );

  const handleUndo = useCallback(() => {
    const h = historyRef.current;
    if (h.past.length === 0) return;
    const previous = h.past[h.past.length - 1];
    h.past = h.past.slice(0, -1);
    h.future = [badgeConfigRef.current, ...h.future.slice(0, MAX_HISTORY - 1)];
    badgeConfigRef.current = previous;
    syncHistoryCounts();
    updateState({ badgeConfig: previous });
  }, [updateState, syncHistoryCounts]);

  const handleRedo = useCallback(() => {
    const h = historyRef.current;
    if (h.future.length === 0) return;
    const next = h.future[0];
    h.future = h.future.slice(1);
    h.past = [...h.past.slice(-(MAX_HISTORY - 1)), badgeConfigRef.current];
    badgeConfigRef.current = next;
    syncHistoryCounts();
    updateState({ badgeConfig: next });
  }, [updateState, syncHistoryCounts]);

  const handleAddElement = (type: 'text' | 'data') => {
    const offset = (badgeConfig.elements.length % 6) * 12;
    const newElement: BadgeElement = {
      id: createId(),
      type,
      content: type === 'text' ? '固定文字' : columns[0] || '資料欄位',
      x: Math.min(Math.max(0, badgePxWidth - 120), 20 + offset),
      y: Math.min(Math.max(0, badgePxHeight - 40), 20 + offset),
      width: 120,
      height: 40,
      fontSize: 24,
      fontFamily: FONT_OPTIONS[0].value,
      fontWeight: 'normal',
      textAlign: 'left',
      color: '#000000',
      backgroundColor: 'transparent',
      overflow: 'visible',
      zIndex: badgeConfig.elements.length + 1,
    };
    commitBadgeConfig((prev) => ({
      ...prev,
      elements: normalizeZOrder([...prev.elements, newElement]),
    }));
    setSelectedId(newElement.id);
  };

  const handleUpdateElement = useCallback(
    (id: string, updates: Partial<BadgeElement>) => {
      commitBadgeConfig((prev) => ({
        ...prev,
        elements: prev.elements.map((el) => (el.id === id ? { ...el, ...updates } : el)),
      }));
    },
    [commitBadgeConfig],
  );

  const handleDeleteElement = useCallback(
    (id: string) => {
      commitBadgeConfig((prev) => ({
        ...prev,
        elements: normalizeZOrder(prev.elements.filter((el) => el.id !== id)),
      }));
      setSelectedId((curr) => (curr === id ? null : curr));
    },
    [commitBadgeConfig],
  );

  const handleAddShape = (kind: ShapeKind) => {
    const offset = (badgeConfig.elements.length % 6) * 10;
    const isLine = kind === 'line';
    const isWave = kind === 'wave';
    const width = isWave ? badgePxWidth : isLine ? 180 : 120;
    const height = isLine ? 16 : isWave ? 56 : kind === 'rect' ? 60 : 80;
    const newElement: BadgeElement = {
      id: createId(),
      type: 'shape',
      content: SHAPE_LABELS[kind],
      x: isWave ? 0 : Math.round((badgePxWidth - width) / 2) + offset,
      y: isWave ? badgePxHeight - height : Math.round((badgePxHeight - height) / 2) + offset,
      width,
      height,
      fontSize: 24,
      fontFamily: FONT_OPTIONS[0].value,
      fontWeight: 'normal',
      textAlign: 'left',
      color: '#000000',
      overflow: 'visible',
      rotation: 0,
      zIndex: badgeConfig.elements.length + 1,
      shapeKind: kind,
      fillColor: isLine ? 'transparent' : '#4f46e5',
      strokeColor: isLine ? '#4f46e5' : 'transparent',
      strokeWidth: isLine || isWave ? 4 : 0,
      strokeStyle: 'solid',
      borderRadius: kind === 'rect' ? 8 : 0,
      waveCount: 2,
      waveFill: true,
    };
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
      const copy: BadgeElement = {
        ...source,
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

  const handleLayerAction = (id: string, action: LayerAction) => {
    commitBadgeConfig((prev) => ({
      ...prev,
      elements: moveElementLayer(prev.elements, id, action),
    }));
  };

  const handleAlignToBadge = (
    id: string,
    mode: 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom',
  ) => {
    const el = badgeConfig.elements.find((item) => item.id === id);
    if (!el) return;
    const updates: Partial<BadgeElement> = {};
    if (mode === 'left') updates.x = 0;
    else if (mode === 'centerX') updates.x = Math.round((badgePxWidth - el.width) / 2);
    else if (mode === 'right') updates.x = Math.round(badgePxWidth - el.width);
    else if (mode === 'top') updates.y = 0;
    else if (mode === 'centerY') updates.y = Math.round((badgePxHeight - el.height) / 2);
    else if (mode === 'bottom') updates.y = Math.round(badgePxHeight - el.height);
    handleUpdateElement(id, updates);
  };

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

      const step = e.shiftKey ? 10 : 1;
      const el = badgeConfigRef.current.elements.find((item) => item.id === selectedId);
      if (!el) return;

      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        handleUpdateElement(selectedId, { x: el.x - step });
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        handleUpdateElement(selectedId, { x: el.x + step });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        handleUpdateElement(selectedId, { y: el.y - step });
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        handleUpdateElement(selectedId, { y: el.y + step });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [selectedId, handleDeleteElement, handleDuplicateElement, handleUpdateElement, handleUndo, handleRedo]);

  const handleBackgroundUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const dataUrl = evt.target?.result;
      if (typeof dataUrl !== 'string') return;
      const img = new Image();
      img.onload = () => {
        commitBadgeConfig((prev) => ({
          ...prev,
          backgroundImage: dataUrl,
          bgOriginalWidth: img.width / SCALE,
          bgOriginalHeight: img.height / SCALE,
        }));
      };
      img.onerror = () => setTemplateMsg({ type: 'err', text: '無法讀取圖片，請確認檔案格式正確' });
      img.src = dataUrl;
    };
    reader.onerror = () => setTemplateMsg({ type: 'err', text: '讀取背景圖片失敗' });
    reader.readAsDataURL(file);
  };

  const handleImageElementUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (evt) => {
      const dataUrl = evt.target?.result;
      if (typeof dataUrl !== 'string') return;
      const img = new Image();
      img.onload = () => {
        const curW = badgeConfigRef.current.width * SCALE;
        const curH = badgeConfigRef.current.height * SCALE;
        const maxScale = Math.min(curW / img.width, curH / img.height);
        const initialScale = Math.min(1, maxScale);
        const newElement: BadgeElement = {
          id: createId(),
          type: 'image',
          content: file.name,
          x: 20,
          y: 20,
          width: img.width * initialScale,
          height: img.height * initialScale,
          fontSize: 24,
          fontFamily: FONT_OPTIONS[0].value,
          fontWeight: 'normal',
          textAlign: 'left',
          color: '#000000',
          overflow: 'visible',
          imageUrl: dataUrl,
          zIndex: badgeConfigRef.current.elements.length + 1,
          scale: initialScale,
          origWidth: img.width,
          origHeight: img.height,
        };
        commitBadgeConfig((prev) => ({
          ...prev,
          elements: normalizeZOrder([...prev.elements, newElement]),
        }));
        setSelectedId(newElement.id);
      };
      img.onerror = () => setTemplateMsg({ type: 'err', text: '無法讀取圖片，請確認檔案格式正確' });
      img.src = dataUrl;
    };
    reader.onerror = () => setTemplateMsg({ type: 'err', text: '讀取圖片失敗' });
    reader.readAsDataURL(file);
  };

  const handleExportTemplate = () => {
    const payload = JSON.stringify(
      {
        version: 1,
        badgeConfig: state.badgeConfig,
        printConfig: state.printConfig,
      },
      null,
      2,
    );
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `badge-template-${badgeConfig.width}x${badgeConfig.height}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setTemplateMsg({ type: 'ok', text: '已匯出範本 JSON' });
  };

  const handleImportTemplate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseTemplateJson(JSON.parse(text));
      historyRef.current.past = [
        ...historyRef.current.past.slice(-(MAX_HISTORY - 1)),
        badgeConfigRef.current,
      ];
      historyRef.current.future = [];
      badgeConfigRef.current = parsed.badgeConfig;
      syncHistoryCounts();
      updateState((prev) => ({
        badgeConfig: parsed.badgeConfig,
        printConfig: parsed.printConfig
          ? { ...prev.printConfig, ...parsed.printConfig }
          : prev.printConfig,
      }));
      setSelectedId(null);
      setTemplateMsg({ type: 'ok', text: '範本匯入成功' });
    } catch (err) {
      setTemplateMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '匯入範本失敗',
      });
    }
  };

  const selectedElement = badgeConfig.elements.find((el) => el.id === selectedId);
  const layersDescending = useMemo(
    () => [...badgeConfig.elements].sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0)),
    [badgeConfig.elements],
  );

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
        <label
          className="flex flex-col items-center justify-center gap-0.5 w-14 lg:w-full py-1.5 lg:py-2 text-slate-600 hover:text-indigo-700 hover:bg-indigo-50 rounded-xl transition-colors cursor-pointer"
          title="插入圖片物件"
          aria-label="插入圖片物件"
        >
          <ImageIcon size={18} />
          <span className="text-[10px] font-medium">圖片</span>
          <input type="file" accept="image/*" className="hidden" onChange={handleImageElementUpload} />
        </label>

        {/* 形狀選單 */}
        <div className="relative lg:w-full" ref={shapeMenuRef}>
          <button
            type="button"
            onClick={() => setShapeMenuOpen((v) => !v)}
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
            {previewRows.length > 0 ? (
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
            <button
              type="button"
              onClick={() => setShowPrintGuides((v) => !v)}
              aria-pressed={showPrintGuides}
              className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-xs transition-colors cursor-pointer ${
                showPrintGuides
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                  : 'bg-white border-slate-300 text-slate-600 hover:bg-slate-50'
              }`}
              title="顯示 3mm 出血框與安全內縮框（不影響輸出）"
            >
              <Scan size={13} />
              <span className="hidden sm:inline">印刷線</span>
            </button>
            <select
              id="zoom-select"
              aria-label="畫布縮放"
              value={zoomMode === 'fit' ? 'fit' : String(zoomMode)}
              onChange={(e) =>
                setZoomMode(e.target.value === 'fit' ? 'fit' : Number(e.target.value))
              }
              className="border border-slate-300 rounded-md px-2 py-1 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
            >
              {ZOOM_OPTIONS.map((opt) => (
                <option key={String(opt)} value={String(opt)}>
                  {opt === 'fit' ? `符合視窗 (${Math.round(fitZoom * 100)}%)` : `${Math.round(opt * 100)}%`}
                </option>
              ))}
            </select>
            <span className="text-slate-400 hidden sm:inline tabular-nums">
              {badgeConfig.width}×{badgeConfig.height} mm
            </span>
          </div>
        </div>

        {/* Main Editor Area */}
        <div
          ref={viewportRef}
          className="flex-1 min-h-0 overflow-auto thin-scroll canvas-workspace flex items-center justify-center p-6 lg:p-8 relative"
          onPointerDown={() => setSelectedId(null)}
        >
          <div
            style={{
              width: `${badgePxWidth * effectiveZoom}px`,
              height: `${badgePxHeight * effectiveZoom}px`,
              position: 'relative',
              flexShrink: 0,
            }}
          >
            {/* 3mm 印刷出血線（畫在卡片外緣 3mm，僅編輯器顯示，不影響輸出） */}
            {showPrintGuides && (
              <div
                aria-hidden="true"
                className="absolute pointer-events-none border border-dashed border-rose-500/70"
                style={{
                  inset: `${-3 * SCALE * effectiveZoom}px`,
                }}
              >
                <span className="absolute -top-4 left-0 text-[10px] font-medium text-rose-600 whitespace-nowrap">
                  出血線 +3mm
                </span>
              </div>
            )}

            <div
              className="bg-white relative overflow-hidden shadow-[0_12px_36px_-12px_rgba(15,23,42,0.24)] ring-1 ring-slate-900/5"
              style={{
                width: `${badgePxWidth}px`,
                height: `${badgePxHeight}px`,
                transform: `scale(${effectiveZoom})`,
                transformOrigin: 'top left',
                isolation: 'isolate',
              }}
              onPointerDown={(e) => {
                e.stopPropagation();
                setSelectedId(null);
              }}
            >
              {/* 卡片背景層（強制鎖定於最底部 z-index: 0） */}
              {badgeConfig.backgroundImage && (
                <div
                  className="absolute inset-0 pointer-events-none"
                  style={{
                    zIndex: 0,
                    opacity: (badgeConfig.bgOpacity ?? 100) / 100,
                    ...getBackgroundStyles(badgeConfig),
                  }}
                />
              )}

              {/* 3mm 安全內縮框（提醒文字與重要圖示避免貼邊被裁切） */}
              {showPrintGuides && (
                <div
                  aria-hidden="true"
                  className="absolute pointer-events-none border border-dashed border-emerald-600/75"
                  style={{
                    inset: `${3 * SCALE}px`,
                    zIndex: 10001,
                    borderWidth: `${Math.max(0.75, 1.25 / effectiveZoom)}px`,
                  }}
                >
                  <span
                    className="absolute bottom-0.5 right-1 text-emerald-700 font-medium whitespace-nowrap"
                    style={{ fontSize: `${10 / effectiveZoom}px`, lineHeight: 1 }}
                  >
                    安全框 -3mm
                  </span>
                </div>
              )}

              {/* 編輯用中心對齊參考線（位於背景之上、所有元素之下，不影響輸出） */}
              {showGuides && (
                <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 1 }}>
                  <div
                    className="absolute top-0 bottom-0 left-1/2 border-l border-dashed border-indigo-400/40"
                    style={{ borderLeftWidth: `${Math.max(0.5, 1 / effectiveZoom)}px` }}
                  />
                  <div
                    className="absolute left-0 right-0 top-1/2 border-t border-dashed border-indigo-400/40"
                    style={{ borderTopWidth: `${Math.max(0.5, 1 / effectiveZoom)}px` }}
                  />
                </div>
              )}

              {/* 拖曳磁吸動態輔助線（僅拖曳時顯示） */}
              {(snapGuides.x.length > 0 || snapGuides.y.length > 0) && (
                <div className="absolute inset-0 pointer-events-none" style={{ zIndex: 10000 }}>
                  {snapGuides.x.map((gx, idx) => (
                    <div
                      key={`gx-${idx}`}
                      className="absolute top-0 bottom-0 border-l border-rose-500"
                      style={{
                        left: `${gx}px`,
                        borderLeftWidth: `${Math.max(0.75, 1.25 / effectiveZoom)}px`,
                      }}
                    />
                  ))}
                  {snapGuides.y.map((gy, idx) => (
                    <div
                      key={`gy-${idx}`}
                      className="absolute left-0 right-0 border-t border-rose-500"
                      style={{
                        top: `${gy}px`,
                        borderTopWidth: `${Math.max(0.75, 1.25 / effectiveZoom)}px`,
                      }}
                    />
                  ))}
                </div>
              )}

              {badgeConfig.elements.length === 0 && !badgeConfig.backgroundImage && (
                <div
                  className="absolute inset-0 flex items-center justify-center pointer-events-none px-4 text-center"
                  style={{ zIndex: 2 }}
                >
                  <p className="text-[11px] text-slate-400 leading-relaxed">
                    點擊左側「文字 / 資料 / 圖片」新增元素，或在右側上傳背景圖片
                  </p>
                </div>
              )}

              {/* 獨立內容圖層 stacking context：任何元素的 zIndex（含置底）都強制高於卡片本身與背景 */}
              <div
                className="absolute inset-0"
                style={{ zIndex: 2, isolation: 'isolate' }}
              >
                {badgeConfig.elements.map((el) => {
                  const isSelected = el.id === selectedId;
                  const displayText =
                    el.type === 'data'
                      ? previewData !== null && Object.prototype.hasOwnProperty.call(previewData, el.content)
                        ? previewData[el.content]
                        : `[${el.content}]`
                      : el.content;

                  const isBottomWhileMultiple =
                    badgeConfig.elements.length > 1 && el.zIndex < badgeConfig.elements.length;
                  const invZoom = 1 / effectiveZoom;
                  const placeTagBelow = el.y < 28 * invZoom;
                  const handleOffset = -4 * invZoom;
                  const handleSize = 8 * invZoom;
                  const strokeW = Math.max(1, 2 * invZoom);
                  const whiteHaloW = strokeW + Math.max(0.75, 1.25 * invZoom);

                  return (
                    <Rnd
                      key={el.id}
                      scale={effectiveZoom}
                      size={{ width: el.width, height: el.height }}
                      position={{ x: el.x, y: el.y }}
                      minWidth={4}
                      minHeight={4}
                      enableResizing={el.type !== 'image'}
                      onDragStart={() => setSelectedId(el.id)}
                      onDrag={(_e, d) => {
                        if (!showGuides) {
                          if (snapGuides.x.length || snapGuides.y.length) {
                            setSnapGuides({ x: [], y: [] });
                          }
                          return;
                        }
                        const others = badgeConfigRef.current.elements.filter((o) => o.id !== el.id);
                        const snap = computeSnap(
                          { x: d.x, y: d.y, width: el.width, height: el.height },
                          badgePxWidth,
                          badgePxHeight,
                          others,
                          5 * invZoom,
                        );
                        setSnapGuides({ x: snap.guidesX, y: snap.guidesY });
                      }}
                      onResizeStart={() => setSelectedId(el.id)}
                      onDragStop={(_e, d) => {
                        let finalX = Math.round(d.x);
                        let finalY = Math.round(d.y);
                        if (showGuides) {
                          const others = badgeConfigRef.current.elements.filter((o) => o.id !== el.id);
                          const snap = computeSnap(
                            { x: d.x, y: d.y, width: el.width, height: el.height },
                            badgePxWidth,
                            badgePxHeight,
                            others,
                            5 * invZoom,
                          );
                          finalX = Math.round(snap.x);
                          finalY = Math.round(snap.y);
                        }
                        setSnapGuides({ x: [], y: [] });
                        handleUpdateElement(el.id, { x: finalX, y: finalY });
                      }}
                      onResizeStop={(_e, _direction, ref, _delta, position) => {
                        handleUpdateElement(el.id, {
                          width: Math.max(4, Math.round(parseFloat(ref.style.width))),
                          height: Math.max(4, Math.round(parseFloat(ref.style.height))),
                          x: Math.round(position.x),
                          y: Math.round(position.y),
                        });
                      }}
                      style={{
                        zIndex: isSelected ? 9999 : Math.max(1, el.zIndex),
                      }}
                      onPointerDown={(e: React.PointerEvent) => {
                        e.stopPropagation();
                        setSelectedId(el.id);
                      }}
                    >
                      {/* 內層旋轉容器：避免 rotate() 干擾 react-rnd 的 translate() 定位 */}
                      <div
                        className={`w-full h-full relative ${
                          isSelected ? '' : 'hover:ring-1 hover:ring-slate-400/70'
                        }`}
                        style={{
                          transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                          transformOrigin: 'center center',
                          boxShadow: isSelected
                            ? `0 0 0 ${strokeW}px #4f46e5, 0 0 0 ${whiteHaloW}px rgba(255,255,255,0.92), 0 ${6 * invZoom}px ${18 * invZoom}px rgba(15,23,42,0.22)`
                            : undefined,
                        }}
                      >
                        <ElementContent element={el} displayText={displayText} />
                        {isSelected && (
                          <>
                            <div
                              aria-hidden="true"
                              className="pointer-events-none absolute flex items-center whitespace-nowrap rounded bg-indigo-600 text-white font-semibold shadow-sm"
                              style={{
                                left: `${el.x < 0 ? -el.x + 2 * invZoom : 0}px`,
                                top: placeTagBelow ? '100%' : undefined,
                                bottom: placeTagBelow ? undefined : '100%',
                                marginTop: placeTagBelow ? `${6 * invZoom}px` : undefined,
                                marginBottom: placeTagBelow ? undefined : `${6 * invZoom}px`,
                                fontSize: `${11 * invZoom}px`,
                                lineHeight: 1.2,
                                padding: `${2.5 * invZoom}px ${6 * invZoom}px`,
                              }}
                            >
                              {isBottomWhileMultiple
                                ? `選取中 · #${el.zIndex}（暫置頂）`
                                : `選取中 · #${el.zIndex}`}
                            </div>

                            {[
                              { top: handleOffset, left: handleOffset },
                              { top: handleOffset, right: handleOffset },
                              { bottom: handleOffset, left: handleOffset },
                              { bottom: handleOffset, right: handleOffset },
                            ].map((pos, idx) => (
                              <span
                                key={idx}
                                aria-hidden="true"
                                className="pointer-events-none absolute bg-white"
                                style={{
                                  ...pos,
                                  width: `${handleSize}px`,
                                  height: `${handleSize}px`,
                                  border: `${Math.max(0.75, 1.5 * invZoom)}px solid #4f46e5`,
                                  borderRadius: `${2 * invZoom}px`,
                                  boxSizing: 'border-box',
                                }}
                              />
                            ))}
                          </>
                        )}
                      </div>
                    </Rnd>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right/Bottom Properties Panel */}
      <div className="w-full lg:w-80 h-[44dvh] lg:h-full bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col z-20 shrink-0 min-h-0">
        <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => updateState({ step: 1 })}
              className="p-1 -ml-1 text-slate-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md transition-colors cursor-pointer"
              title="返回匯入資料（保留目前設計）"
              aria-label="返回匯入資料"
            >
              <ArrowLeft size={18} />
            </button>
            <Settings size={16} className="text-slate-500" />
            <h3 className="font-semibold text-slate-800 text-sm">屬性設定</h3>
          </div>
          <button
            type="button"
            onClick={() => {
              if (window.confirm('確定要清空目前的設計版型嗎？（名單資料會保留）')) {
                commitBadgeConfig(() => INITIAL_BADGE_CONFIG);
                setSelectedId(null);
              }
            }}
            className="text-xs text-slate-500 hover:text-red-600 flex items-center gap-1 cursor-pointer"
            title="清空設計"
          >
            <RotateCcw size={13} />
            <span>重置</span>
          </button>
        </div>

        {templateMsg && (
          <div
            role={templateMsg.type === 'err' ? 'alert' : 'status'}
            className={`px-4 py-2 text-xs flex items-center justify-between border-b shrink-0 ${
              templateMsg.type === 'err'
                ? 'bg-red-50 text-red-700 border-red-200'
                : 'bg-indigo-50 text-indigo-700 border-indigo-200'
            }`}
          >
            <span>{templateMsg.text}</span>
            <button
              type="button"
              onClick={() => setTemplateMsg(null)}
              className="ml-2 font-medium opacity-75 hover:opacity-100 cursor-pointer"
            >
              關閉
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto thin-scroll p-4 space-y-4">
          {!selectedElement ? (
            <div className="space-y-4">
              {/* 高頻優先：名牌尺寸 */}
              <div className="space-y-2.5">
                <h4 className="font-semibold text-slate-700 text-xs tracking-wide">
                  名牌尺寸 (mm)
                </h4>
                <select
                  id="badge-preset"
                  aria-label="常見尺寸快捷"
                  value={
                    BADGE_PRESETS.find(
                      (p) => p.width === badgeConfig.width && p.height === badgeConfig.height,
                    )?.label ?? ''
                  }
                  onChange={(e) => {
                    const preset = BADGE_PRESETS.find((p) => p.label === e.target.value);
                    if (preset) {
                      commitBadgeConfig((prev) => ({
                        ...prev,
                        width: preset.width,
                        height: preset.height,
                      }));
                    }
                  }}
                  className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                >
                  <option value="">自訂尺寸</option>
                  {BADGE_PRESETS.map((p) => (
                    <option key={p.label} value={p.label}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label htmlFor="badge-width" className="block text-[11px] text-slate-500 mb-1">寬度</label>
                    <NumberInput
                      id="badge-width"
                      value={badgeConfig.width}
                      min={5}
                      max={500}
                      step={0.1}
                      onChange={(val) => commitBadgeConfig((prev) => ({ ...prev, width: val }))}
                      className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="badge-height" className="block text-[11px] text-slate-500 mb-1">高度</label>
                    <NumberInput
                      id="badge-height"
                      value={badgeConfig.height}
                      min={5}
                      max={500}
                      step={0.1}
                      onChange={(val) => commitBadgeConfig((prev) => ({ ...prev, height: val }))}
                      className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    />
                  </div>
                </div>
              </div>

              {/* 背景圖片 */}
              <div className="pt-2 border-t border-gray-100 space-y-3">
                <label className="block font-semibold text-gray-700 text-sm">背景圖片</label>
                {badgeConfig.backgroundImage ? (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <img
                        src={badgeConfig.backgroundImage}
                        alt="背景預覽"
                        className="w-full h-24 object-cover rounded border border-gray-200"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          commitBadgeConfig((prev) => ({ ...prev, backgroundImage: null }))
                        }
                        className="text-xs text-red-600 hover:text-red-800 cursor-pointer"
                      >
                        移除背景
                      </button>
                    </div>

                    <div className="space-y-3 pt-2 border-t border-gray-100">
                      <div>
                        <label htmlFor="bg-mode" className="block text-xs text-gray-500 mb-1">
                          顯示方式
                        </label>
                        <select
                          id="bg-mode"
                          value={badgeConfig.backgroundMode}
                          onChange={(e) =>
                            commitBadgeConfig((prev) => ({
                              ...prev,
                              backgroundMode: e.target.value as BadgeConfig['backgroundMode'],
                            }))
                          }
                          className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                        >
                          <option value="stretch">符合長寬</option>
                          <option value="repeat">重複圖片</option>
                          <option value="custom">自訂大小</option>
                        </select>
                      </div>

                      <div>
                        <label htmlFor="bg-opacity" className="block text-xs text-gray-500 mb-1">
                          不透明度 (%)
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            id="bg-opacity"
                            type="range"
                            min="0"
                            max="100"
                            step="1"
                            value={badgeConfig.bgOpacity ?? 100}
                            onChange={(e) =>
                              commitBadgeConfig((prev) => ({
                                ...prev,
                                bgOpacity: parseInt(e.target.value, 10),
                              }))
                            }
                            className="w-full accent-indigo-600"
                          />
                          <span className="text-xs text-gray-600 font-semibold min-w-[4ch] text-right tabular-nums">
                            {badgeConfig.bgOpacity ?? 100}%
                          </span>
                        </div>
                      </div>

                      {badgeConfig.backgroundMode === 'repeat' && (
                        <div className="space-y-3 bg-gray-50 p-3 rounded-lg border border-gray-200">
                          <div>
                            <label htmlFor="bg-scale-r" className="block text-xs text-gray-500 mb-1">
                              縮放比例 (%)
                            </label>
                            <NumberInput
                              id="bg-scale-r"
                              min={1}
                              max={1000}
                              value={badgeConfig.backgroundScale ?? 100}
                              onChange={(val) =>
                                commitBadgeConfig((prev) => ({ ...prev, backgroundScale: val }))
                              }
                              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                          </div>
                          <div>
                            <label htmlFor="bg-pos" className="block text-xs text-gray-500 mb-1">
                              定位點
                            </label>
                            <select
                              id="bg-pos"
                              value={badgeConfig.backgroundPosition}
                              onChange={(e) =>
                                commitBadgeConfig((prev) => ({
                                  ...prev,
                                  backgroundPosition: e.target.value,
                                }))
                              }
                              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                            >
                              <option value="left top">左上</option>
                              <option value="center top">上方</option>
                              <option value="right top">右上</option>
                              <option value="left center">左側</option>
                              <option value="center center">正中</option>
                              <option value="right center">右側</option>
                              <option value="left bottom">左下</option>
                              <option value="center bottom">下方</option>
                              <option value="right bottom">右下</option>
                            </select>
                          </div>
                        </div>
                      )}

                      {badgeConfig.backgroundMode === 'custom' && (() => {
                        const origWMm = badgeConfig.bgOriginalWidth ?? badgeConfig.width;
                        const origHMm = badgeConfig.bgOriginalHeight ?? badgeConfig.height;
                        const scale = badgeConfig.backgroundScale ?? 100;
                        const minX = -Math.round(origWMm * (scale / 100));
                        const minY = -Math.round(origHMm * (scale / 100));
                        return (
                          <div className="space-y-3 bg-gray-50 p-3 rounded-lg border border-gray-200">
                            <div>
                              <label htmlFor="bg-scale-c" className="block text-xs text-gray-500 mb-1">
                                縮放比例 (%)
                              </label>
                              <NumberInput
                                id="bg-scale-c"
                                min={1}
                                max={1000}
                                value={badgeConfig.backgroundScale ?? 100}
                                onChange={(val) =>
                                  commitBadgeConfig((prev) => ({ ...prev, backgroundScale: val }))
                                }
                                className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-3">
                              <div>
                                <label htmlFor="bg-x" className="block text-xs text-gray-500 mb-1">
                                  X 座標 (mm)
                                </label>
                                <NumberInput
                                  id="bg-x"
                                  value={badgeConfig.backgroundX ?? 0}
                                  min={minX}
                                  max={badgeConfig.width}
                                  step={0.5}
                                  onChange={(val) =>
                                    commitBadgeConfig((prev) => ({ ...prev, backgroundX: val }))
                                  }
                                  className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label htmlFor="bg-y" className="block text-xs text-gray-500 mb-1">
                                  Y 座標 (mm)
                                </label>
                                <NumberInput
                                  id="bg-y"
                                  value={badgeConfig.backgroundY ?? 0}
                                  min={minY}
                                  max={badgeConfig.height}
                                  step={0.5}
                                  onChange={(val) =>
                                    commitBadgeConfig((prev) => ({ ...prev, backgroundY: val }))
                                  }
                                  className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                ) : (
                  <label className="flex items-center justify-center w-full h-20 border-2 border-dashed border-gray-300 rounded-lg cursor-pointer hover:bg-gray-50 hover:border-indigo-400">
                    <span className="text-sm text-gray-500">點擊上傳背景圖片</span>
                    <input type="file" accept="image/*" className="hidden" onChange={handleBackgroundUpload} />
                  </label>
                )}
              </div>

              {/* 圖層列表（方便選取被遮住的元素） */}
              {layersDescending.length > 0 && (
                <div className="pt-2 border-t border-gray-100 space-y-2">
                  <h4 className="font-semibold text-gray-700 text-sm flex items-center gap-1.5">
                    <Layers size={15} />
                    <span>圖層 ({layersDescending.length})</span>
                  </h4>
                  <ul className="space-y-1 max-h-40 overflow-y-auto">
                    {layersDescending.map((el) => (
                      <li key={el.id}>
                        <button
                          type="button"
                          onClick={() => setSelectedId(el.id)}
                          className="w-full text-left px-2.5 py-1.5 rounded-lg border border-gray-200 hover:border-indigo-300 hover:bg-indigo-50/50 text-xs flex items-center justify-between gap-2 cursor-pointer"
                        >
                          <span className="truncate text-gray-700">
                            {el.type === 'text'
                              ? 'T'
                              : el.type === 'data'
                                ? 'DB'
                                : el.type === 'shape'
                                  ? '形狀'
                                  : 'IMG'}{' '}
                            · {el.content}
                          </span>
                          <span className="text-[10px] text-gray-400 tabular-nums shrink-0">
                            #{el.zIndex}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* 版型範本存取（自動暫存於本機） */}
              <div className="pt-3 border-t border-slate-100 space-y-2">
                <h4 className="font-semibold text-slate-700 text-xs tracking-wide">
                  版型範本（本機自動暫存）
                </h4>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={handleExportTemplate}
                    className="flex items-center justify-center gap-1.5 h-8 px-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
                  >
                    <Download size={13} />
                    <span>匯出 JSON</span>
                  </button>
                  <label className="flex items-center justify-center gap-1.5 h-8 px-2.5 text-xs font-medium border border-slate-300 rounded-lg bg-white hover:bg-slate-50 text-slate-700 cursor-pointer">
                    <Upload size={13} />
                    <span>匯入 JSON</span>
                    <input
                      type="file"
                      accept=".json,application/json"
                      className="hidden"
                      onChange={handleImportTemplate}
                    />
                  </label>
                </div>
              </div>

              <p className="text-[11px] text-slate-400 leading-relaxed pt-2 border-t border-slate-100">
                快速鍵：方向鍵微調 1px（Shift 10px）、Delete 刪除、Ctrl+D 複製、Ctrl+Z 復原。
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-gray-100 pb-2">
                <h4 className="font-semibold text-gray-700 text-sm">
                  {selectedElement.type === 'image'
                    ? '圖片物件'
                    : selectedElement.type === 'shape'
                      ? `形狀・${SHAPE_LABELS[selectedElement.shapeKind ?? 'rect']}`
                      : selectedElement.type === 'text'
                        ? '文字方塊'
                        : '資料方塊'}
                </h4>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => handleDuplicateElement(selectedElement.id)}
                    className="p-1.5 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md cursor-pointer"
                    title="複製元素 (Ctrl+D)"
                    aria-label="複製元素"
                  >
                    <Copy size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeleteElement(selectedElement.id)}
                    className="p-1.5 text-gray-500 hover:text-red-600 hover:bg-red-50 rounded-md cursor-pointer"
                    title="刪除元素 (Delete)"
                    aria-label="刪除元素"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>

              {(selectedElement.type === 'text' || selectedElement.type === 'data') && (
                <>
                  <div>
                    <label htmlFor="el-content" className="block text-xs text-gray-500 mb-1">
                      內容
                    </label>
                    {selectedElement.type === 'text' ? (
                      <textarea
                        id="el-content"
                        rows={selectedElement.overflow === 'wrap' ? 3 : 1}
                        value={selectedElement.content}
                        onChange={(e) =>
                          handleUpdateElement(selectedElement.id, { content: e.target.value })
                        }
                        className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-y"
                      />
                    ) : (
                      <select
                        id="el-content"
                        value={selectedElement.content}
                        onChange={(e) =>
                          handleUpdateElement(selectedElement.id, { content: e.target.value })
                        }
                        className="w-full border border-gray-300 rounded-lg px-2.5 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                      >
                        {!columns.includes(selectedElement.content) && (
                          <option value={selectedElement.content}>
                            {selectedElement.content}（未對應欄位）
                          </option>
                        )}
                        {columns.map((col) => (
                          <option key={col} value={col}>
                            {col}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label htmlFor="el-font" className="block text-xs text-slate-500">
                        字型
                      </label>
                      <label className="text-[11px] font-medium text-indigo-600 hover:text-indigo-800 cursor-pointer">
                        上傳本機字型
                        <input
                          type="file"
                          accept=".ttf,.otf,.woff,.woff2,.ttc"
                          className="hidden"
                          onChange={async (e) => {
                            const input = e.target;
                            const file = input.files?.[0];
                            input.value = '';
                            if (!file) return;
                            try {
                              const added = await loadLocalFontFile(file);
                              onAddCustomFont(added);
                              handleUpdateElement(selectedElement.id, { fontFamily: added.value });
                              setTemplateMsg({ type: 'ok', text: `已載入字型：${added.label}（僅本次使用）` });
                            } catch (err) {
                              setTemplateMsg({
                                type: 'err',
                                text: `載入字型失敗：${err instanceof Error ? err.message : '格式不支援'}`,
                              });
                            }
                          }}
                        />
                      </label>
                    </div>
                    <select
                      id="el-font"
                      value={selectedElement.fontFamily}
                      onChange={(e) => {
                        const nextFont = e.target.value;
                        void ensureFontLoaded(nextFont);
                        handleUpdateElement(selectedElement.id, { fontFamily: nextFont });
                      }}
                      className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white"
                    >
                      {!allFontOptions.some((f) => f.value === selectedElement.fontFamily) && (
                        <option value={selectedElement.fontFamily}>自訂字型（需重新上傳）</option>
                      )}
                      {allFontOptions.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="el-fontsize" className="block text-xs text-slate-500 mb-1">
                        字體大小 (px)
                      </label>
                      <NumberInput
                        id="el-fontsize"
                        min={6}
                        max={300}
                        value={selectedElement.fontSize}
                        onChange={(val) =>
                          handleUpdateElement(selectedElement.id, { fontSize: val })
                        }
                        className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="el-weight" className="block text-xs text-slate-500 mb-1">
                        字重
                      </label>
                      <select
                        id="el-weight"
                        value={selectedElement.fontWeight}
                        onChange={(e) =>
                          handleUpdateElement(selectedElement.id, { fontWeight: e.target.value })
                        }
                        className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 bg-white"
                      >
                        <option value="normal">一般</option>
                        <option value="bold">粗體</option>
                        <option value="lighter">細體</option>
                      </select>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    {(() => {
                      const isJustify = selectedElement.textAlign === 'justify';
                      return (
                        <div>
                          <label
                            htmlFor="el-letter-spacing"
                            className={`block text-xs mb-1 ${
                              isJustify ? 'text-slate-400' : 'text-slate-500'
                            }`}
                          >
                            字距 (px)
                          </label>
                          <NumberInput
                            id="el-letter-spacing"
                            min={-10}
                            max={40}
                            step={0.5}
                            disabled={isJustify}
                            title={isJustify ? '左右對齊時自動分配字距，無法手動調整' : undefined}
                            value={selectedElement.letterSpacing ?? 0}
                            onChange={(val) =>
                              handleUpdateElement(selectedElement.id, { letterSpacing: val })
                            }
                            className={`w-full h-9 border rounded-lg px-2.5 text-sm tabular-nums focus:outline-none ${
                              isJustify
                                ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                                : 'border-slate-300 bg-white focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500'
                            }`}
                          />
                        </div>
                      );
                    })()}
                    <div>
                      <label htmlFor="el-line-height" className="block text-xs text-slate-500 mb-1">
                        行距 (倍數)
                      </label>
                      <NumberInput
                        id="el-line-height"
                        min={0.6}
                        max={4}
                        step={0.1}
                        value={
                          selectedElement.lineHeight ??
                          (selectedElement.overflow === 'wrap' ? 1.3 : 1.2)
                        }
                        onChange={(val) =>
                          handleUpdateElement(selectedElement.id, { lineHeight: val })
                        }
                        className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <span className="block text-xs text-slate-500 mb-1">文字顏色</span>
                      <ColorPicker
                        label="文字顏色"
                        color={selectedElement.color}
                        onChange={(color) => handleUpdateElement(selectedElement.id, { color })}
                      />
                    </div>
                    <div>
                      <span className="block text-xs text-slate-500 mb-1">背景底色</span>
                      <ColorPicker
                        label="背景底色"
                        color={selectedElement.backgroundColor || 'transparent'}
                        onChange={(color) =>
                          handleUpdateElement(selectedElement.id, { backgroundColor: color })
                        }
                        allowTransparent
                      />
                    </div>
                  </div>

                  <div>
                    <span className="block text-xs text-slate-500 mb-1">文字光暈</span>
                    <ColorPicker
                      label="文字光暈"
                      color={selectedElement.textGlowColor || 'transparent'}
                      onChange={(color) =>
                        handleUpdateElement(selectedElement.id, { textGlowColor: color })
                      }
                      allowTransparent
                    />
                  </div>

                  <div>
                    <span className="block text-xs text-gray-500 mb-1.5">文字對齊</span>
                    <div className="flex bg-gray-100 p-1 rounded-lg">
                      {(
                        [
                          { val: 'left', icon: AlignLeft, title: '靠左對齊' },
                          { val: 'center', icon: AlignCenter, title: '置中對齊' },
                          { val: 'right', icon: AlignRight, title: '靠右對齊' },
                          { val: 'justify', icon: AlignJustify, title: '分散對齊' },
                        ] as const
                      ).map(({ val, icon: Icon, title }) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() =>
                            handleUpdateElement(selectedElement.id, { textAlign: val })
                          }
                          className={`flex-1 flex justify-center py-1.5 rounded-md transition-all cursor-pointer ${
                            selectedElement.textAlign === val
                              ? 'bg-white shadow-sm text-indigo-600'
                              : 'text-gray-500 hover:text-gray-700'
                          }`}
                          title={title}
                          aria-label={title}
                        >
                          <Icon size={16} />
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label htmlFor="el-overflow" className="block text-xs text-gray-500 mb-1">
                      文字超出範圍時
                    </label>
                    <select
                      id="el-overflow"
                      value={selectedElement.overflow}
                      onChange={(e) =>
                        handleUpdateElement(selectedElement.id, {
                          overflow: e.target.value as TextOverflowMode,
                        })
                      }
                      className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                    >
                      <option value="visible">超出範圍（不換行）</option>
                      <option value="shrink">自動縮小以符合寬度</option>
                      <option value="wrap">自動換行</option>
                      <option value="hidden">超出範圍裁切</option>
                    </select>
                  </div>
                </>
              )}

              {selectedElement.type === 'image' && (() => {
                const origW =
                  selectedElement.origWidth ??
                  selectedElement.width / (selectedElement.scale ?? 1);
                const origH =
                  selectedElement.origHeight ??
                  selectedElement.height / (selectedElement.scale ?? 1);
                const maxScale = Math.max(0.05, Math.min(badgePxWidth / origW, badgePxHeight / origH));
                const currentScale = selectedElement.scale ?? 1;
                return (
                  <div>
                    <label htmlFor="img-scale" className="block text-xs text-gray-500 mb-1">
                      圖片縮放比例
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        id="img-scale"
                        type="range"
                        min="0.01"
                        max={maxScale}
                        step="0.01"
                        value={Math.min(currentScale, maxScale)}
                        onChange={(e) => {
                          const newScale = parseFloat(e.target.value);
                          handleUpdateElement(selectedElement.id, {
                            scale: newScale,
                            width: origW * newScale,
                            height: origH * newScale,
                          });
                        }}
                        className="w-full accent-indigo-600"
                      />
                      <span className="text-xs text-gray-600 min-w-[4ch] tabular-nums text-right">
                        {Math.round(currentScale * 100)}%
                      </span>
                    </div>
                  </div>
                );
              })()}

              {selectedElement.type === 'shape' && (() => {
                const kind = selectedElement.shapeKind ?? 'rect';
                const isLine = kind === 'line';
                const isWave = kind === 'wave';
                const waveFill = selectedElement.waveFill ?? true;
                const showFill = !isLine && (!isWave || waveFill);

                return (
                  <div className="space-y-3">
                    <div>
                      <label htmlFor="shape-kind" className="block text-xs text-slate-500 mb-1">
                        形狀類型
                      </label>
                      <select
                        id="shape-kind"
                        value={kind}
                        onChange={(e) => {
                          const nextKind = e.target.value as ShapeKind;
                          handleUpdateElement(selectedElement.id, {
                            shapeKind: nextKind,
                            content: SHAPE_LABELS[nextKind],
                            ...(nextKind === 'line'
                              ? {
                                  strokeColor:
                                    selectedElement.strokeColor && selectedElement.strokeColor !== 'transparent'
                                      ? selectedElement.strokeColor
                                      : selectedElement.fillColor && selectedElement.fillColor !== 'transparent'
                                        ? selectedElement.fillColor
                                        : '#4f46e5',
                                  strokeWidth: Math.max(1, selectedElement.strokeWidth ?? 4),
                                }
                              : {}),
                          });
                        }}
                        className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      >
                        {(Object.keys(SHAPE_LABELS) as ShapeKind[]).map((k) => (
                          <option key={k} value={k}>
                            {SHAPE_LABELS[k]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      {showFill && (
                        <div>
                          <span className="block text-xs text-slate-500 mb-1">填滿顏色</span>
                          <ColorPicker
                            label="填滿顏色"
                            color={selectedElement.fillColor || '#4f46e5'}
                            onChange={(color) =>
                              handleUpdateElement(selectedElement.id, { fillColor: color })
                            }
                            allowTransparent
                          />
                        </div>
                      )}
                      <div>
                        <span className="block text-xs text-slate-500 mb-1">
                          {isLine || (isWave && !waveFill) ? '線條顏色' : '邊框顏色'}
                        </span>
                        <ColorPicker
                          label={isLine || (isWave && !waveFill) ? '線條顏色' : '邊框顏色'}
                          color={selectedElement.strokeColor || 'transparent'}
                          onChange={(color) =>
                            handleUpdateElement(selectedElement.id, { strokeColor: color })
                          }
                          allowTransparent
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="shape-sw" className="block text-xs text-slate-500 mb-1">
                          {isLine || (isWave && !waveFill) ? '線條粗細 (px)' : '邊框粗細 (px)'}
                        </label>
                        <NumberInput
                          id="shape-sw"
                          min={isLine || (isWave && !waveFill) ? 1 : 0}
                          max={40}
                          step={0.5}
                          value={selectedElement.strokeWidth ?? (isLine || isWave ? 4 : 0)}
                          onChange={(val) =>
                            handleUpdateElement(selectedElement.id, { strokeWidth: val })
                          }
                          className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label htmlFor="shape-style" className="block text-xs text-slate-500 mb-1">
                          線條樣式
                        </label>
                        <select
                          id="shape-style"
                          value={selectedElement.strokeStyle ?? 'solid'}
                          onChange={(e) =>
                            handleUpdateElement(selectedElement.id, {
                              strokeStyle: e.target.value as StrokeStyle,
                            })
                          }
                          className="w-full h-9 border border-slate-300 rounded-lg px-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                        >
                          <option value="solid">實線</option>
                          <option value="dashed">虛線</option>
                          <option value="dotted">點線</option>
                        </select>
                      </div>
                    </div>

                    {kind === 'rect' && (
                      <div>
                        <label htmlFor="shape-radius" className="block text-xs text-slate-500 mb-1">
                          圓角半徑 (px)
                        </label>
                        <NumberInput
                          id="shape-radius"
                          min={0}
                          max={200}
                          value={selectedElement.borderRadius ?? 0}
                          onChange={(val) =>
                            handleUpdateElement(selectedElement.id, { borderRadius: val })
                          }
                          className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                        />
                      </div>
                    )}

                    {isWave && (
                      <div className="space-y-2.5 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                        <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={waveFill}
                            onChange={(e) =>
                              handleUpdateElement(selectedElement.id, { waveFill: e.target.checked })
                            }
                            className="w-4 h-4 accent-indigo-600 rounded"
                          />
                          <span>填滿波浪底部色塊</span>
                        </label>
                        <div>
                          <label htmlFor="shape-wave-count" className="block text-xs text-slate-500 mb-1">
                            波峰數量
                          </label>
                          <NumberInput
                            id="shape-wave-count"
                            min={1}
                            max={20}
                            value={selectedElement.waveCount ?? 2}
                            onChange={(val) =>
                              handleUpdateElement(selectedElement.id, { waveCount: Math.round(val) })
                            }
                            className="w-full h-8 border border-slate-300 rounded-md px-2 text-xs bg-white tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* 通用對齊到名牌 */}
              <div className="pt-3 border-t border-slate-100">
                <span className="block text-xs font-semibold text-slate-700 mb-2">對齊至名牌</span>
                <div className="grid grid-cols-6 gap-1">
                  {(
                    [
                      { mode: 'left', icon: AlignStartVertical, title: '靠名牌左邊' },
                      { mode: 'centerX', icon: AlignHorizontalJustifyCenter, title: '水平置中' },
                      { mode: 'right', icon: AlignEndVertical, title: '靠名牌右邊' },
                      { mode: 'top', icon: AlignStartHorizontal, title: '靠名牌上方' },
                      { mode: 'centerY', icon: AlignVerticalJustifyCenter, title: '垂直置中' },
                      { mode: 'bottom', icon: AlignEndHorizontal, title: '靠名牌下方' },
                    ] as const
                  ).map(({ mode, icon: Icon, title }) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleAlignToBadge(selectedElement.id, mode)}
                      title={title}
                      aria-label={title}
                      className="flex justify-center py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 text-slate-600 cursor-pointer"
                    >
                      <Icon size={15} />
                    </button>
                  ))}
                </div>
              </div>

              {/* 通用圖層順序 */}
              <div className="pt-3 border-t border-slate-100">
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-xs font-semibold text-slate-700">
                    圖層順序（目前 #{selectedElement.zIndex}）
                  </span>
                  {badgeConfig.elements.length > 1 &&
                    selectedElement.zIndex < badgeConfig.elements.length && (
                      <span className="text-[11px] text-indigo-600 font-medium">
                        選取時暫置頂
                      </span>
                    )}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { action: 'back', icon: ArrowDownToLine, label: '置底' },
                      { action: 'backward', icon: ArrowDown, label: '下移' },
                      { action: 'forward', icon: ArrowUp, label: '上移' },
                      { action: 'front', icon: ArrowUpToLine, label: '置頂' },
                    ] as const
                  ).map(({ action, icon: Icon, label }) => (
                    <button
                      key={action}
                      type="button"
                      onClick={() => handleLayerAction(selectedElement.id, action)}
                      className="flex flex-col items-center gap-0.5 py-1.5 rounded-md border border-slate-200 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-300 text-slate-600 text-[10px] cursor-pointer"
                    >
                      <Icon size={13} />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* 位置、尺寸與旋轉微調 */}
              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <h4 className="text-xs font-semibold text-slate-700">位置與尺寸 (px)</h4>
                    <span className="text-[10px] text-slate-400">可超出邊界裁切</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label htmlFor="el-x" className="block text-[11px] text-slate-500 mb-1">X 座標</label>
                      <NumberInput
                        id="el-x"
                        min={-Math.round(badgePxWidth * 2)}
                        max={Math.round(badgePxWidth * 2)}
                        value={Math.round(selectedElement.x)}
                        onChange={(val) => handleUpdateElement(selectedElement.id, { x: val })}
                        className="w-full h-8 border border-slate-300 rounded-md px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>
                    <div>
                      <label htmlFor="el-y" className="block text-[11px] text-slate-500 mb-1">Y 座標</label>
                      <NumberInput
                        id="el-y"
                        min={-Math.round(badgePxHeight * 2)}
                        max={Math.round(badgePxHeight * 2)}
                        value={Math.round(selectedElement.y)}
                        onChange={(val) => handleUpdateElement(selectedElement.id, { y: val })}
                        className="w-full h-8 border border-slate-300 rounded-md px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>
                    {selectedElement.type !== 'image' && (
                      <>
                        <div>
                          <label htmlFor="el-w" className="block text-[11px] text-slate-500 mb-1">寬度</label>
                          <NumberInput
                            id="el-w"
                            min={4}
                            max={Math.round(badgePxWidth * 3)}
                            value={Math.round(selectedElement.width)}
                            onChange={(val) => handleUpdateElement(selectedElement.id, { width: val })}
                            className="w-full h-8 border border-slate-300 rounded-md px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                          />
                        </div>
                        <div>
                          <label htmlFor="el-h" className="block text-[11px] text-slate-500 mb-1">高度</label>
                          <NumberInput
                            id="el-h"
                            min={4}
                            max={Math.round(badgePxHeight * 3)}
                            value={Math.round(selectedElement.height)}
                            onChange={(val) => handleUpdateElement(selectedElement.id, { height: val })}
                            className="w-full h-8 border border-slate-300 rounded-md px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                          />
                        </div>
                      </>
                    )}
                  </div>
                </div>

                <div className="space-y-2 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="el-rot" className="text-xs font-semibold text-slate-700">
                      旋轉角度 (°)
                    </label>
                    <NumberInput
                      id="el-rot"
                      min={-180}
                      max={180}
                      step={1}
                      value={selectedElement.rotation ?? 0}
                      onChange={(val) => handleUpdateElement(selectedElement.id, { rotation: val })}
                      className="w-16 h-7 border border-slate-300 rounded-md px-1.5 text-xs text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    />
                  </div>
                  <input
                    type="range"
                    min="-180"
                    max="180"
                    step="1"
                    aria-label="旋轉角度滑桿"
                    value={selectedElement.rotation ?? 0}
                    onChange={(e) =>
                      handleUpdateElement(selectedElement.id, { rotation: Number(e.target.value) })
                    }
                    className="w-full accent-indigo-600"
                  />
                  <div className="grid grid-cols-4 gap-1.5">
                    {[-90, 0, 90, 180].map((deg) => (
                      <button
                        key={deg}
                        type="button"
                        onClick={() => handleUpdateElement(selectedElement.id, { rotation: deg })}
                        className={`py-1 rounded-md border text-[11px] tabular-nums cursor-pointer transition-colors ${
                          (selectedElement.rotation ?? 0) === deg
                            ? 'bg-indigo-50 border-indigo-300 text-indigo-700 font-medium'
                            : 'bg-slate-50 border-slate-200 text-slate-600 hover:bg-slate-100'
                        }`}
                      >
                        {deg}°
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="p-3 border-t border-slate-200 bg-slate-50/80 shrink-0">
          <button
            type="button"
            onClick={() => updateState({ step: 3 })}
            className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 px-4 rounded-xl shadow-xs transition-colors flex items-center justify-center text-sm cursor-pointer"
          >
            <span>下一步：預覽與輸出</span>
            <ArrowRight size={17} className="ml-2" />
          </button>
        </div>
      </div>
    </div>
  );
}
