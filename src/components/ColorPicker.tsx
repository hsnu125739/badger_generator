import React, { useState, useEffect, useRef, useLayoutEffect, useId } from 'react';
import { Pipette } from 'lucide-react';
import {
  colorToHexInput,
  hexToOutputColor,
  hslaToHex,
  hslaToString,
  normalizeHex,
  parseColor,
  type HslaColor,
} from '../utils/badge.ts';

type EyeDropperCtor = new () => {
  open: (options?: { signal?: AbortSignal }) => Promise<{ sRGBHex: string }>;
};

function getEyeDropperCtor(): EyeDropperCtor | null {
  if (typeof window === 'undefined') return null;
  const ctor = (window as Window & { EyeDropper?: EyeDropperCtor }).EyeDropper;
  return typeof ctor === 'function' ? ctor : null;
}

interface Props {
  color: string;
  onChange: (color: string) => void;
  allowTransparent?: boolean;
  hideAlpha?: boolean;
  label?: string;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
}

const BASE_PRESET_COLORS = [
  { label: '黑色', value: '#000000' },
  { label: '白色', value: '#ffffff' },
  { label: '深灰', value: '#374151' },
  { label: '紅色', value: '#dc2626' },
  { label: '藍色', value: '#2563eb' },
  { label: '靛藍', value: '#4f46e5' },
  { label: '綠色', value: '#16a34a' },
  { label: '黃色', value: '#eab308' },
];

const PANEL_WIDTH = 256;
const PANEL_MARGIN = 8;

export default function ColorPicker({
  color,
  onChange,
  allowTransparent = false,
  hideAlpha = false,
  label = '顏色選擇器',
  onScrubStart,
  onScrubEnd,
}: Props) {
  const [hsla, setHsla] = useState<HslaColor>(() => {
    const parsed = parseColor(color);
    return hideAlpha ? { ...parsed, a: 1 } : parsed;
  });
  const [hexInput, setHexInput] = useState(() => colorToHexInput(color));
  const [hexError, setHexError] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isPicking, setIsPicking] = useState(false);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const lastEmittedRef = useRef<string | null>(null);
  const isScrubbingRef = useRef(false);
  const isPickingRef = useRef(false);
  const eyeDropperAbortRef = useRef<AbortController | null>(null);
  const onScrubEndRef = useRef(onScrubEnd);
  onScrubEndRef.current = onScrubEnd;
  const panelId = useId();
  const hasEyeDropper = getEyeDropperCtor() !== null;

  const canBeTransparent = allowTransparent && !hideAlpha;

  const presetColors = React.useMemo(
    () =>
      canBeTransparent
        ? [{ label: '透明', value: 'transparent' }, ...BASE_PRESET_COLORS]
        : BASE_PRESET_COLORS,
    [canBeTransparent],
  );

  const startScrub = () => {
    if (isScrubbingRef.current) return;
    isScrubbingRef.current = true;
    onScrubStart?.();
  };

  const endScrub = () => {
    if (!isScrubbingRef.current) return;
    isScrubbingRef.current = false;
    onScrubEndRef.current?.();
  };

  useEffect(() => {
    if (!isOpen) endScrub();
  }, [isOpen]);

  useEffect(
    () => () => {
      endScrub();
      eyeDropperAbortRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    // 僅略過自己剛發出的相同值，避免值未變時旗標卡死而吞掉外部同步
    if (lastEmittedRef.current === color) {
      lastEmittedRef.current = null;
      return;
    }
    lastEmittedRef.current = null;
    const parsed = parseColor(color);
    setHsla(hideAlpha ? { ...parsed, a: 1 } : parsed);
    setHexInput(colorToHexInput(color));
    setHexError(false);
  }, [color, hideAlpha]);

  // 依觸發按鈕位置計算 fixed 座標，避免被側邊欄 overflow 裁切或超出視窗
  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current) return;
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      if (
        rect.bottom < 0 ||
        rect.top > window.innerHeight ||
        rect.right < 0 ||
        rect.left > window.innerWidth
      ) {
        setIsOpen(false);
        return;
      }
      const maxHeight = Math.max(0, window.innerHeight - PANEL_MARGIN * 2);
      const panelHeight = Math.min(panelRef.current?.offsetHeight ?? 320, maxHeight);

      let left = rect.left;
      if (left + PANEL_WIDTH > window.innerWidth - PANEL_MARGIN) {
        left = Math.max(PANEL_MARGIN, window.innerWidth - PANEL_WIDTH - PANEL_MARGIN);
      }

      let top = rect.bottom + 4;
      if (top + panelHeight > window.innerHeight - PANEL_MARGIN) {
        const above = rect.top - panelHeight - 4;
        top =
          above >= PANEL_MARGIN
            ? above
            : window.innerHeight - panelHeight - PANEL_MARGIN;
      }
      top = Math.max(PANEL_MARGIN, top);

      setPanelPos({ top, left });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen, hexError]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      if (isPickingRef.current) return;
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        if (isPickingRef.current) return;
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const isPreset = presetColors.some((c) => c.value.toLowerCase() === color.toLowerCase());

  const handlePresetClick = (val: string) => {
    const parsed = parseColor(val);
    setHsla(hideAlpha ? { ...parsed, a: 1 } : parsed);
    setHexInput(val === 'transparent' ? 'transparent' : val);
    setHexError(false);
    lastEmittedRef.current = val;
    onChange(val);
  };

  const handleHslaChange = (key: keyof HslaColor, value: number) => {
    const nextAlpha = hideAlpha
      ? 1
      : key === 'a'
        ? canBeTransparent
          ? value
          : Math.max(0.01, value)
        : hsla.a <= 0
          ? 1
          : hsla.a;
    const next: HslaColor = { ...hsla, [key]: value, a: nextAlpha };
    const output = hslaToString(next.h, next.s, next.l, next.a);
    setHsla(next);
    setHexInput(next.a <= 0 ? 'transparent' : hslaToHex(next.h, next.s, next.l));
    setHexError(false);
    lastEmittedRef.current = output;
    onChange(output);
  };

  const handleHexChange = (raw: string) => {
    setHexInput(raw);
    const trimmed = raw.trim().toLowerCase();
    if (canBeTransparent && trimmed === 'transparent') {
      setHsla({ h: 0, s: 0, l: 0, a: 0 });
      setHexError(false);
      lastEmittedRef.current = 'transparent';
      onChange('transparent');
      return;
    }
    const normalized = normalizeHex(raw);
    if (!normalized) {
      setHexError(true);
      return;
    }
    // 直接輸出正規化 Hex，避免經整數 HSL 往返轉換造成色偏
    const output = hideAlpha
      ? normalized.slice(0, 7)
      : hexToOutputColor(normalized, canBeTransparent);
    setHsla(parseColor(output));
    setHexError(false);
    lastEmittedRef.current = output;
    onChange(output);
  };

  const handleEyeDropper = async () => {
    const Ctor = getEyeDropperCtor();
    if (!Ctor || isPickingRef.current) return;
    const controller = new AbortController();
    eyeDropperAbortRef.current = controller;
    isPickingRef.current = true;
    setIsPicking(true);
    try {
      const eyeDropper = new Ctor();
      const result = await eyeDropper.open({ signal: controller.signal });
      const normalized = normalizeHex(result.sRGBHex);
      if (!normalized) return;
      const output = normalized.slice(0, 7);
      const parsed = parseColor(output);
      setHsla(hideAlpha ? { ...parsed, a: 1 } : parsed);
      setHexInput(output);
      setHexError(false);
      lastEmittedRef.current = output;
      onChange(output);
    } catch {
      // 使用者按 Esc 取消吸色或瀏覽器中斷時靜默結束
    } finally {
      if (eyeDropperAbortRef.current === controller) {
        eyeDropperAbortRef.current = null;
      }
      isPickingRef.current = false;
      setIsPicking(false);
    }
  };

  const displayColorText = color.toLowerCase() === 'transparent' ? '透明' : color.toUpperCase();

  return (
    <div className="relative" ref={containerRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        aria-expanded={isOpen}
        aria-controls={isOpen ? panelId : undefined}
        aria-label={`${label}：${displayColorText}`}
        className="w-full h-9 border border-slate-300 rounded-lg cursor-pointer flex items-center px-2 gap-2 bg-white hover:border-indigo-400 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500/40 focus-visible:border-indigo-500 transition-colors"
      >
        <span
          className="w-5 h-5 rounded border border-gray-300 shadow-sm shrink-0"
          style={{
            backgroundColor: color,
            backgroundImage:
              color.toLowerCase() === 'transparent'
                ? 'conic-gradient(#ccc 25%, #fff 25%, #fff 50%, #ccc 50%, #ccc 75%, #fff 75%, #fff)'
                : 'none',
            backgroundSize: '8px 8px',
          }}
        />
        <span className="text-xs text-gray-700 truncate font-mono">{displayColorText}</span>
      </button>

      {isOpen && (
        <div
          id={panelId}
          ref={panelRef}
          role="dialog"
          aria-label={label}
          style={{
            position: 'fixed',
            top: `${panelPos.top}px`,
            left: `${panelPos.left}px`,
            width: `${PANEL_WIDTH}px`,
          }}
          className="z-[10000] max-h-[calc(100vh-16px)] overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-2xl p-4 space-y-3"
        >
          <div>
            <div className="text-xs text-gray-500 mb-1.5">快速預設</div>
            <div className="flex flex-wrap gap-1.5">
              {presetColors.map((preset) => {
                const active = color.toLowerCase() === preset.value.toLowerCase();
                return (
                  <button
                    key={preset.value}
                    type="button"
                    title={preset.label}
                    aria-label={preset.label}
                    onClick={() => handlePresetClick(preset.value)}
                    className={`w-6 h-6 rounded border cursor-pointer transition-transform hover:scale-110 ${
                      active ? 'ring-2 ring-indigo-500 ring-offset-1 border-indigo-500' : 'border-gray-300'
                    }`}
                    style={{
                      backgroundColor: preset.value,
                      backgroundImage:
                        preset.value === 'transparent'
                          ? 'conic-gradient(#ccc 25%, #fff 25%, #fff 50%, #ccc 50%, #ccc 75%, #fff 75%, #fff)'
                          : 'none',
                      backgroundSize: '8px 8px',
                    }}
                  />
                );
              })}
            </div>
          </div>

          <div>
            <label htmlFor={`${panelId}-hex`} className="block text-xs text-gray-500 mb-1">
              Hex 色碼{canBeTransparent ? '（或 transparent）' : ''}
            </label>
            <div className="flex items-center gap-1.5">
              <input
                id={`${panelId}-hex`}
                type="text"
                value={hexInput}
                onChange={(e) => handleHexChange(e.target.value)}
                onBlur={() => {
                  if (hexError) {
                    setHexInput(colorToHexInput(color));
                    setHexError(false);
                  }
                }}
                placeholder="#000000"
                aria-invalid={hexError}
                className={`flex-1 min-w-0 border rounded-lg px-2.5 py-1.5 text-sm font-mono focus:ring-2 outline-none ${
                  hexError
                    ? 'border-red-400 focus:ring-red-300'
                    : 'border-gray-300 focus:ring-indigo-500'
                }`}
              />
              {hasEyeDropper && (
                <button
                  type="button"
                  disabled={isPicking}
                  onClick={() => void handleEyeDropper()}
                  title="從畫面吸取顏色（滴管）"
                  aria-label="從畫面吸取顏色"
                  className={`h-[34px] w-[34px] shrink-0 rounded-lg border flex items-center justify-center transition-colors cursor-pointer ${
                    isPicking
                      ? 'border-indigo-400 bg-indigo-50 text-indigo-600'
                      : 'border-gray-300 bg-white text-slate-600 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-400'
                  }`}
                >
                  <Pipette size={15} />
                </button>
              )}
            </div>
            {hexError && <p className="text-[11px] text-red-500 mt-1">請輸入有效的色碼，例如 #1A2B3C</p>}
          </div>

          <div className="space-y-2.5 pt-1 border-t border-gray-100">
            <div>
              <div className="flex justify-between text-xs text-gray-600 mb-0.5">
                <label htmlFor={`${panelId}-h`}>色相 (H)</label>
                <span>{hsla.h}°</span>
              </div>
              <input
                id={`${panelId}-h`}
                type="range"
                min="0"
                max="360"
                value={hsla.h}
                onPointerDown={startScrub}
                onPointerUp={endScrub}
                onPointerCancel={endScrub}
                onBlur={endScrub}
                onChange={(e) => handleHslaChange('h', Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs text-gray-600 mb-0.5">
                <label htmlFor={`${panelId}-s`}>飽和度 (S)</label>
                <span>{hsla.s}%</span>
              </div>
              <input
                id={`${panelId}-s`}
                type="range"
                min="0"
                max="100"
                value={hsla.s}
                onPointerDown={startScrub}
                onPointerUp={endScrub}
                onPointerCancel={endScrub}
                onBlur={endScrub}
                onChange={(e) => handleHslaChange('s', Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs text-gray-600 mb-0.5">
                <label htmlFor={`${panelId}-l`}>亮度 (L)</label>
                <span>{hsla.l}%</span>
              </div>
              <input
                id={`${panelId}-l`}
                type="range"
                min="0"
                max="100"
                value={hsla.l}
                onPointerDown={startScrub}
                onPointerUp={endScrub}
                onPointerCancel={endScrub}
                onBlur={endScrub}
                onChange={(e) => handleHslaChange('l', Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>
            {!hideAlpha && (
              <div>
                <div className="flex justify-between text-xs text-gray-600 mb-0.5">
                  <label htmlFor={`${panelId}-a`}>不透明度 (A)</label>
                  <span>{Math.round(hsla.a * 100)}%</span>
                </div>
                <input
                  id={`${panelId}-a`}
                  type="range"
                  min={canBeTransparent ? '0' : '0.01'}
                  max="1"
                  step="0.01"
                  value={hsla.a}
                  onPointerDown={startScrub}
                  onPointerUp={endScrub}
                  onPointerCancel={endScrub}
                  onBlur={endScrub}
                  onChange={(e) => handleHslaChange('a', Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>
            )}
          </div>

          {!isPreset && (
            <div className="text-[11px] text-gray-400 text-right font-mono">{displayColorText}</div>
          )}
        </div>
      )}
    </div>
  );
}
