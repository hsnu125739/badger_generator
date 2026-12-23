import React, { useMemo, useRef, useEffect, useState } from 'react';
import {
  Settings,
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
  Download,
  Upload,
  RotateCcw,
  Layers,
  ArrowUp,
  ArrowDown,
  ArrowUpToLine,
  ArrowDownToLine,
  Check,
  Database,
  Type,
  Plus,
  Pencil,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Loader2,
  FlipHorizontal2,
  FlipVertical2,
} from 'lucide-react';
import type {
  BadgeConfig,
  BadgeElement,
  BgPatternConfig,
  CatalogShapeDeco,
  ImageLibraryItem,
  PrintConfig,
  ShapeDecoId,
  ShapeKind,
  StrokeStyle,
  TextOverflowMode,
} from '../types.ts';
import BadgeSurface from './BadgeSurface.tsx';
import NumberInput from './NumberInput.tsx';
import ColorPicker from './ColorPicker.tsx';
import BgPatternControls from './BgPatternControls.tsx';
import {
  BADGE_PRESETS,
  INITIAL_BADGE_CONFIG,
  SCALE,
  SHAPE_LABELS,
  moveElementLayer,
  normalizeZOrder,
  parseTemplateJson,
  serializeTemplateJson,
  type LayerAction,
} from '../utils/badge.ts';
import { ensureFontLoaded, loadLocalFontFile, type FontOption } from '../utils/fonts.ts';
import {
  BG_TEXTURE_PRESETS,
  DEFAULT_THEME_COLOR,
  buildBackgroundSvg,
  createDefaultBgPattern,
  type BgTexturePreset,
} from '../utils/bgPatterns.ts';
import {
  formatBadgeSizeKey,
  instantiateShapeDeco,
  isDecoMatchingSize,
} from '../utils/catalog.ts';
import {
  MAX_BACKGROUND_IMAGE_BYTES,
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

function ShapeDecoThumb({ deco }: { deco: CatalogShapeDeco }) {
  const thumbConfig: BadgeConfig = {
    ...INITIAL_BADGE_CONFIG,
    width: deco.baseWidth,
    height: deco.baseHeight,
    elements: deco.elements,
  };
  const fullW = deco.baseWidth * SCALE;
  const fullH = deco.baseHeight * SCALE;
  const scale = Math.min(62 / fullW, 28 / fullH);
  return (
    <div className="w-full h-full flex items-center justify-center bg-slate-200/80">
      <div
        className="bg-white overflow-hidden rounded-[2px] ring-1 ring-slate-300/90 shadow-[0_1px_2px_rgba(15,23,42,0.12)]"
        style={{ width: `${fullW * scale}px`, height: `${fullH * scale}px` }}
      >
        <div
          style={{
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            pointerEvents: 'none',
          }}
        >
          <BadgeSurface badgeConfig={thumbConfig} data={null} />
        </div>
      </div>
    </div>
  );
}

export type TemplateMsg = { type: 'ok' | 'err'; text: string } | null;

/** 判斷字型是否為尚未載入的本機自訂字型（不在內建／雲端／已上傳清單且 document.fonts 未 loaded） */
function isCustomFontMissing(fontFamily: string, allFontOptions: FontOption[]): boolean {
  if (!fontFamily || allFontOptions.some((f) => f.value === fontFamily)) return false;
  if (typeof document === 'undefined' || !document.fonts) return true;
  const primary = fontFamily
    .split(',')[0]
    ?.trim()
    .replace(/^(['"])(.*)\1$/, '$2')
    .trim()
    .toLowerCase();
  if (!primary) return false;
  for (const face of document.fonts) {
    const faceName = face.family
      .trim()
      .replace(/^(['"])(.*)\1$/, '$2')
      .trim()
      .toLowerCase();
    if (faceName === primary && face.status === 'loaded') return false;
  }
  return true;
}

/** 讀取使用者選擇的圖片檔，回傳 data URL 與原始尺寸 */
export function readImageFile(
  file: File,
): Promise<{ dataUrl: string; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (evt) => {
      const dataUrl = evt.target?.result;
      if (typeof dataUrl !== 'string') {
        reject(new Error('讀取圖片失敗'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        if (img.width <= 0 || img.height <= 0) {
          reject(new Error('圖片尺寸無效（0×0），請換一張圖片'));
          return;
        }
        resolve({ dataUrl, width: img.width, height: img.height });
      };
      img.onerror = () => reject(new Error('無法讀取圖片，請確認檔案格式正確'));
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('讀取圖片失敗'));
    reader.readAsDataURL(file);
  });
}

interface Props {
  badgeConfig: BadgeConfig;
  printConfig: PrintConfig;
  columns: string[];
  hasExcelData?: boolean;
  previewData: Record<string, string> | null;
  editingTargetLabel?: string | null;
  shapeDecos: CatalogShapeDeco[];
  isAdminMode?: boolean;
  onAdminPackDeco?: () => void;
  onAdminEditDeco?: (deco: CatalogShapeDeco) => void;
  onAdminDeleteDeco?: (id: string) => void;
  onAdminMoveDeco?: (id: string, dir: -1 | 1) => void;
  selectedElement: BadgeElement | undefined;
  allFontOptions: FontOption[];
  templateMsg: TemplateMsg;
  onSetTemplateMsg: (msg: TemplateMsg) => void;
  onSelectElement: (id: string | null) => void;
  onCommitBadgeConfig: (
    updater: (prev: BadgeConfig) => BadgeConfig,
    printConfigPatch?: Partial<PrintConfig>,
    replaceLast?: boolean,
  ) => void;
  onUpdateElement: (id: string, updates: Partial<BadgeElement>) => void;
  onDeleteElement: (id: string) => void;
  onDuplicateElement: (id: string) => void;
  onAddCustomFont: (font: FontOption) => void;
  onStepChange: (step: 1 | 3) => void;
}

export default function Step2Inspector({
  badgeConfig,
  printConfig,
  columns,
  hasExcelData = false,
  previewData,
  editingTargetLabel = null,
  shapeDecos,
  isAdminMode = false,
  onAdminPackDeco,
  onAdminEditDeco,
  onAdminDeleteDeco,
  onAdminMoveDeco,
  selectedElement,
  allFontOptions,
  templateMsg,
  onSetTemplateMsg,
  onSelectElement,
  onCommitBadgeConfig,
  onUpdateElement,
  onDeleteElement,
  onDuplicateElement,
  onAddCustomFont,
  onStepChange,
}: Props) {
  const lastPatternEditRef = useRef<{ key: string; at: number } | null>(null);
  const activeSliderDragRef = useRef<{ key: string; pushed: boolean } | null>(null);
  const pendingOwnSnapshotsRef = useRef<Set<BadgeConfig>>(new Set());
  const panelRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const sheetDragCleanupRef = useRef<(() => void) | null>(null);
  const [mobileHeight, setMobileHeight] = useState<number | null>(null);
  const [bgImagesOpen, setBgImagesOpen] = useState(false);
  const [bgLibraryImages, setBgLibraryImages] = useState<ImageLibraryItem[] | null>(null);
  const [bgLibraryLoading, setBgLibraryLoading] = useState(false);
  const [bgLibraryBusy, setBgLibraryBusy] = useState(false);
  const [bgLibraryError, setBgLibraryError] = useState<string | null>(null);
  const bgLibraryUploadInputRef = useRef<HTMLInputElement>(null);
  const [bgPresetsOpen, setBgPresetsOpen] = useState(
    () => Boolean(badgeConfig.bgPattern) || (badgeConfig.elements.length === 0 && !badgeConfig.backgroundImage),
  );
  const [shapeDecosOpen, setShapeDecosOpen] = useState(
    () =>
      isAdminMode ||
      badgeConfig.elements.some((el) => Boolean(el.decoId)) ||
      badgeConfig.elements.length === 0,
  );
  const badgePxWidth = badgeConfig.width * SCALE;
  const badgePxHeight = badgeConfig.height * SCALE;

  const startSliderDrag = (key: string) => {
    activeSliderDragRef.current = { key, pushed: false };
  };

  const endSliderDrag = (key?: string) => {
    if (!key || activeSliderDragRef.current?.key === key) {
      activeSliderDragRef.current = null;
    }
    if (!key || lastPatternEditRef.current?.key === key) {
      lastPatternEditRef.current = null;
    }
  };

  useEffect(() => () => sheetDragCleanupRef.current?.(), []);

  const needsBgLibraryLookup =
    !badgeConfig.bgPattern && Boolean(badgeConfig.backgroundImage?.startsWith('./images/bg-'));

  // 首次展開「內建背景圖片」（或畫布已套用內建背景圖需解析名稱）才按需載入 ./images/index.json
  useEffect(() => {
    if ((!bgImagesOpen && !needsBgLibraryLookup) || bgLibraryImages !== null) return;
    let active = true;
    setBgLibraryLoading(true);
    setBgLibraryError(null);
    void fetchImageLibrary(isAdminMode)
      .then((lib) => {
        if (!active) return;
        setBgLibraryImages(lib.backgrounds);
      })
      .finally(() => {
        if (active) setBgLibraryLoading(false);
      });
    return () => {
      active = false;
    };
  }, [bgImagesOpen, needsBgLibraryLookup, bgLibraryImages, isAdminMode]);

  const activeBgImageLabel = useMemo(() => {
    if (!badgeConfig.backgroundImage || badgeConfig.bgPattern) return '';
    const matched = bgLibraryImages?.find(
      (item) => getLibraryImageUrl(item.file) === badgeConfig.backgroundImage,
    );
    return matched?.label || badgeConfig.bgImageName || '自訂圖片';
  }, [badgeConfig.backgroundImage, badgeConfig.bgPattern, badgeConfig.bgImageName, bgLibraryImages]);

  useEffect(() => {
    const clearAll = () => endSliderDrag();
    window.addEventListener('pointerup', clearAll);
    window.addEventListener('pointercancel', clearAll);
    window.addEventListener('blur', clearAll);
    return () => {
      window.removeEventListener('pointerup', clearAll);
      window.removeEventListener('pointercancel', clearAll);
      window.removeEventListener('blur', clearAll);
    };
  }, []);

  // 手機旋轉或視窗縮放時重新夾限面板高度，避免橫向畫面把畫布壓扁至 0px
  useEffect(() => {
    const clampMobileHeight = () => {
      if (window.matchMedia('(min-width: 1024px)').matches) return;
      const panel = panelRef.current;
      const header = headerRef.current;
      if (!panel || !header) return;
      const minH = Math.ceil(header.getBoundingClientRect().height);
      const parentH = panel.parentElement?.getBoundingClientRect().height ?? window.innerHeight;
      const maxH = Math.max(minH, Math.round(parentH - 120));
      setMobileHeight((prev) => (prev === null ? null : Math.max(minH, Math.min(maxH, prev))));
    };
    window.addEventListener('resize', clampMobileHeight);
    window.addEventListener('orientationchange', clampMobileHeight);
    return () => {
      window.removeEventListener('resize', clampMobileHeight);
      window.removeEventListener('orientationchange', clampMobileHeight);
    };
  }, []);

  // 若期間發生任何外部操作（含 Undo/Redo 回到舊快照），重置拖曳與復原合併狀態
  useEffect(() => {
    const pending = pendingOwnSnapshotsRef.current;
    if (pending.has(badgeConfig)) {
      for (const snap of pending) {
        pending.delete(snap);
        if (snap === badgeConfig) break;
      }
      return;
    }
    pending.clear();
    activeSliderDragRef.current = null;
    lastPatternEditRef.current = null;
  }, [badgeConfig]);

  const bgThumbs = useMemo(
    () =>
      Object.fromEntries(
        BG_TEXTURE_PRESETS.map((preset) => [
          preset.id,
          buildBackgroundSvg(createDefaultBgPattern(preset.id, DEFAULT_THEME_COLOR), 90, 54),
        ]),
      ),
    [],
  );

  const shapeCount = useMemo(
    () => badgeConfig.elements.filter((el) => el.type === 'shape').length,
    [badgeConfig.elements],
  );

  const currentSizeKey = useMemo(
    () => formatBadgeSizeKey(badgeConfig.width, badgeConfig.height),
    [badgeConfig.width, badgeConfig.height],
  );

  const matchingShapeDecos = useMemo(
    () => shapeDecos.filter((d) => isDecoMatchingSize(d, badgeConfig.width, badgeConfig.height)),
    [shapeDecos, badgeConfig.width, badgeConfig.height],
  );

  const shapeDecoGroups = useMemo(() => {
    const map = new Map<
      string,
      {
        sizeKey: string;
        isCurrentSize: boolean;
        presetName: string | null;
        items: CatalogShapeDeco[];
      }
    >();
    for (const deco of shapeDecos) {
      const sizeKey = formatBadgeSizeKey(deco.baseWidth, deco.baseHeight);
      let group = map.get(sizeKey);
      if (!group) {
        const preset = BADGE_PRESETS.find((p) =>
          isDecoMatchingSize(deco, p.width, p.height),
        );
        const presetName = preset ? preset.label.replace(/\s*\([^)]*\)\s*$/, '') : null;
        group = {
          sizeKey,
          isCurrentSize: isDecoMatchingSize(deco, badgeConfig.width, badgeConfig.height),
          presetName,
          items: [],
        };
        map.set(sizeKey, group);
      }
      group.items.push(deco);
    }
    return [...map.values()].sort((a, b) => Number(b.isCurrentSize) - Number(a.isCurrentSize));
  }, [shapeDecos, badgeConfig.width, badgeConfig.height]);

  const activeDecoIds = useMemo(() => {
    const allowedIds = new Set(matchingShapeDecos.map((d) => d.id));
    const ids = new Set<ShapeDecoId>();
    for (const el of badgeConfig.elements) {
      if (el.decoId && allowedIds.has(el.decoId)) ids.add(el.decoId);
    }
    return ids;
  }, [badgeConfig.elements, matchingShapeDecos]);

  const layersDescending = useMemo(
    () => [...badgeConfig.elements].sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0)),
    [badgeConfig.elements],
  );

  const commitBadgeSize = (width: number, height: number) => {
    lastPatternEditRef.current = null;
    onCommitBadgeConfig((prev) => {
      if (Math.abs(prev.width - width) < 0.05 && Math.abs(prev.height - height) < 0.05) {
        return prev;
      }
      // 尺寸變更時保留既有形狀，但移除 decoId 永久脫鉤（切回原尺寸也不再呈選取狀態）
      const elements = prev.elements.some((el) => el.decoId !== undefined)
        ? prev.elements.map((el) => {
            if (el.decoId === undefined) return el;
            const { decoId: _d, ...rest } = el;
            return rest;
          })
        : prev.elements;
      return {
        ...prev,
        width,
        height,
        elements,
        ...(prev.bgPattern
          ? { backgroundImage: buildBackgroundSvg(prev.bgPattern, width, height) }
          : {}),
      };
    });
  };

  const handleApplyTexturePreset = (preset: BgTexturePreset) => {
    lastPatternEditRef.current = null;
    const pattern = createDefaultBgPattern(preset.id, DEFAULT_THEME_COLOR);
    const dataUrl = buildBackgroundSvg(pattern, badgeConfig.width, badgeConfig.height);
    onCommitBadgeConfig((prev) => ({
      ...prev,
      bgPattern: pattern,
      backgroundImage: dataUrl,
      bgImageName: undefined,
      bgFlipX: undefined,
      bgFlipY: undefined,
      backgroundMode: 'stretch',
      backgroundScale: 100,
      backgroundPosition: 'left top',
      backgroundX: 0,
      backgroundY: 0,
      bgOpacity: 100,
      bgOriginalWidth: prev.width,
      bgOriginalHeight: prev.height,
    }));
    onSetTemplateMsg({ type: 'ok', text: `已套用背景樣式：${preset.label}` });
  };

  const updateBgPattern = (patch: Partial<BgPatternConfig>, coalesceKey?: string) => {
    const now = Date.now();
    const drag = activeSliderDragRef.current;
    const inActiveDrag = coalesceKey !== undefined && drag !== null && drag.key === coalesceKey;
    const last = lastPatternEditRef.current;
    const isColorKey = coalesceKey === 'color1' || coalesceKey === 'color2';
    const canCoalesce = inActiveDrag
      ? drag.pushed
      : coalesceKey !== undefined &&
        !isColorKey &&
        last !== null &&
        last.key === coalesceKey &&
        now - last.at < 500;
    let nextSnapshot: BadgeConfig | null = null;
    onCommitBadgeConfig(
      (prev) => {
        if (!prev.bgPattern) return prev;
        const currentPattern = prev.bgPattern;
        const changed = (Object.keys(patch) as (keyof BgPatternConfig)[]).some(
          (key) => currentPattern[key] !== patch[key],
        );
        if (!changed) return prev;
        const nextPattern: BgPatternConfig = { ...currentPattern, ...patch };
        nextSnapshot = {
          ...prev,
          bgPattern: nextPattern,
          backgroundImage: buildBackgroundSvg(nextPattern, prev.width, prev.height),
        };
        pendingOwnSnapshotsRef.current.add(nextSnapshot);
        return nextSnapshot;
      },
      undefined,
      canCoalesce,
    );
    if (nextSnapshot) {
      if (inActiveDrag) drag.pushed = true;
      lastPatternEditRef.current =
        coalesceKey && (inActiveDrag || !isColorKey) ? { key: coalesceKey, at: now } : null;
    } else if (!inActiveDrag) {
      lastPatternEditRef.current = null;
    }
  };

  const updateBgOpacity = (nextVal: number) => {
    const key = 'bgOpacity';
    const now = Date.now();
    const drag = activeSliderDragRef.current;
    const inActiveDrag = drag !== null && drag.key === key;
    const last = lastPatternEditRef.current;
    const canCoalesce = inActiveDrag
      ? drag.pushed
      : last !== null && last.key === key && now - last.at < 500;
    let nextSnapshot: BadgeConfig | null = null;
    onCommitBadgeConfig(
      (prev) => {
        if ((prev.bgOpacity ?? 100) === nextVal) return prev;
        nextSnapshot = { ...prev, bgOpacity: nextVal };
        pendingOwnSnapshotsRef.current.add(nextSnapshot);
        return nextSnapshot;
      },
      undefined,
      canCoalesce,
    );
    if (nextSnapshot) {
      if (inActiveDrag) drag.pushed = true;
      lastPatternEditRef.current = { key, at: now };
    }
  };

  const updateElementCoalesced = (
    id: string,
    updates: Partial<BadgeElement>,
    coalesceKey: string,
  ) => {
    const now = Date.now();
    const drag = activeSliderDragRef.current;
    const inActiveDrag = drag !== null && drag.key === coalesceKey;
    const last = lastPatternEditRef.current;
    const canCoalesce = inActiveDrag
      ? drag.pushed
      : last !== null && last.key === coalesceKey && now - last.at < 600;
    let nextSnapshot: BadgeConfig | null = null;
    onCommitBadgeConfig(
      (prev) => {
        const target = prev.elements.find((el) => el.id === id);
        if (!target) return prev;
        const changed = (Object.keys(updates) as (keyof BadgeElement)[]).some(
          (key) => target[key] !== updates[key],
        );
        if (!changed) return prev;
        nextSnapshot = {
          ...prev,
          elements: prev.elements.map((el) => (el.id === id ? { ...el, ...updates } : el)),
        };
        pendingOwnSnapshotsRef.current.add(nextSnapshot);
        return nextSnapshot;
      },
      undefined,
      canCoalesce,
    );
    if (nextSnapshot) {
      if (inActiveDrag) drag.pushed = true;
      lastPatternEditRef.current = { key: coalesceKey, at: now };
    }
  };

  const updateElementColor = (id: string, updates: Partial<BadgeElement>, key: string) => {
    if (activeSliderDragRef.current?.key === key) {
      updateElementCoalesced(id, updates, key);
      return;
    }
    endSliderDrag();
    onUpdateElement(id, updates);
  };

  const handleToggleShapeDeco = (deco: CatalogShapeDeco) => {
    if (!isDecoMatchingSize(deco, badgeConfig.width, badgeConfig.height)) return;
    lastPatternEditRef.current = null;
    const isActive = activeDecoIds.has(deco.id);
    if (isActive) {
      onCommitBadgeConfig((prev) => ({
        ...prev,
        elements: normalizeZOrder(prev.elements.filter((el) => el.decoId !== deco.id)),
      }));
      return;
    }
    const created = instantiateShapeDeco(deco, badgeConfig.width, badgeConfig.height);
    onCommitBadgeConfig((prev) => ({
      ...prev,
      elements: normalizeZOrder([
        ...created.map((el, idx) => ({ ...el, zIndex: idx - created.length })),
        ...prev.elements,
      ]),
    }));
  };

  const handleLayerAction = (id: string, action: LayerAction) => {
    onCommitBadgeConfig((prev) => ({
      ...prev,
      elements: moveElementLayer(prev.elements, id, action),
    }));
  };

  const handleAlignToBadge = (
    el: BadgeElement,
    mode: 'left' | 'centerX' | 'right' | 'top' | 'centerY' | 'bottom',
  ) => {
    const patchMap: Record<typeof mode, Partial<BadgeElement>> = {
      left: { x: 0 },
      centerX: { x: Math.round((badgePxWidth - el.width) / 2) },
      right: { x: Math.round(badgePxWidth - el.width) },
      top: { y: 0 },
      centerY: { y: Math.round((badgePxHeight - el.height) / 2) },
      bottom: { y: Math.round(badgePxHeight - el.height) },
    };
    onUpdateElement(el.id, patchMap[mode]);
  };

  const handleBackgroundUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const { dataUrl, width, height } = await readImageFile(file);
      const imageName = file.name.replace(/\.[^.]+$/, '').trim() || file.name;
      onCommitBadgeConfig((prev) => ({
        ...prev,
        backgroundImage: dataUrl,
        bgImageName: imageName,
        bgPattern: undefined,
        bgFlipX: undefined,
        bgFlipY: undefined,
        backgroundMode: 'stretch',
        bgOpacity: 100,
        backgroundScale: 100,
        backgroundX: 0,
        backgroundY: 0,
        bgOriginalWidth: width / SCALE,
        bgOriginalHeight: height / SCALE,
      }));
    } catch (err) {
      onSetTemplateMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '讀取背景圖片失敗',
      });
    }
  };

  const handleApplyLibraryBgImage = (item: ImageLibraryItem) => {
    lastPatternEditRef.current = null;
    onCommitBadgeConfig((prev) => ({
      ...prev,
      backgroundImage: getLibraryImageUrl(item.file),
      bgImageName: item.label,
      bgPattern: undefined,
      bgFlipX: undefined,
      bgFlipY: undefined,
      backgroundMode: 'stretch',
      bgOpacity: 100,
      backgroundScale: 100,
      backgroundPosition: 'left top',
      backgroundX: 0,
      backgroundY: 0,
      bgOriginalWidth: item.width / SCALE,
      bgOriginalHeight: item.height / SCALE,
    }));
    onSetTemplateMsg({ type: 'ok', text: `已套用背景圖片：${item.label}` });
  };

  const handleAdminUploadBgLibraryImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file || bgLibraryBusy) return;
    setBgLibraryError(null);
    try {
      const { dataUrl, width, height } = await readImageFile(file);
      const { ext, base64 } = extractUploadableImage(file, dataUrl, MAX_BACKGROUND_IMAGE_BYTES);
      const defaultName = file.name.replace(/\.[^.]+$/, '').trim() || '內建背景';
      const label = window.prompt('請輸入這張內建背景圖片的顯示名稱：', defaultName);
      if (label === null) return;
      setBgLibraryBusy(true);
      const { library } = await uploadLibraryImageToGas({
        label: label.trim() || defaultName,
        ext,
        base64,
        width,
        height,
        dataUrl,
        bucket: 'backgrounds',
      });
      setBgLibraryImages(library.backgrounds);
      onSetTemplateMsg({
        type: 'ok',
        text: `已新增內建背景圖片「${label.trim() || defaultName}」（約 1–3 分鐘對所有人生效）`,
      });
    } catch (err) {
      setBgLibraryError(err instanceof Error ? err.message : '上傳內建背景圖片失敗');
    } finally {
      setBgLibraryBusy(false);
    }
  };

  const handleAdminSyncBgLibrary = async () => {
    if (bgLibraryBusy) return;
    setBgLibraryBusy(true);
    setBgLibraryError(null);
    try {
      const lib = await fetchAdminImageLibrary();
      setBgLibraryImages(lib.backgrounds);
    } catch (err) {
      setBgLibraryError(err instanceof Error ? err.message : '同步內建背景圖片失敗');
    } finally {
      setBgLibraryBusy(false);
    }
  };

  const handleAdminRenameBgLibraryImage = async (item: ImageLibraryItem) => {
    if (bgLibraryBusy) return;
    const next = window.prompt('修改內建背景圖片名稱：', item.label);
    if (next === null) return;
    const trimmed = next.trim();
    if (!trimmed || trimmed === item.label) return;
    setBgLibraryBusy(true);
    setBgLibraryError(null);
    try {
      const lib = await renameLibraryImageInGas(item.id, trimmed, 'backgrounds');
      setBgLibraryImages(lib.backgrounds);
    } catch (err) {
      setBgLibraryError(err instanceof Error ? err.message : '更名失敗');
    } finally {
      setBgLibraryBusy(false);
    }
  };

  const handleAdminMoveBgLibraryImage = async (id: string, dir: -1 | 1) => {
    if (bgLibraryBusy || !bgLibraryImages) return;
    const idx = bgLibraryImages.findIndex((x) => x.id === id);
    const nextIdx = idx + dir;
    if (idx === -1 || nextIdx < 0 || nextIdx >= bgLibraryImages.length) return;
    const reordered = [...bgLibraryImages];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(nextIdx, 0, moved);
    setBgLibraryBusy(true);
    setBgLibraryError(null);
    try {
      const lib = await reorderLibraryImagesInGas(
        reordered.map((x) => x.id),
        'backgrounds',
      );
      setBgLibraryImages(lib.backgrounds);
    } catch (err) {
      setBgLibraryError(err instanceof Error ? err.message : '調整順序失敗');
    } finally {
      setBgLibraryBusy(false);
    }
  };

  const handleAdminDeleteBgLibraryImage = async (item: ImageLibraryItem) => {
    if (bgLibraryBusy) return;
    if (!window.confirm(`確定要刪除內建背景圖片「${item.label}」嗎？（已套用於範本的背景仍會保留引用直到更換）`)) {
      return;
    }
    setBgLibraryBusy(true);
    setBgLibraryError(null);
    try {
      const lib = await deleteLibraryImageInGas(item.id, 'backgrounds');
      setBgLibraryImages(lib.backgrounds);
    } catch (err) {
      setBgLibraryError(err instanceof Error ? err.message : '刪除失敗');
    } finally {
      setBgLibraryBusy(false);
    }
  };

  const handleExportTemplate = () => {
    const payload = serializeTemplateJson(badgeConfig, printConfig, true);
    const blob = new Blob([payload], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `badge-template-${badgeConfig.width}x${badgeConfig.height}.json`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    onSetTemplateMsg({ type: 'ok', text: '已匯出範本 JSON' });
  };

  const handleImportTemplate = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = parseTemplateJson(JSON.parse(text));
      if (
        editingTargetLabel &&
        !window.confirm(
          `目前正在編輯${editingTargetLabel}，匯入 JSON 將取代目前畫布內容，確定要繼續嗎？`,
        )
      ) {
        return;
      }
      onCommitBadgeConfig(() => parsed.badgeConfig, parsed.printConfig);
      onSelectElement(null);
      onSetTemplateMsg({ type: 'ok', text: '範本匯入成功' });
    } catch (err) {
      onSetTemplateMsg({
        type: 'err',
        text: err instanceof Error ? err.message : '匯入範本失敗',
      });
    }
  };

  const handleHeaderPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (window.matchMedia('(min-width: 1024px)').matches) return;
    if (!e.isPrimary || e.button !== 0) return;
    const panel = panelRef.current;
    const header = headerRef.current;
    if (!panel || !header) return;

    e.preventDefault();
    sheetDragCleanupRef.current?.();

    const activePointerId = e.pointerId;
    const startY = e.clientY;
    const startH = panel.getBoundingClientRect().height;
    const minH = Math.ceil(header.getBoundingClientRect().height);
    const parentH = panel.parentElement?.getBoundingClientRect().height ?? window.innerHeight;
    const maxH = Math.max(minH, Math.round(parentH - 120));
    let moved = false;
    let latestH = startH;

    const onMove = (ev: PointerEvent) => {
      if (ev.pointerId !== activePointerId) return;
      const dy = ev.clientY - startY;
      if (Math.abs(dy) >= 4) moved = true;
      latestH = Math.max(minH, Math.min(maxH, Math.round(startH - dy)));
      setMobileHeight(latestH);
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      if (sheetDragCleanupRef.current === cleanup) sheetDragCleanupRef.current = null;
    };

    const onCancel = (ev: PointerEvent) => {
      if (ev.pointerId !== activePointerId) return;
      cleanup();
    };

    const onUp = (ev: PointerEvent) => {
      if (ev.pointerId !== activePointerId) return;
      cleanup();
      if (!moved && startH <= minH + 8) {
        setMobileHeight(null);
      } else if (moved && latestH <= minH + 24) {
        setMobileHeight(minH);
      }
    };

    sheetDragCleanupRef.current = cleanup;
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  return (
    <div
      ref={panelRef}
      style={
        mobileHeight !== null
          ? ({ '--inspector-h': `${mobileHeight}px` } as React.CSSProperties)
          : undefined
      }
      className="relative w-full lg:w-80 h-[var(--inspector-h,44dvh)] lg:h-full bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col z-20 shrink-0 min-h-0"
    >
      <div
        ref={headerRef}
        data-inspector-drag-header
        onPointerDown={handleHeaderPointerDown}
        className="order-1 relative px-4 pt-3 pb-2.5 lg:py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between shrink-0 cursor-row-resize lg:cursor-default touch-none lg:touch-auto select-none"
      >
        <span
          aria-hidden="true"
          className="lg:hidden absolute top-1.5 left-1/2 -translate-x-1/2 w-9 h-1 rounded-full bg-slate-300 pointer-events-none"
        />
        <div className="flex items-center gap-2">
          <Settings size={16} className="text-slate-500" />
          <h3 className="font-semibold text-slate-800 text-sm">屬性設定</h3>
        </div>
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            const confirmMsg = editingTargetLabel
              ? `目前正在編輯${editingTargetLabel}，確定要清空畫布重新製作嗎？（名單資料會保留）`
              : '確定要清空目前的設計版型嗎？（名單資料會保留）';
            if (window.confirm(confirmMsg)) {
              onCommitBadgeConfig(() => INITIAL_BADGE_CONFIG);
              onSelectElement(null);
            }
          }}
          className="text-xs text-slate-500 hover:text-red-600 flex items-center gap-1 cursor-pointer"
          title="清空設計"
        >
          <RotateCcw size={13} />
          <span>清空</span>
        </button>
      </div>

      {templateMsg && (
        <div
          role={templateMsg.type === 'err' ? 'alert' : 'status'}
          className={`order-2 max-lg:absolute max-lg:bottom-full max-lg:left-2 max-lg:right-2 max-lg:mb-2 max-lg:rounded-lg max-lg:shadow-md max-lg:border px-4 py-2 text-xs flex items-center justify-between border-b shrink-0 z-30 ${
            templateMsg.type === 'err'
              ? 'bg-red-50 text-red-700 border-red-200'
              : 'bg-indigo-50 text-indigo-700 border-indigo-200'
          }`}
        >
          <span>{templateMsg.text}</span>
          <button
            type="button"
            onClick={() => onSetTemplateMsg(null)}
            className="ml-2 font-medium opacity-75 hover:opacity-100 cursor-pointer shrink-0"
          >
            關閉
          </button>
        </div>
      )}

      <div className="order-3 flex-1 min-h-0 overflow-hidden flex flex-col">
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
                    commitBadgeSize(preset.width, preset.height);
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
                    onChange={(val) => commitBadgeSize(val, badgeConfig.height)}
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
                    onChange={(val) => commitBadgeSize(badgeConfig.width, val)}
                    className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>

            {/* 背景圖片與樣式參數 */}
            <div className="pt-2 border-t border-gray-100 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-gray-700 text-sm">背景圖片</span>
                {badgeConfig.backgroundImage && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-pressed={Boolean(badgeConfig.bgFlipX)}
                      onClick={() =>
                        onCommitBadgeConfig((prev) => ({
                          ...prev,
                          bgFlipX: prev.bgFlipX ? undefined : true,
                        }))
                      }
                      title="背景左右翻轉"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                        badgeConfig.bgFlipX
                          ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:border-slate-300'
                      }`}
                    >
                      <FlipHorizontal2 size={12} />
                      <span>左右翻轉</span>
                    </button>
                    <button
                      type="button"
                      aria-pressed={Boolean(badgeConfig.bgFlipY)}
                      onClick={() =>
                        onCommitBadgeConfig((prev) => ({
                          ...prev,
                          bgFlipY: prev.bgFlipY ? undefined : true,
                        }))
                      }
                      title="背景上下翻轉"
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                        badgeConfig.bgFlipY
                          ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50 hover:border-slate-300'
                      }`}
                    >
                      <FlipVertical2 size={12} />
                      <span>上下翻轉</span>
                    </button>
                  </div>
                )}
              </div>
              {badgeConfig.backgroundImage ? (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div
                      role="img"
                      aria-label="背景預覽"
                      className="w-full h-24 rounded border border-gray-200 bg-white overflow-hidden"
                    >
                      <div
                        className="w-full h-full"
                        style={{
                          backgroundImage: `url("${resolveImageUrl(badgeConfig.backgroundImage)}")`,
                          backgroundSize: badgeConfig.bgPattern
                            ? '100% 100%'
                            : badgeConfig.backgroundMode === 'repeat'
                              ? '16px 16px'
                              : 'contain',
                          backgroundRepeat:
                            !badgeConfig.bgPattern && badgeConfig.backgroundMode === 'repeat'
                              ? 'repeat'
                              : 'no-repeat',
                          backgroundPosition: 'center center',
                          ...(badgeConfig.bgFlipX || badgeConfig.bgFlipY
                            ? {
                                transform: `scale(${badgeConfig.bgFlipX ? -1 : 1}, ${badgeConfig.bgFlipY ? -1 : 1})`,
                              }
                            : {}),
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          lastPatternEditRef.current = null;
                          onCommitBadgeConfig((prev) => ({
                            ...prev,
                            backgroundImage: null,
                            bgImageName: undefined,
                            bgPattern: undefined,
                            bgFlipX: undefined,
                            bgFlipY: undefined,
                          }));
                        }}
                        className="text-xs text-red-600 hover:text-red-800 cursor-pointer shrink-0"
                      >
                        移除背景
                      </button>
                      {badgeConfig.bgPattern ? (
                        <span className="text-[11px] text-slate-500 truncate">
                          樣式：
                          {BG_TEXTURE_PRESETS.find((p) => p.id === badgeConfig.bgPattern?.id)?.label}
                        </span>
                      ) : (
                        <span
                          className="text-[11px] text-slate-500 truncate"
                          title={activeBgImageLabel}
                        >
                          圖片：{activeBgImageLabel}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-gray-100">
                    {badgeConfig.bgPattern ? (
                      <BgPatternControls
                        pattern={badgeConfig.bgPattern}
                        onChange={updateBgPattern}
                        onScrubStart={startSliderDrag}
                        onScrubEnd={endSliderDrag}
                      />
                    ) : (
                      <div>
                        <label htmlFor="bg-mode" className="block text-xs text-gray-500 mb-1">
                          顯示方式
                        </label>
                        <select
                          id="bg-mode"
                          value={badgeConfig.backgroundMode}
                          onChange={(e) =>
                            onCommitBadgeConfig((prev) => ({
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
                    )}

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
                          onPointerDown={() => startSliderDrag('bgOpacity')}
                          onPointerUp={() => endSliderDrag('bgOpacity')}
                          onPointerCancel={() => endSliderDrag('bgOpacity')}
                          onBlur={() => endSliderDrag('bgOpacity')}
                          onChange={(e) => updateBgOpacity(parseInt(e.target.value, 10))}
                          className="w-full accent-indigo-600"
                        />
                        <span className="text-xs text-gray-600 font-semibold min-w-[4ch] text-right tabular-nums">
                          {badgeConfig.bgOpacity ?? 100}%
                        </span>
                      </div>
                    </div>

                    {!badgeConfig.bgPattern && badgeConfig.backgroundMode !== 'stretch' && (() => {
                      const origWMm = badgeConfig.bgOriginalWidth ?? badgeConfig.width;
                      const origHMm = badgeConfig.bgOriginalHeight ?? badgeConfig.height;
                      const scale = badgeConfig.backgroundScale ?? 100;
                      const minX = -Math.round(origWMm * (scale / 100));
                      const minY = -Math.round(origHMm * (scale / 100));
                      return (
                        <div className="space-y-3 bg-gray-50 p-3 rounded-lg border border-gray-200">
                          <div>
                            <label htmlFor="bg-scale" className="block text-xs text-gray-500 mb-1">
                              縮放比例 (%)
                            </label>
                            <NumberInput
                              id="bg-scale"
                              min={1}
                              max={1000}
                              value={scale}
                              onChange={(val) =>
                                onCommitBadgeConfig((prev) => ({ ...prev, backgroundScale: val }))
                              }
                              className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                          </div>
                          {badgeConfig.backgroundMode === 'repeat' ? (
                            <div>
                              <label htmlFor="bg-pos" className="block text-xs text-gray-500 mb-1">
                                定位點
                              </label>
                              <select
                                id="bg-pos"
                                value={badgeConfig.backgroundPosition}
                                onChange={(e) =>
                                  onCommitBadgeConfig((prev) => ({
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
                          ) : (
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
                                  onChange={(val) =>
                                    onCommitBadgeConfig((prev) => ({ ...prev, backgroundX: val }))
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
                                  onChange={(val) =>
                                    onCommitBadgeConfig((prev) => ({ ...prev, backgroundY: val }))
                                  }
                                  className="w-full border border-gray-300 rounded-lg px-2.5 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                            </div>
                          )}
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

              {/* 內建背景圖片（按需載入 ./images/index.json 的 backgrounds 清單） */}
              <details
                className="group/sec rounded-lg border border-slate-200 bg-slate-50/70"
                open={bgImagesOpen}
                onToggle={(e) => setBgImagesOpen(e.currentTarget.open)}
              >
                <summary className="px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer select-none flex items-center justify-between list-none [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="text-[10px] leading-none text-slate-500 transition-transform group-open/sec:rotate-90"
                    >
                      ▶
                    </span>
                    <span>內建背景圖片</span>
                  </span>
                </summary>
                <div className="px-3 pb-3 pt-2 border-t border-slate-200/70 space-y-2">
                  {isAdminMode && (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={bgLibraryBusy}
                        onClick={() => bgLibraryUploadInputRef.current?.click()}
                        className="flex-1 py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed transition-colors"
                      >
                        {bgLibraryBusy ? (
                          <Loader2 size={12} className="animate-spin" />
                        ) : (
                          <Plus size={12} />
                        )}
                        <span>新增內建背景圖</span>
                      </button>
                      <button
                        type="button"
                        disabled={bgLibraryBusy}
                        onClick={() => void handleAdminSyncBgLibrary()}
                        title="從 GitHub 同步最新內建背景圖片"
                        aria-label="同步內建背景圖片"
                        className="p-1.5 rounded-md border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 disabled:opacity-50 cursor-pointer disabled:cursor-not-allowed transition-colors"
                      >
                        <RefreshCw size={12} className={bgLibraryBusy ? 'animate-spin' : ''} />
                      </button>
                      <input
                        ref={bgLibraryUploadInputRef}
                        type="file"
                        accept="image/png,image/jpeg,image/webp,image/gif,image/svg+xml"
                        className="hidden"
                        onChange={(e) => void handleAdminUploadBgLibraryImage(e)}
                      />
                    </div>
                  )}

                  {bgLibraryError && (
                    <p role="alert" className="text-[11px] text-red-600 bg-red-50 border border-red-200 rounded px-2 py-1">
                      {bgLibraryError}
                    </p>
                  )}

                  {bgLibraryLoading ? (
                    <div className="flex items-center justify-center gap-1.5 py-3 text-[11px] text-slate-400">
                      <Loader2 size={13} className="animate-spin" />
                      <span>載入背景圖片中...</span>
                    </div>
                  ) : !bgLibraryImages || bgLibraryImages.length === 0 ? (
                    <p className="text-[11px] text-slate-400 text-center py-2">
                      {isAdminMode ? '尚無內建背景圖片，點上方按鈕即可新增（上限 2 MB）' : '尚無內建背景圖片'}
                    </p>
                  ) : (
                    <div className="grid grid-cols-3 gap-1.5">
                      {bgLibraryImages.map((item, idx) => {
                        const rawUrl = getLibraryImageUrl(item.file);
                        const active = !badgeConfig.bgPattern && badgeConfig.backgroundImage === rawUrl;
                        return (
                          <div key={item.id} className="flex flex-col items-center gap-1">
                            <button
                              type="button"
                              aria-pressed={active}
                              onClick={() => handleApplyLibraryBgImage(item)}
                              title={`套用「${item.label}」`}
                              className="group flex flex-col items-center gap-1 cursor-pointer w-full"
                            >
                              <span
                                className={`relative w-full h-9 rounded-md border overflow-hidden bg-slate-200/80 block transition-colors ${
                                  active
                                    ? 'border-indigo-600 ring-2 ring-indigo-500/40'
                                    : 'border-slate-200 group-hover:border-indigo-400'
                                }`}
                              >
                                <img
                                  src={resolveImageUrl(rawUrl)}
                                  alt={item.label}
                                  loading="lazy"
                                  decoding="async"
                                  className="w-full h-full object-cover"
                                />
                              </span>
                              <span
                                className={`text-[10px] leading-tight truncate w-full text-center ${
                                  active ? 'text-indigo-700 font-semibold' : 'text-slate-600'
                                }`}
                              >
                                {item.label}
                              </span>
                            </button>
                            {isAdminMode && (
                              <div className="flex items-center justify-center gap-0.5 bg-amber-50 border border-amber-200 rounded px-0.5 py-0.5 w-full">
                                <button
                                  type="button"
                                  disabled={bgLibraryBusy}
                                  onClick={() => void handleAdminRenameBgLibraryImage(item)}
                                  title={`改名「${item.label}」`}
                                  aria-label={`改名背景圖片「${item.label}」`}
                                  className="p-0.5 text-amber-800 hover:bg-amber-200/70 rounded disabled:opacity-30 cursor-pointer disabled:cursor-default"
                                >
                                  <Pencil size={10} />
                                </button>
                                <button
                                  type="button"
                                  disabled={bgLibraryBusy || idx === 0}
                                  onClick={() => void handleAdminMoveBgLibraryImage(item.id, -1)}
                                  title="往前移動"
                                  aria-label={`前移背景圖片「${item.label}」`}
                                  className="p-0.5 text-amber-800 hover:bg-amber-200/70 rounded disabled:opacity-30 cursor-pointer disabled:cursor-default"
                                >
                                  <ChevronLeft size={10} />
                                </button>
                                <button
                                  type="button"
                                  disabled={bgLibraryBusy || idx === bgLibraryImages.length - 1}
                                  onClick={() => void handleAdminMoveBgLibraryImage(item.id, 1)}
                                  title="往後移動"
                                  aria-label={`後移背景圖片「${item.label}」`}
                                  className="p-0.5 text-amber-800 hover:bg-amber-200/70 rounded disabled:opacity-30 cursor-pointer disabled:cursor-default"
                                >
                                  <ChevronRight size={10} />
                                </button>
                                <button
                                  type="button"
                                  disabled={bgLibraryBusy}
                                  onClick={() => void handleAdminDeleteBgLibraryImage(item)}
                                  title={`刪除「${item.label}」`}
                                  aria-label={`刪除背景圖片「${item.label}」`}
                                  className="p-0.5 text-red-600 hover:bg-red-100 rounded disabled:opacity-30 cursor-pointer disabled:cursor-default"
                                >
                                  <Trash2 size={10} />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </details>

              {/* 內建背景樣式 */}
              <details
                className="group/sec rounded-lg border border-slate-200 bg-slate-50/70"
                open={bgPresetsOpen}
                onToggle={(e) => setBgPresetsOpen(e.currentTarget.open)}
              >
                <summary className="px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer select-none flex items-center justify-between list-none [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="text-[10px] leading-none text-slate-500 transition-transform group-open/sec:rotate-90"
                    >
                      ▶
                    </span>
                    <span>內建背景樣式</span>
                  </span>
                </summary>
                <div className="px-3 pb-3 pt-2 border-t border-slate-200/70">
                  <div className="grid grid-cols-3 gap-1.5">
                    {BG_TEXTURE_PRESETS.map((preset) => {
                      const active = badgeConfig.bgPattern?.id === preset.id;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleApplyTexturePreset(preset)}
                          title={preset.label}
                          className="group flex flex-col items-center gap-1 cursor-pointer"
                        >
                          <span
                            className={`w-full h-9 rounded-md border transition-colors bg-white block ${
                              active
                                ? 'border-indigo-600 ring-2 ring-indigo-500/40'
                                : 'border-slate-200 group-hover:border-indigo-400'
                            }`}
                            style={{
                              backgroundImage: `url("${bgThumbs[preset.id]}")`,
                              backgroundSize: '100% 100%',
                              backgroundRepeat: 'no-repeat',
                            }}
                          />
                          <span
                            className={`text-[10px] leading-tight truncate w-full text-center ${
                              active ? 'text-indigo-700 font-semibold' : 'text-slate-600'
                            }`}
                          >
                            {preset.label}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </details>

              {/* 內建形狀裝飾（依精確尺寸分類，可多選切換） */}
              <details
                className="group/sec rounded-lg border border-slate-200 bg-slate-50/70"
                open={shapeDecosOpen}
                onToggle={(e) => setShapeDecosOpen(e.currentTarget.open)}
              >
                <summary className="px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer select-none flex items-center justify-between list-none [&::-webkit-details-marker]:hidden">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="text-[10px] leading-none text-slate-500 transition-transform group-open/sec:rotate-90"
                    >
                      ▶
                    </span>
                    <span>內建形狀裝飾（{currentSizeKey}）</span>
                  </span>
                  {activeDecoIds.size > 0 && (
                    <span className="text-[10px] font-medium text-indigo-600 tabular-nums">
                      已選 {activeDecoIds.size}
                    </span>
                  )}
                </summary>
                <div className="px-3 pb-3 pt-2 border-t border-slate-200/70 space-y-2.5">
                  {isAdminMode && (
                    <button
                      type="button"
                      disabled={shapeCount === 0}
                      onClick={() => onAdminPackDeco?.()}
                      className={`w-full py-1.5 px-2 rounded-md text-[11px] font-semibold flex items-center justify-center gap-1 border transition-colors ${
                        shapeCount === 0
                          ? 'border-slate-200 bg-slate-100 text-slate-400 cursor-not-allowed'
                          : 'border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-900 cursor-pointer'
                      }`}
                    >
                      <Plus size={12} />
                      <span>
                        {shapeCount > 0
                          ? `打包畫布全部形狀（${shapeCount} 個）為 ${currentSizeKey} 裝飾`
                          : '先在畫布加入形狀即可打包為裝飾'}
                      </span>
                    </button>
                  )}

                  {!isAdminMode ? (
                    matchingShapeDecos.length === 0 ? (
                      <p className="text-[11px] text-slate-400 text-center py-2">
                        目前尺寸（{currentSizeKey} mm）尚無適用形狀裝飾
                      </p>
                    ) : (
                      <div className="grid grid-cols-3 gap-1.5">
                        {matchingShapeDecos.map((deco) => {
                          const active = activeDecoIds.has(deco.id);
                          return (
                            <div key={deco.id} className="flex flex-col items-center gap-1">
                              <button
                                type="button"
                                aria-pressed={active}
                                onClick={() => handleToggleShapeDeco(deco)}
                                title={active ? `取消「${deco.label}」` : `加入「${deco.label}」`}
                                className="group flex flex-col items-center gap-1 cursor-pointer w-full"
                              >
                                <span
                                  className={`relative w-full h-10 rounded-md border bg-slate-200/80 overflow-hidden block transition-colors ${
                                    active
                                      ? 'border-indigo-600 ring-2 ring-indigo-500/40'
                                      : 'border-slate-200 group-hover:border-indigo-400'
                                  }`}
                                >
                                  <ShapeDecoThumb deco={deco} />
                                  {active && (
                                    <span
                                      aria-hidden="true"
                                      className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-indigo-600 text-white flex items-center justify-center shadow-sm"
                                    >
                                      <Check size={10} strokeWidth={3} />
                                    </span>
                                  )}
                                </span>
                                <span
                                  className={`text-[10px] leading-tight truncate w-full text-center ${
                                    active ? 'text-indigo-700 font-semibold' : 'text-slate-600'
                                  }`}
                                >
                                  {deco.label}
                                </span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )
                  ) : shapeDecoGroups.length === 0 ? (
                    <p className="text-[11px] text-slate-400 text-center py-2">目前沒有形狀裝飾</p>
                  ) : (
                    <div className="space-y-3">
                      {shapeDecoGroups.map((group) => (
                        <div key={group.sizeKey} className="space-y-1.5">
                          <div className="flex items-center justify-between text-[10px] text-slate-500">
                            <span className="font-semibold text-slate-600">
                              {group.sizeKey} mm
                              {group.presetName ? `・${group.presetName}` : ''}
                            </span>
                            <span
                              className={
                                group.isCurrentSize
                                  ? 'px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 font-medium'
                                  : 'px-1.5 py-0.5 rounded bg-slate-200/70 text-slate-500'
                              }
                            >
                              {group.isCurrentSize ? '目前尺寸' : '僅限此尺寸'}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {group.items.map((deco, groupIdx) => {
                              const active = group.isCurrentSize && activeDecoIds.has(deco.id);
                              return (
                                <div key={deco.id} className="flex flex-col items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={!group.isCurrentSize}
                                    aria-pressed={active}
                                    onClick={() => handleToggleShapeDeco(deco)}
                                    title={
                                      !group.isCurrentSize
                                        ? `僅適用於 ${group.sizeKey} mm 名牌`
                                        : active
                                          ? `取消「${deco.label}」`
                                          : `加入「${deco.label}」`
                                    }
                                    className={`group flex flex-col items-center gap-1 w-full ${
                                      group.isCurrentSize
                                        ? 'cursor-pointer'
                                        : 'opacity-60 cursor-not-allowed'
                                    }`}
                                  >
                                    <span
                                      className={`relative w-full h-10 rounded-md border bg-slate-200/80 overflow-hidden block transition-colors ${
                                        active
                                          ? 'border-indigo-600 ring-2 ring-indigo-500/40'
                                          : group.isCurrentSize
                                            ? 'border-slate-200 group-hover:border-indigo-400'
                                            : 'border-slate-200'
                                      }`}
                                    >
                                      <ShapeDecoThumb deco={deco} />
                                      {active && (
                                        <span
                                          aria-hidden="true"
                                          className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-indigo-600 text-white flex items-center justify-center shadow-sm"
                                        >
                                          <Check size={10} strokeWidth={3} />
                                        </span>
                                      )}
                                    </span>
                                    <span
                                      className={`text-[10px] leading-tight truncate w-full text-center ${
                                        active ? 'text-indigo-700 font-semibold' : 'text-slate-600'
                                      }`}
                                    >
                                      {deco.label}
                                    </span>
                                  </button>

                                  <div className="flex items-center justify-center gap-0.5 bg-amber-50 border border-amber-200 rounded px-0.5 py-0.5 w-full">
                                    <button
                                      type="button"
                                      onClick={() => onAdminEditDeco?.(deco)}
                                      title={`載入畫布編輯「${deco.label}」`}
                                      aria-label={`編輯裝飾「${deco.label}」`}
                                      className="p-0.5 text-amber-800 hover:bg-amber-200/70 rounded cursor-pointer"
                                    >
                                      <Pencil size={10} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={groupIdx === 0}
                                      onClick={() => onAdminMoveDeco?.(deco.id, -1)}
                                      title="往前移動"
                                      aria-label={`前移裝飾「${deco.label}」`}
                                      className="p-0.5 text-amber-800 hover:bg-amber-200/70 rounded disabled:opacity-30 cursor-pointer disabled:cursor-default"
                                    >
                                      <ChevronLeft size={10} />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={groupIdx === group.items.length - 1}
                                      onClick={() => onAdminMoveDeco?.(deco.id, 1)}
                                      title="往後移動"
                                      aria-label={`後移裝飾「${deco.label}」`}
                                      className="p-0.5 text-amber-800 hover:bg-amber-200/70 rounded disabled:opacity-30 cursor-pointer disabled:cursor-default"
                                    >
                                      <ChevronRight size={10} />
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (
                                          window.confirm(`確定要刪除形狀裝飾「${deco.label}」嗎？`)
                                        ) {
                                          onAdminDeleteDeco?.(deco.id);
                                        }
                                      }}
                                      title={`刪除「${deco.label}」`}
                                      aria-label={`刪除裝飾「${deco.label}」`}
                                      className="p-0.5 text-rose-600 hover:bg-rose-100 rounded cursor-pointer"
                                    >
                                      <Trash2 size={10} />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </details>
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
                        onClick={() => onSelectElement(el.id)}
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
          <div key={selectedElement.id} className="space-y-4">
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
                {(selectedElement.type === 'text' || selectedElement.type === 'data') && (
                  <button
                    type="button"
                    onClick={() => {
                      if (selectedElement.type === 'text') {
                        const trimmed = selectedElement.content.trim();
                        const inner =
                          trimmed.startsWith('[') && trimmed.endsWith(']') && trimmed.length > 2
                            ? trimmed.slice(1, -1)
                            : null;
                        const matched =
                          columns.find((col) => col === trimmed) ??
                          (inner !== null ? columns.find((col) => col === inner) : undefined);
                        onUpdateElement(selectedElement.id, {
                          type: 'data',
                          content: matched ?? inner ?? selectedElement.content,
                        });
                      } else {
                        const field = selectedElement.content;
                        const previewText =
                          previewData !== null &&
                          Object.prototype.hasOwnProperty.call(previewData, field)
                            ? previewData[field]
                            : field.startsWith('[') && field.endsWith(']') && field.length > 2
                              ? field
                              : `[${field}]`;
                        onUpdateElement(selectedElement.id, {
                          type: 'text',
                          content: previewText,
                        });
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-slate-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-md cursor-pointer transition-colors"
                    title={
                      selectedElement.type === 'text'
                        ? '轉換為資料方塊（自動對應同名欄位）'
                        : '轉換為純文字方塊（保留目前預覽文字）'
                    }
                    aria-label={selectedElement.type === 'text' ? '轉成資料' : '轉成文字'}
                  >
                    {selectedElement.type === 'text' ? (
                      <>
                        <Database size={13} />
                        <span>轉成資料</span>
                      </>
                    ) : (
                      <>
                        <Type size={13} />
                        <span>轉成文字</span>
                      </>
                    )}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDuplicateElement(selectedElement.id)}
                  className="p-1.5 text-gray-500 hover:text-indigo-600 hover:bg-indigo-50 rounded-md cursor-pointer"
                  title="複製元素 (Ctrl+D)"
                  aria-label="複製元素"
                >
                  <Copy size={15} />
                </button>
                <button
                  type="button"
                  onClick={() => onDeleteElement(selectedElement.id)}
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
                    {selectedElement.type === 'data' ? '欄位標題' : '內容'}
                  </label>
                  {selectedElement.type === 'text' ? (
                    <textarea
                      id="el-content"
                      rows={selectedElement.overflow === 'wrap' ? 3 : 1}
                      value={selectedElement.content}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.id, { content: e.target.value })
                      }
                      className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-y"
                    />
                  ) : !isAdminMode && hasExcelData && columns.length === 0 ? (
                    <div className="space-y-1.5">
                      <input
                        id="el-content"
                        type="text"
                        readOnly
                        value={selectedElement.content}
                        className="w-full border border-amber-300 rounded-lg px-3 py-1.5 text-sm bg-amber-50/60 text-amber-900 cursor-not-allowed"
                      />
                      <p role="status" className="text-[11px] text-amber-700 leading-snug">
                        所有欄位已在步驟 1 停用，請返回步驟 1 重新加入欄位，或轉為純文字。
                      </p>
                    </div>
                  ) : isAdminMode || columns.length === 0 ? (
                    <>
                      <input
                        id="el-content"
                        type="text"
                        list={columns.length > 0 ? 'data-field-columns' : undefined}
                        value={selectedElement.content}
                        onChange={(e) =>
                          onUpdateElement(selectedElement.id, { content: e.target.value })
                        }
                        placeholder="輸入資料欄位標題"
                        className="w-full border border-gray-300 rounded-lg px-3 py-1.5 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                      />
                      {columns.length > 0 && (
                        <datalist id="data-field-columns">
                          {columns.map((col) => (
                            <option key={col} value={col} />
                          ))}
                        </datalist>
                      )}
                    </>
                  ) : (
                    <select
                      id="el-content"
                      value={selectedElement.content}
                      onChange={(e) =>
                        onUpdateElement(selectedElement.id, { content: e.target.value })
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
                            onUpdateElement(selectedElement.id, { fontFamily: added.value });
                            onSetTemplateMsg({ type: 'ok', text: `已載入字型：${added.label}（僅本次使用）` });
                          } catch (err) {
                            onSetTemplateMsg({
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
                      onUpdateElement(selectedElement.id, { fontFamily: nextFont });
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
                  {isCustomFontMissing(selectedElement.fontFamily, allFontOptions) && (
                    <p role="status" className="mt-1 text-[11px] text-amber-700 leading-snug">
                      此本機字型尚未載入（重整後需重新上傳），預覽與輸出將退回系統字型
                    </p>
                  )}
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
                        onUpdateElement(selectedElement.id, { fontSize: val })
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
                        onUpdateElement(selectedElement.id, { fontWeight: e.target.value })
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
                          disabled={isJustify}
                          title={isJustify ? '分散對齊時自動分配字距，無法手動調整' : undefined}
                          value={selectedElement.letterSpacing ?? 0}
                          onChange={(val) =>
                            onUpdateElement(selectedElement.id, { letterSpacing: val })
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
                        onUpdateElement(selectedElement.id, { lineHeight: val })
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
                      onScrubStart={() => startSliderDrag(`el-color:${selectedElement.id}`)}
                      onScrubEnd={() => endSliderDrag(`el-color:${selectedElement.id}`)}
                      onChange={(color) =>
                        updateElementColor(
                          selectedElement.id,
                          { color },
                          `el-color:${selectedElement.id}`,
                        )
                      }
                    />
                  </div>
                  <div>
                    <span className="block text-xs text-slate-500 mb-1">背景底色</span>
                    <ColorPicker
                      label="背景底色"
                      color={selectedElement.backgroundColor || 'transparent'}
                      onScrubStart={() => startSliderDrag(`el-bg:${selectedElement.id}`)}
                      onScrubEnd={() => endSliderDrag(`el-bg:${selectedElement.id}`)}
                      onChange={(color) =>
                        updateElementColor(
                          selectedElement.id,
                          { backgroundColor: color },
                          `el-bg:${selectedElement.id}`,
                        )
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
                    onScrubStart={() => startSliderDrag(`el-glow:${selectedElement.id}`)}
                    onScrubEnd={() => endSliderDrag(`el-glow:${selectedElement.id}`)}
                    onChange={(color) =>
                      updateElementColor(
                        selectedElement.id,
                        { textGlowColor: color },
                        `el-glow:${selectedElement.id}`,
                      )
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
                          onUpdateElement(selectedElement.id, { textAlign: val })
                        }
                        className={`flex-1 flex justify-center py-1.5 rounded-md transition-all cursor-pointer ${
                          selectedElement.textAlign === val
                            ? 'bg-white shadow-sm text-indigo-600'
                            : 'text-gray-500 hover:text-gray-700'
                        }`}
                        title={title}
                        aria-label={title}
                        aria-pressed={selectedElement.textAlign === val}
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
                      onUpdateElement(selectedElement.id, {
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
              const currentOpacity = selectedElement.opacity ?? 100;
              return (
                <div className="space-y-3">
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
                        onPointerDown={() => startSliderDrag(`img-scale:${selectedElement.id}`)}
                        onPointerUp={() => endSliderDrag(`img-scale:${selectedElement.id}`)}
                        onPointerCancel={() => endSliderDrag(`img-scale:${selectedElement.id}`)}
                        onBlur={() => endSliderDrag(`img-scale:${selectedElement.id}`)}
                        onChange={(e) => {
                          const newScale = parseFloat(e.target.value);
                          updateElementCoalesced(
                            selectedElement.id,
                            {
                              scale: newScale,
                              width: origW * newScale,
                              height: origH * newScale,
                            },
                            `img-scale:${selectedElement.id}`,
                          );
                        }}
                        className="w-full accent-indigo-600"
                      />
                      <span className="text-xs text-gray-600 min-w-[4ch] tabular-nums text-right">
                        {Math.round(currentScale * 100)}%
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="img-opacity" className="text-xs text-gray-500">
                        不透明度 (%)
                      </label>
                      <NumberInput
                        id="img-opacity"
                        min={0}
                        max={100}
                        value={currentOpacity}
                        onChange={(val) =>
                          updateElementCoalesced(
                            selectedElement.id,
                            { opacity: val },
                            `img-opacity:${selectedElement.id}`,
                          )
                        }
                        className="w-16 h-7 border border-slate-300 rounded-md px-1.5 text-xs text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="1"
                      aria-label="圖片不透明度滑桿"
                      value={currentOpacity}
                      onPointerDown={() => startSliderDrag(`img-opacity:${selectedElement.id}`)}
                      onPointerUp={() => endSliderDrag(`img-opacity:${selectedElement.id}`)}
                      onPointerCancel={() => endSliderDrag(`img-opacity:${selectedElement.id}`)}
                      onBlur={() => endSliderDrag(`img-opacity:${selectedElement.id}`)}
                      onChange={(e) =>
                        updateElementCoalesced(
                          selectedElement.id,
                          { opacity: Number(e.target.value) },
                          `img-opacity:${selectedElement.id}`,
                        )
                      }
                      className="w-full accent-indigo-600"
                    />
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
                        onUpdateElement(selectedElement.id, {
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
                          onScrubStart={() => startSliderDrag(`shape-fill:${selectedElement.id}`)}
                          onScrubEnd={() => endSliderDrag(`shape-fill:${selectedElement.id}`)}
                          onChange={(color) =>
                            updateElementColor(
                              selectedElement.id,
                              { fillColor: color },
                              `shape-fill:${selectedElement.id}`,
                            )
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
                        onScrubStart={() => startSliderDrag(`shape-stroke:${selectedElement.id}`)}
                        onScrubEnd={() => endSliderDrag(`shape-stroke:${selectedElement.id}`)}
                        onChange={(color) =>
                          updateElementColor(
                            selectedElement.id,
                            { strokeColor: color },
                            `shape-stroke:${selectedElement.id}`,
                          )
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
                        value={selectedElement.strokeWidth ?? (isLine || isWave ? 4 : 0)}
                        onChange={(val) =>
                          onUpdateElement(selectedElement.id, { strokeWidth: val })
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
                          onUpdateElement(selectedElement.id, {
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
                          onUpdateElement(selectedElement.id, { borderRadius: val })
                        }
                        className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>
                  )}

                  {kind === 'triangle' && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <label htmlFor="shape-tri-apex" className="text-xs text-slate-500">
                          頂點位置 (%)
                        </label>
                        <NumberInput
                          id="shape-tri-apex"
                          min={0}
                          max={100}
                          value={selectedElement.triangleApex ?? 50}
                          onChange={(val) =>
                            updateElementCoalesced(
                              selectedElement.id,
                              { triangleApex: val },
                              `tri-apex:${selectedElement.id}`,
                            )
                          }
                          className="w-16 h-7 border border-slate-300 rounded-md px-1.5 text-xs text-right tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                        />
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        step="1"
                        aria-label="三角形頂點位置滑桿"
                        value={selectedElement.triangleApex ?? 50}
                        onPointerDown={() => startSliderDrag(`tri-apex:${selectedElement.id}`)}
                        onPointerUp={() => endSliderDrag(`tri-apex:${selectedElement.id}`)}
                        onPointerCancel={() => endSliderDrag(`tri-apex:${selectedElement.id}`)}
                        onBlur={() => endSliderDrag(`tri-apex:${selectedElement.id}`)}
                        onChange={(e) =>
                          updateElementCoalesced(
                            selectedElement.id,
                            { triangleApex: Number(e.target.value) },
                            `tri-apex:${selectedElement.id}`,
                          )
                        }
                        className="w-full accent-amber-500"
                      />
                    </div>
                  )}

                  {isWave && (
                    <div className="space-y-2.5 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={waveFill}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            const needsStrokeColor =
                              !checked &&
                              (!selectedElement.strokeColor ||
                                selectedElement.strokeColor === 'transparent');
                            const fallbackStrokeColor =
                              selectedElement.fillColor &&
                              selectedElement.fillColor !== 'transparent'
                                ? selectedElement.fillColor
                                : DEFAULT_THEME_COLOR;
                            onUpdateElement(selectedElement.id, {
                              waveFill: checked,
                              ...(!checked && (selectedElement.strokeWidth ?? 0) < 2
                                ? { strokeWidth: 2 }
                                : {}),
                              ...(needsStrokeColor ? { strokeColor: fallbackStrokeColor } : {}),
                            });
                          }}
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
                          decimals={0}
                          value={selectedElement.waveCount ?? 2}
                          onChange={(val) =>
                            onUpdateElement(selectedElement.id, { waveCount: Math.round(val) })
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
                    onClick={() => handleAlignToBadge(selectedElement, mode)}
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
                      value={selectedElement.x}
                      onChange={(val) => onUpdateElement(selectedElement.id, { x: val })}
                      className="w-full h-8 border border-slate-300 rounded-md px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                    />
                  </div>
                  <div>
                    <label htmlFor="el-y" className="block text-[11px] text-slate-500 mb-1">Y 座標</label>
                    <NumberInput
                      id="el-y"
                      min={-Math.round(badgePxHeight * 2)}
                      max={Math.round(badgePxHeight * 2)}
                      value={selectedElement.y}
                      onChange={(val) => onUpdateElement(selectedElement.id, { y: val })}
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
                          value={selectedElement.width}
                          onChange={(val) => onUpdateElement(selectedElement.id, { width: val })}
                          className="w-full h-8 border border-slate-300 rounded-md px-2 text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                        />
                      </div>
                      <div>
                        <label htmlFor="el-h" className="block text-[11px] text-slate-500 mb-1">高度</label>
                        <NumberInput
                          id="el-h"
                          min={4}
                          max={Math.round(badgePxHeight * 3)}
                          value={selectedElement.height}
                          onChange={(val) => onUpdateElement(selectedElement.id, { height: val })}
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
                    onChange={(val) =>
                      updateElementCoalesced(
                        selectedElement.id,
                        { rotation: val },
                        `rot:${selectedElement.id}`,
                      )
                    }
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
                  onPointerDown={() => startSliderDrag(`rot:${selectedElement.id}`)}
                  onPointerUp={() => endSliderDrag(`rot:${selectedElement.id}`)}
                  onPointerCancel={() => endSliderDrag(`rot:${selectedElement.id}`)}
                  onBlur={() => endSliderDrag(`rot:${selectedElement.id}`)}
                  onChange={(e) =>
                    updateElementCoalesced(
                      selectedElement.id,
                      { rotation: Number(e.target.value) },
                      `rot:${selectedElement.id}`,
                    )
                  }
                  className="w-full accent-indigo-600"
                />
                <div className="grid grid-cols-4 gap-1.5">
                  {[-90, 0, 90, 180].map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => {
                        lastPatternEditRef.current = null;
                        onUpdateElement(selectedElement.id, { rotation: deg });
                      }}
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

      <div className="p-3 border-t border-slate-200 bg-slate-50/80 flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => onStepChange(1)}
          title="返回匯入資料（保留目前設計）"
          className="px-3 py-2.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-medium transition-colors flex items-center justify-center gap-1.5 text-sm shrink-0 cursor-pointer"
        >
          <ArrowLeft size={15} />
          <span>上一步</span>
        </button>
        <button
          type="button"
          onClick={() => onStepChange(3)}
          className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white font-semibold py-2.5 px-3 rounded-xl shadow-xs transition-colors flex items-center justify-center gap-1.5 text-sm cursor-pointer"
        >
          <span>下一步：預覽輸出</span>
          <ArrowRight size={16} />
        </button>
      </div>
      </div>
    </div>
  );
}
