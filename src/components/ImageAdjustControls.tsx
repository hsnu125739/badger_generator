import React, { useState } from 'react';
import { RotateCcw } from 'lucide-react';
import type { ImageAdjust, ImageRecolorMode } from '../types.ts';
import ColorPicker from './ColorPicker.tsx';
import { hasImageAdjust, useImageHasTransparency } from '../utils/imageFilter.ts';

interface Props {
  idPrefix: string;
  imageUrl?: string;
  adjust?: ImageAdjust;
  onChange: (patch: Partial<ImageAdjust>, coalesceKey?: string) => void;
  onReset: () => void;
  onScrubStart?: (key: string) => void;
  onScrubEnd?: (key?: string) => void;
}

const DEFAULT_RECOLOR = '#4f46e5';

const SLIDERS: {
  key: 'brightness' | 'contrast' | 'saturation' | 'hue';
  label: string;
  min: number;
  max: number;
  unit: string;
}[] = [
  { key: 'brightness', label: '亮度', min: -100, max: 100, unit: '' },
  { key: 'contrast', label: '對比', min: -100, max: 100, unit: '' },
  { key: 'saturation', label: '飽和度', min: -100, max: 100, unit: '' },
  { key: 'hue', label: '色相', min: -180, max: 180, unit: '°' },
];

const RECOLOR_MODES: { value: ImageRecolorMode; label: string }[] = [
  { value: 'none', label: '無' },
  { value: 'solid', label: '單色覆蓋' },
  { value: 'tint', label: '色調染色' },
];

export default function ImageAdjustControls({
  idPrefix,
  imageUrl,
  adjust,
  onChange,
  onReset,
  onScrubStart,
  onScrubEnd,
}: Props) {
  const modified = hasImageAdjust(adjust);
  const [open, setOpen] = useState(modified);
  const recolorMode: ImageRecolorMode = adjust?.recolorMode ?? 'none';
  const recolorColor = adjust?.recolorColor ?? DEFAULT_RECOLOR;
  const hasTransparency = useImageHasTransparency(open ? imageUrl : undefined);
  const allowSolid = hasTransparency || recolorMode === 'solid';
  const recolorModes = allowSolid
    ? RECOLOR_MODES
    : RECOLOR_MODES.filter((m) => m.value !== 'solid');

  return (
    <details
      className="group/sec rounded-lg border border-slate-200 bg-slate-50/70"
      open={open}
      onToggle={(e) => setOpen(e.currentTarget.open)}
    >
      <summary className="px-3 py-2 text-xs font-semibold text-slate-700 cursor-pointer select-none flex items-center justify-between list-none [&::-webkit-details-marker]:hidden">
        <span className="inline-flex items-center gap-1.5">
          <span
            aria-hidden="true"
            className="text-[10px] leading-none text-slate-500 transition-transform group-open/sec:rotate-90"
          >
            ▶
          </span>
          <span>色彩調整</span>
        </span>
        {modified && (
          <span className="text-[10px] font-medium text-indigo-600">已調整</span>
        )}
      </summary>

      <div className="px-3 pb-3 pt-2 border-t border-slate-200/70 space-y-2.5">
        {SLIDERS.map(({ key, label, min, max, unit }) => {
          const val = adjust?.[key] ?? 0;
          const scrubKey = `${idPrefix}:${key}`;
          return (
            <div key={key} className="space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <label htmlFor={`${idPrefix}-${key}`} className="text-slate-600">
                  {label}
                </label>
                <span className="text-slate-600 font-semibold tabular-nums">
                  {val > 0 ? `+${val}` : val}
                  {unit}
                </span>
              </div>
              <input
                id={`${idPrefix}-${key}`}
                type="range"
                min={min}
                max={max}
                step={1}
                value={val}
                onPointerDown={() => onScrubStart?.(scrubKey)}
                onPointerUp={() => onScrubEnd?.(scrubKey)}
                onPointerCancel={() => onScrubEnd?.(scrubKey)}
                onBlur={() => onScrubEnd?.(scrubKey)}
                onChange={(e) => onChange({ [key]: parseInt(e.target.value, 10) }, scrubKey)}
                className="w-full accent-indigo-600"
              />
            </div>
          );
        })}

        {/* 重新著色 */}
        <div className="space-y-1.5 pt-1 border-t border-slate-200/60">
          <span className="block text-[11px] text-slate-600">重新著色</span>
          <div className={`grid gap-1 ${allowSolid ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {recolorModes.map((m) => {
              const active = recolorMode === m.value;
              return (
                <button
                  key={m.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    onScrubEnd?.();
                    if (m.value === 'none') {
                      onChange({ recolorMode: 'none', recolorColor: undefined });
                    } else {
                      onChange({ recolorMode: m.value, recolorColor });
                    }
                  }}
                  className={`py-1 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
                    active
                      ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                      : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                  }`}
                >
                  {m.label}
                </button>
              );
            })}
          </div>
          {recolorMode !== 'none' && (
            <ColorPicker
              color={recolorColor}
              hideAlpha
              label="重新著色顏色"
              onScrubStart={() => onScrubStart?.(`${idPrefix}:recolorColor`)}
              onScrubEnd={() => onScrubEnd?.(`${idPrefix}:recolorColor`)}
              onChange={(color) =>
                onChange({ recolorMode, recolorColor: color }, `${idPrefix}:recolorColor`)
              }
            />
          )}
        </div>

        {/* 顏色反相 + 重設 */}
        <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60">
          <button
            type="button"
            aria-pressed={Boolean(adjust?.invert)}
            onClick={() => {
              onScrubEnd?.();
              onChange({ invert: !adjust?.invert });
            }}
            className={`flex-1 py-1 px-2 rounded-md border text-[11px] font-medium cursor-pointer transition-colors ${
              adjust?.invert
                ? 'border-indigo-400 bg-indigo-50 text-indigo-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            顏色反相
          </button>
          <button
            type="button"
            disabled={!modified}
            onClick={() => {
              onScrubEnd?.();
              onReset();
            }}
            className="inline-flex items-center gap-1 py-1 px-2 rounded-md border border-slate-200 bg-white hover:bg-slate-50 text-[11px] text-slate-600 disabled:opacity-40 cursor-pointer disabled:cursor-default transition-colors"
          >
            <RotateCcw size={11} />
            <span>重設</span>
          </button>
        </div>
      </div>
    </details>
  );
}
