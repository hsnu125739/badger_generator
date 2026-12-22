import React, { useState, useMemo, useRef, useEffect } from 'react';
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
} from 'lucide-react';
import type {
  BadgeConfig,
  BadgeElement,
  BgPatternConfig,
  CornerPos,
  GlowPos,
  GradientDir,
  PrintConfig,
  ShapeKind,
  StrokeStyle,
  TextOverflowMode,
} from '../types.ts';
import NumberInput from './NumberInput.tsx';
import ColorPicker from './ColorPicker.tsx';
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
  SHAPE_DECO_PRESETS,
  buildBackgroundSvg,
  buildShapeDecoElements,
  buildShapeDecoThumbUri,
  createDefaultBgPattern,
  defaultLowPolyContrast,
  type BgTexturePreset,
  type ShapeDecoId,
} from '../utils/presets.ts';

const GRADIENT_DIR_OPTIONS: { value: GradientDir; symbol: string; label: string }[] = [
  { value: 'diag-br', symbol: '↘', label: '左上至右下' },
  { value: 'right', symbol: '→', label: '左至右' },
  { value: 'down', symbol: '↓', label: '上至下' },
  { value: 'diag-bl', symbol: '↙', label: '右上至左下' },
  { value: 'radial', symbol: '⊙', label: '放射狀漸層' },
];

const CORNER_OPTIONS: { value: CornerPos; label: string }[] = [
  { value: 'br', label: '右下' },
  { value: 'bl', label: '左下' },
  { value: 'tr', label: '右上' },
  { value: 'tl', label: '左上' },
];

const GLOW_POS_OPTIONS: { value: GlowPos; label: string }[] = [
  { value: 'tr-bl', label: '右上／左下' },
  { value: 'tl-br', label: '左上／右下' },
  { value: 'all', label: '四周柔光' },
];

const ASPECT_PATTERN_IDS = new Set(['dots', 'stripes', 'grid', 'diamond']);

function PatternSlider({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
}) {
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-gray-500 mb-1">
        <label htmlFor={id}>{label}</label>
        <span className="text-gray-600 font-semibold tabular-nums">
          {value}
          {unit}
        </span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-indigo-600"
      />
    </div>
  );
}

export type TemplateMsg = { type: 'ok' | 'err'; text: string } | null;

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
  const lastPatternEditRef = useRef<{ key: string; at: number; after: BadgeConfig } | null>(null);
  const badgePxWidth = badgeConfig.width * SCALE;
  const badgePxHeight = badgeConfig.height * SCALE;

  // 若期間發生任何其他操作（含 Undo/Redo），重置滑桿復原合併視窗
  useEffect(() => {
    if (lastPatternEditRef.current && badgeConfig !== lastPatternEditRef.current.after) {
      lastPatternEditRef.current = null;
    }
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

  const decoThumbs = useMemo(
    () =>
      Object.fromEntries(
        SHAPE_DECO_PRESETS.map((deco) => [
          deco.id,
          buildShapeDecoThumbUri(deco.id, DEFAULT_THEME_COLOR),
        ]),
      ),
    [],
  );

  const activeDecoIds = useMemo(() => {
    const ids = new Set<ShapeDecoId>();
    for (const el of badgeConfig.elements) {
      if (el.decoId) ids.add(el.decoId);
    }
    return ids;
  }, [badgeConfig.elements]);

  const layersDescending = useMemo(
    () => [...badgeConfig.elements].sort((a, b) => (b.zIndex ?? 0) - (a.zIndex ?? 0)),
    [badgeConfig.elements],
  );

  const commitBadgeSize = (width: number, height: number) => {
    lastPatternEditRef.current = null;
    onCommitBadgeConfig((prev) => ({
      ...prev,
      width,
      height,
      ...(prev.bgPattern && ASPECT_PATTERN_IDS.has(prev.bgPattern.id)
        ? { backgroundImage: buildBackgroundSvg(prev.bgPattern, width, height) }
        : {}),
    }));
  };

  const handleApplyTexturePreset = (preset: BgTexturePreset) => {
    lastPatternEditRef.current = null;
    const pattern = createDefaultBgPattern(preset.id, DEFAULT_THEME_COLOR);
    const dataUrl = buildBackgroundSvg(pattern, badgeConfig.width, badgeConfig.height);
    onCommitBadgeConfig((prev) => ({
      ...prev,
      bgPattern: pattern,
      backgroundImage: dataUrl,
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
    const last = lastPatternEditRef.current;
    const canCoalesce =
      coalesceKey !== undefined &&
      last !== null &&
      last.key === coalesceKey &&
      last.after === badgeConfig &&
      now - last.at < 500;
    let nextSnapshot: BadgeConfig | null = null;
    onCommitBadgeConfig(
      (prev) => {
        if (!prev.bgPattern) return prev;
        const nextPattern: BgPatternConfig = { ...prev.bgPattern, ...patch };
        nextSnapshot = {
          ...prev,
          bgPattern: nextPattern,
          backgroundImage: buildBackgroundSvg(nextPattern, prev.width, prev.height),
        };
        return nextSnapshot;
      },
      undefined,
      canCoalesce,
    );
    if (coalesceKey && nextSnapshot) {
      lastPatternEditRef.current = { key: coalesceKey, at: now, after: nextSnapshot };
    } else {
      lastPatternEditRef.current = null;
    }
  };

  const handleToggleShapeDeco = (id: ShapeDecoId) => {
    lastPatternEditRef.current = null;
    const isActive = activeDecoIds.has(id);
    if (isActive) {
      onCommitBadgeConfig((prev) => ({
        ...prev,
        elements: normalizeZOrder(prev.elements.filter((el) => el.decoId !== id)),
      }));
      return;
    }
    const created = buildShapeDecoElements(
      id,
      badgeConfig.width,
      badgeConfig.height,
      DEFAULT_THEME_COLOR,
    );
    onCommitBadgeConfig((prev) => ({
      ...prev,
      elements: normalizeZOrder([
        ...created.map((el) => ({ ...el, zIndex: 0 })),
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
      onCommitBadgeConfig((prev) => ({
        ...prev,
        backgroundImage: dataUrl,
        bgPattern: undefined,
        backgroundMode: 'stretch',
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

  return (
    <div className="w-full lg:w-80 h-[44dvh] lg:h-full bg-white border-t lg:border-t-0 lg:border-l border-slate-200 flex flex-col z-20 shrink-0 min-h-0">
      <div className="px-4 py-2.5 border-b border-slate-200 bg-slate-50/70 flex items-center justify-between shrink-0">
        <div className="flex items-center gap-2">
          <Settings size={16} className="text-slate-500" />
          <h3 className="font-semibold text-slate-800 text-sm">屬性設定</h3>
        </div>
        <button
          type="button"
          onClick={() => {
            if (window.confirm('確定要清空目前的設計版型嗎？（名單資料會保留）')) {
              onCommitBadgeConfig(() => INITIAL_BADGE_CONFIG);
              onSelectElement(null);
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
            onClick={() => onSetTemplateMsg(null)}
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
                    step={0.1}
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
                    step={0.1}
                    onChange={(val) => commitBadgeSize(badgeConfig.width, val)}
                    className="w-full h-9 border border-slate-300 rounded-lg px-2.5 text-sm tabular-nums focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                  />
                </div>
              </div>
            </div>

            {/* 背景圖片與樣式參數 */}
            <div className="pt-2 border-t border-gray-100 space-y-3">
              <span className="block font-semibold text-gray-700 text-sm">背景圖片</span>
              {badgeConfig.backgroundImage ? (
                <div className="space-y-3">
                  <div className="space-y-1.5">
                    <div
                      role="img"
                      aria-label="背景預覽"
                      className="w-full h-24 rounded border border-gray-200 bg-white"
                      style={{
                        backgroundImage: `url("${badgeConfig.backgroundImage}")`,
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
                      }}
                    />
                    <div className="flex items-center justify-between">
                      <button
                        type="button"
                        onClick={() => {
                          lastPatternEditRef.current = null;
                          onCommitBadgeConfig((prev) => ({
                            ...prev,
                            backgroundImage: null,
                            bgPattern: undefined,
                          }));
                        }}
                        className="text-xs text-red-600 hover:text-red-800 cursor-pointer"
                      >
                        移除背景
                      </button>
                      {badgeConfig.bgPattern && (
                        <span className="text-[11px] text-slate-500">
                          樣式：
                          {BG_TEXTURE_PRESETS.find((p) => p.id === badgeConfig.bgPattern?.id)?.label}
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="space-y-3 pt-2 border-t border-gray-100">
                    {badgeConfig.bgPattern ? (() => {
                      const pat = badgeConfig.bgPattern;
                      const segCls = (active: boolean) =>
                        `py-1.5 text-xs rounded-md border cursor-pointer transition-colors ${
                          active
                            ? 'border-indigo-500 bg-indigo-50 text-indigo-700 font-semibold'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300'
                        }`;
                      return (
                        <div className="space-y-3">
                          {pat.id === 'soft-gradient' && (
                            <>
                              <div>
                                <span className="block text-xs text-gray-500 mb-1">漸層方向</span>
                                <div className="grid grid-cols-5 gap-1">
                                  {GRADIENT_DIR_OPTIONS.map((opt) => (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      title={opt.label}
                                      aria-label={opt.label}
                                      aria-pressed={(pat.gradientDir ?? 'diag-br') === opt.value}
                                      onClick={() => updateBgPattern({ gradientDir: opt.value })}
                                      className={segCls((pat.gradientDir ?? 'diag-br') === opt.value)}
                                    >
                                      {opt.symbol}
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <span className="block text-xs text-gray-500 mb-1">
                                    {pat.gradientDir === 'radial' ? '中心色' : '起始色'}
                                  </span>
                                  <ColorPicker
                                    label={pat.gradientDir === 'radial' ? '中心色' : '起始色'}
                                    color={pat.color1}
                                    allowTransparent
                                    onChange={(c) => updateBgPattern({ color1: c }, 'color1')}
                                  />
                                </div>
                                <div>
                                  <span className="block text-xs text-gray-500 mb-1">
                                    {pat.gradientDir === 'radial' ? '外圍色' : '結束色'}
                                  </span>
                                  <ColorPicker
                                    label={pat.gradientDir === 'radial' ? '外圍色' : '結束色'}
                                    color={pat.color2 ?? '#ffffff'}
                                    allowTransparent
                                    onChange={(c) => updateBgPattern({ color2: c }, 'color2')}
                                  />
                                </div>
                              </div>
                              <PatternSlider
                                id="pat-grad-mid"
                                label="比例"
                                value={pat.gradientMid ?? 50}
                                min={0}
                                max={100}
                                unit="%"
                                onChange={(v) => updateBgPattern({ gradientMid: v }, 'gradientMid')}
                              />
                            </>
                          )}

                          {pat.id === 'corner-glow' && (
                            <>
                              <div>
                                <span className="block text-xs text-gray-500 mb-1">柔光位置</span>
                                <div className="grid grid-cols-3 gap-1">
                                  {GLOW_POS_OPTIONS.map((opt) => (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      aria-pressed={(pat.glowPos ?? 'tr-bl') === opt.value}
                                      onClick={() => updateBgPattern({ glowPos: opt.value })}
                                      className={segCls((pat.glowPos ?? 'tr-bl') === opt.value)}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <span className="block text-xs text-gray-500 mb-1">柔光色 1</span>
                                  <ColorPicker
                                    label="柔光色 1"
                                    color={pat.color1}
                                    allowTransparent
                                    onChange={(c) => updateBgPattern({ color1: c }, 'color1')}
                                  />
                                </div>
                                <div>
                                  <span className="block text-xs text-gray-500 mb-1">柔光色 2</span>
                                  <ColorPicker
                                    label="柔光色 2"
                                    color={pat.color2 ?? 'transparent'}
                                    allowTransparent
                                    onChange={(c) => updateBgPattern({ color2: c }, 'color2')}
                                  />
                                </div>
                              </div>
                              <PatternSlider
                                id="pat-glow-size"
                                label="柔光大小"
                                value={pat.glowSize ?? 65}
                                min={25}
                                max={100}
                                unit="%"
                                onChange={(v) => updateBgPattern({ glowSize: v }, 'glowSize')}
                              />
                            </>
                          )}

                          {pat.id === 'corner-curves' && (
                            <>
                              <div>
                                <span className="block text-xs text-gray-500 mb-1">主色</span>
                                <ColorPicker
                                  label="曲線主色"
                                  color={pat.color1}
                                  onChange={(c) => updateBgPattern({ color1: c }, 'color1')}
                                />
                              </div>
                              <div>
                                <span className="block text-xs text-gray-500 mb-1">角落位置</span>
                                <div className="grid grid-cols-4 gap-1">
                                  {CORNER_OPTIONS.map((opt) => (
                                    <button
                                      key={opt.value}
                                      type="button"
                                      aria-pressed={(pat.corner ?? 'br') === opt.value}
                                      onClick={() => updateBgPattern({ corner: opt.value })}
                                      className={segCls((pat.corner ?? 'br') === opt.value)}
                                    >
                                      {opt.label}
                                    </button>
                                  ))}
                                </div>
                              </div>
                              <PatternSlider
                                id="pat-curve-w"
                                label="寬度限制"
                                value={pat.widthPct ?? 70}
                                min={30}
                                max={100}
                                unit="%"
                                onChange={(v) => updateBgPattern({ widthPct: v }, 'widthPct')}
                              />
                              <PatternSlider
                                id="pat-curve-h"
                                label="高度限制"
                                value={pat.heightPct ?? 100}
                                min={30}
                                max={100}
                                unit="%"
                                onChange={(v) => updateBgPattern({ heightPct: v }, 'heightPct')}
                              />
                              <PatternSlider
                                id="pat-curve-wash"
                                label="底色暈染"
                                value={pat.washOpacity ?? 100}
                                min={0}
                                max={100}
                                unit="%"
                                onChange={(v) => updateBgPattern({ washOpacity: v }, 'washOpacity')}
                              />
                            </>
                          )}

                          {pat.id === 'low-poly' && (
                            <>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <span className="block text-xs text-gray-500 mb-1">左側主色</span>
                                  <ColorPicker
                                    label="左側主色"
                                    color={pat.color1}
                                    onChange={(c) => updateBgPattern({ color1: c }, 'color1')}
                                  />
                                </div>
                                <div>
                                  <div className="flex items-center justify-between mb-1">
                                    <span className="text-xs text-gray-500">右側對比色</span>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        updateBgPattern({
                                          color2: defaultLowPolyContrast(pat.color1),
                                        })
                                      }
                                      className="text-[10px] text-indigo-600 hover:text-indigo-800 cursor-pointer"
                                    >
                                      自動
                                    </button>
                                  </div>
                                  <ColorPicker
                                    label="右側對比色"
                                    color={pat.color2 ?? defaultLowPolyContrast(pat.color1)}
                                    onChange={(c) => updateBgPattern({ color2: c }, 'color2')}
                                  />
                                </div>
                              </div>
                              <PatternSlider
                                id="pat-poly-horiz"
                                label="橫線密度"
                                value={pat.polyHoriz ?? 6}
                                min={2}
                                max={16}
                                unit=" 排"
                                onChange={(v) => updateBgPattern({ polyHoriz: v }, 'polyHoriz')}
                              />
                              <PatternSlider
                                id="pat-poly-diag"
                                label="斜線密度"
                                value={pat.polyDiag ?? 9}
                                min={3}
                                max={24}
                                unit=" 欄"
                                onChange={(v) =>
                                  updateBgPattern(
                                    {
                                      polyDiag: v,
                                      ...(pat.polySkew !== undefined && pat.polySkew > v
                                        ? { polySkew: v }
                                        : {}),
                                    },
                                    'polyDiag',
                                  )
                                }
                              />
                              <PatternSlider
                                id="pat-poly-skew"
                                label="斜線傾斜"
                                value={Math.min(
                                  pat.polyDiag ?? 9,
                                  pat.polySkew ?? Math.min(pat.polyDiag ?? 9, (pat.polyHoriz ?? 6) / 2),
                                )}
                                min={0}
                                max={pat.polyDiag ?? 9}
                                step={0.5}
                                onChange={(v) => updateBgPattern({ polySkew: v }, 'polySkew')}
                              />
                              <PatternSlider
                                id="pat-poly-rand"
                                label="隨機度"
                                value={pat.polyRandom ?? 45}
                                min={0}
                                max={100}
                                unit="%"
                                onChange={(v) => updateBgPattern({ polyRandom: v }, 'polyRandom')}
                              />
                              <PatternSlider
                                id="pat-poly-veil"
                                label="中央柔白"
                                value={pat.centerVeil ?? 45}
                                min={0}
                                max={100}
                                unit="%"
                                onChange={(v) => updateBgPattern({ centerVeil: v }, 'centerVeil')}
                              />
                            </>
                          )}

                          {(pat.id === 'dots' ||
                            pat.id === 'stripes' ||
                            pat.id === 'grid' ||
                            pat.id === 'diamond') && (
                            <>
                              <div className="grid grid-cols-2 gap-2">
                                <div>
                                  <span className="block text-xs text-gray-500 mb-1">
                                    {pat.id === 'dots'
                                      ? '點色'
                                      : pat.id === 'stripes'
                                        ? '條紋色'
                                        : '線條色'}
                                  </span>
                                  <ColorPicker
                                    label={
                                      pat.id === 'dots'
                                        ? '點色'
                                        : pat.id === 'stripes'
                                          ? '條紋色'
                                          : '線條色'
                                    }
                                    color={pat.color1}
                                    allowTransparent
                                    onChange={(c) => updateBgPattern({ color1: c }, 'color1')}
                                  />
                                </div>
                                <div>
                                  <span className="block text-xs text-gray-500 mb-1">底色</span>
                                  <ColorPicker
                                    label="底色"
                                    color={pat.color2 ?? '#ffffff'}
                                    allowTransparent
                                    onChange={(c) => updateBgPattern({ color2: c }, 'color2')}
                                  />
                                </div>
                              </div>
                              {(pat.id === 'stripes' || pat.id === 'diamond') && (
                                <PatternSlider
                                  id="pat-angle"
                                  label="角度"
                                  value={pat.angle ?? (pat.id === 'stripes' ? 45 : 0)}
                                  min={0}
                                  max={180}
                                  unit="°"
                                  onChange={(v) => updateBgPattern({ angle: v }, 'angle')}
                                />
                              )}
                              <PatternSlider
                                id="pat-size"
                                label={
                                  pat.id === 'dots'
                                    ? '點大小'
                                    : pat.id === 'stripes'
                                      ? '條紋粗細'
                                      : '線寬'
                                }
                                value={
                                  pat.size ??
                                  (pat.id === 'dots'
                                    ? 1.4
                                    : pat.id === 'stripes'
                                      ? 4
                                      : pat.id === 'grid'
                                        ? 1
                                        : 1.2)
                                }
                                min={pat.id === 'dots' ? 0.6 : pat.id === 'stripes' ? 1 : 0.5}
                                max={pat.id === 'dots' ? 3.5 : pat.id === 'stripes' ? 20 : 4}
                                step={pat.id === 'stripes' ? 0.5 : 0.1}
                                unit="px"
                                onChange={(v) => updateBgPattern({ size: v }, 'size')}
                              />
                              <PatternSlider
                                id="pat-spacing"
                                label="間距"
                                value={
                                  pat.spacing ??
                                  (pat.id === 'dots'
                                    ? 24
                                    : pat.id === 'stripes'
                                      ? 16
                                      : pat.id === 'grid'
                                        ? 32
                                        : 40)
                                }
                                min={
                                  pat.id === 'dots'
                                    ? 10
                                    : pat.id === 'stripes'
                                      ? 8
                                      : pat.id === 'grid'
                                        ? 12
                                        : 16
                                }
                                max={pat.id === 'dots' ? 64 : pat.id === 'diamond' ? 100 : 80}
                                unit="px"
                                onChange={(v) => updateBgPattern({ spacing: v }, 'spacing')}
                              />
                            </>
                          )}

                          {pat.id === 'paper' && (
                            <div className="grid grid-cols-2 gap-2">
                              <div>
                                <span className="block text-xs text-gray-500 mb-1">紙底色</span>
                                <ColorPicker
                                  label="紙底色"
                                  color={pat.color1}
                                  allowTransparent
                                  onChange={(c) => updateBgPattern({ color1: c }, 'color1')}
                                />
                              </div>
                              <div>
                                <span className="block text-xs text-gray-500 mb-1">疊色</span>
                                <ColorPicker
                                  label="疊色"
                                  color={pat.color2 ?? 'transparent'}
                                  allowTransparent
                                  onChange={(c) => updateBgPattern({ color2: c }, 'color2')}
                                />
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })() : (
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
                          onChange={(e) => {
                            const nextVal = parseInt(e.target.value, 10);
                            const now = Date.now();
                            const last = lastPatternEditRef.current;
                            const canCoalesce =
                              last !== null &&
                              last.key === 'bgOpacity' &&
                              last.after === badgeConfig &&
                              now - last.at < 500;
                            let nextSnapshot: BadgeConfig | null = null;
                            onCommitBadgeConfig(
                              (prev) => {
                                nextSnapshot = { ...prev, bgOpacity: nextVal };
                                return nextSnapshot;
                              },
                              undefined,
                              canCoalesce,
                            );
                            if (nextSnapshot) {
                              lastPatternEditRef.current = {
                                key: 'bgOpacity',
                                at: now,
                                after: nextSnapshot,
                              };
                            }
                          }}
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
                                  step={0.5}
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
                                  step={0.5}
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

              {/* 內建背景樣式 */}
              <details
                className="rounded-lg border border-slate-200 bg-slate-50/70"
                open={Boolean(badgeConfig.bgPattern) || (badgeConfig.elements.length === 0 && !badgeConfig.backgroundImage)}
              >
                <summary className="px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer select-none">
                  內建背景樣式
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

              {/* 獨立形狀裝飾庫（可多選切換） */}
              <details
                className="rounded-lg border border-slate-200 bg-slate-50/70"
                open={activeDecoIds.size > 0 || badgeConfig.elements.length === 0}
              >
                <summary className="px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer select-none flex items-center justify-between">
                  <span>形狀裝飾庫（可多選）</span>
                  {activeDecoIds.size > 0 && (
                    <span className="text-[10px] font-medium text-indigo-600 tabular-nums">
                      已選 {activeDecoIds.size}
                    </span>
                  )}
                </summary>
                <div className="px-3 pb-3 pt-2 border-t border-slate-200/70">
                  <div className="grid grid-cols-3 gap-1.5">
                    {SHAPE_DECO_PRESETS.map((deco) => {
                      const active = activeDecoIds.has(deco.id);
                      return (
                        <button
                          key={deco.id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => handleToggleShapeDeco(deco.id)}
                          title={active ? `取消「${deco.label}」` : `加入「${deco.label}」`}
                          className="group flex flex-col items-center gap-1 cursor-pointer"
                        >
                          <span
                            className={`relative w-full h-9 rounded-md border bg-white overflow-hidden block transition-colors ${
                              active
                                ? 'border-indigo-600 ring-2 ring-indigo-500/40'
                                : 'border-slate-200 group-hover:border-indigo-400'
                            }`}
                          >
                            <img
                              src={decoThumbs[deco.id]}
                              alt=""
                              className="w-full h-full object-fill"
                            />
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
                      );
                    })}
                  </div>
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
                    內容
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
                          step={0.5}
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
                      onChange={(color) => onUpdateElement(selectedElement.id, { color })}
                    />
                  </div>
                  <div>
                    <span className="block text-xs text-slate-500 mb-1">背景底色</span>
                    <ColorPicker
                      label="背景底色"
                      color={selectedElement.backgroundColor || 'transparent'}
                      onChange={(color) =>
                        onUpdateElement(selectedElement.id, { backgroundColor: color })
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
                      onUpdateElement(selectedElement.id, { textGlowColor: color })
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
                        onUpdateElement(selectedElement.id, {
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
                          onChange={(color) =>
                            onUpdateElement(selectedElement.id, { fillColor: color })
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
                          onUpdateElement(selectedElement.id, { strokeColor: color })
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

                  {isWave && (
                    <div className="space-y-2.5 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
                      <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={waveFill}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            onUpdateElement(selectedElement.id, {
                              waveFill: checked,
                              ...(!checked && (selectedElement.strokeWidth ?? 0) < 1
                                ? { strokeWidth: 2 }
                                : {}),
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
                      value={Math.round(selectedElement.x)}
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
                      value={Math.round(selectedElement.y)}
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
                          value={Math.round(selectedElement.width)}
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
                          value={Math.round(selectedElement.height)}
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
                    onChange={(val) => onUpdateElement(selectedElement.id, { rotation: val })}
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
                    onUpdateElement(selectedElement.id, { rotation: Number(e.target.value) })
                  }
                  className="w-full accent-indigo-600"
                />
                <div className="grid grid-cols-4 gap-1.5">
                  {[-90, 0, 90, 180].map((deg) => (
                    <button
                      key={deg}
                      type="button"
                      onClick={() => onUpdateElement(selectedElement.id, { rotation: deg })}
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
  );
}
