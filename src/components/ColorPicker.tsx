import React, { useState, useEffect, useRef, useLayoutEffect, useId } from 'react';
import {
  colorToHexInput,
  hexToOutputColor,
  hslaToHex,
  hslaToString,
  normalizeHex,
  parseColor,
  type HslaColor,
} from '../utils/badge.ts';

interface Props {
  color: string;
  onChange: (color: string) => void;
  allowTransparent?: boolean;
  label?: string;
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
  label = '顏色選擇器',
}: Props) {
  const [hsla, setHsla] = useState<HslaColor>(() => parseColor(color));
  const [hexInput, setHexInput] = useState(() => colorToHexInput(color));
  const [hexError, setHexError] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number }>({ top: 0, left: 0 });

  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const isInternalChange = useRef(false);
  const panelId = useId();

  const presetColors = React.useMemo(
    () =>
      allowTransparent
        ? [{ label: '透明', value: 'transparent' }, ...BASE_PRESET_COLORS]
        : BASE_PRESET_COLORS,
    [allowTransparent],
  );

  useEffect(() => {
    if (isInternalChange.current) {
      isInternalChange.current = false;
      return;
    }
    const parsed = parseColor(color);
    setHsla(parsed);
    setHexInput(colorToHexInput(color));
    setHexError(false);
  }, [color]);

  // 依觸發按鈕位置計算 fixed 座標，避免被側邊欄 overflow 裁切或超出視窗
  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current) return;
    const updatePosition = () => {
      if (!triggerRef.current) return;
      const rect = triggerRef.current.getBoundingClientRect();
      const panelHeight = panelRef.current?.offsetHeight ?? 320;

      let left = rect.left;
      if (left + PANEL_WIDTH > window.innerWidth - PANEL_MARGIN) {
        left = Math.max(PANEL_MARGIN, window.innerWidth - PANEL_WIDTH - PANEL_MARGIN);
      }

      let top = rect.bottom + 4;
      if (top + panelHeight > window.innerHeight - PANEL_MARGIN) {
        const above = rect.top - panelHeight - 4;
        top = above >= PANEL_MARGIN ? above : Math.max(PANEL_MARGIN, window.innerHeight - panelHeight - PANEL_MARGIN);
      }

      setPanelPos({ top, left });
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  const isPreset = presetColors.some((c) => c.value.toLowerCase() === color.toLowerCase());

  const handlePresetClick = (val: string) => {
    isInternalChange.current = true;
    const parsed = parseColor(val);
    setHsla(parsed);
    setHexInput(val === 'transparent' ? 'transparent' : val);
    setHexError(false);
    onChange(val);
  };

  const handleHslaChange = (key: keyof HslaColor, value: number) => {
    isInternalChange.current = true;
    const next = { ...hsla, [key]: value };
    setHsla(next);
    setHexInput(next.a <= 0 ? 'transparent' : hslaToHex(next.h, next.s, next.l));
    setHexError(false);
    onChange(hslaToString(next.h, next.s, next.l, next.a));
  };

  const handleHexChange = (raw: string) => {
    setHexInput(raw);
    const trimmed = raw.trim().toLowerCase();
    if (allowTransparent && trimmed === 'transparent') {
      isInternalChange.current = true;
      setHsla({ h: 0, s: 0, l: 0, a: 0 });
      setHexError(false);
      onChange('transparent');
      return;
    }
    const normalized = normalizeHex(raw);
    if (!normalized) {
      setHexError(true);
      return;
    }
    isInternalChange.current = true;
    const parsed = parseColor(normalized);
    setHsla(parsed);
    setHexError(false);
    // 直接輸出正規化 Hex，避免經整數 HSL 往返轉換造成色偏
    onChange(hexToOutputColor(normalized, allowTransparent));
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
          className="z-[10000] bg-white border border-gray-200 rounded-xl shadow-2xl p-4 space-y-3"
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
              Hex 色碼{allowTransparent ? '（或 transparent）' : ''}
            </label>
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
              className={`w-full border rounded-lg px-2.5 py-1.5 text-sm font-mono focus:ring-2 outline-none ${
                hexError
                  ? 'border-red-400 focus:ring-red-300'
                  : 'border-gray-300 focus:ring-indigo-500'
              }`}
            />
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
                onChange={(e) => handleHslaChange('l', Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>
            <div>
              <div className="flex justify-between text-xs text-gray-600 mb-0.5">
                <label htmlFor={`${panelId}-a`}>不透明度 (A)</label>
                <span>{Math.round(hsla.a * 100)}%</span>
              </div>
              <input
                id={`${panelId}-a`}
                type="range"
                min={allowTransparent ? '0' : '0.01'}
                max="1"
                step="0.01"
                value={hsla.a}
                onChange={(e) => handleHslaChange('a', Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>
          </div>

          {!isPreset && (
            <div className="text-[11px] text-gray-400 text-right font-mono">{displayColorText}</div>
          )}
        </div>
      )}
    </div>
  );
}
