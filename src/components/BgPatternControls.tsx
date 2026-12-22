import React from 'react';
import type { BgPatternConfig, CornerPos, GlowPos, GradientDir } from '../types.ts';
import ColorPicker from './ColorPicker.tsx';
import { BG_PATTERN_LIMITS, defaultLowPolyContrast } from '../utils/bgPatterns.ts';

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

function PatternSlider({
  id,
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange,
  onScrubStart,
  onScrubEnd,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  onChange: (val: number) => void;
  onScrubStart?: () => void;
  onScrubEnd?: () => void;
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
        onPointerDown={onScrubStart}
        onPointerUp={onScrubEnd}
        onPointerCancel={onScrubEnd}
        onBlur={onScrubEnd}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-indigo-600"
      />
    </div>
  );
}

interface Props {
  pattern: BgPatternConfig;
  onChange: (patch: Partial<BgPatternConfig>, coalesceKey?: string) => void;
  onScrubStart?: (key: string) => void;
  onScrubEnd?: (key: string) => void;
}

/** 內建背景樣式的專屬參數控制面板（依 pattern.id 呈現對應選項） */
export default function BgPatternControls({
  pattern: pat,
  onChange,
  onScrubStart,
  onScrubEnd,
}: Props) {
  const scrub = (key: string) => ({
    onScrubStart: () => onScrubStart?.(key),
    onScrubEnd: () => onScrubEnd?.(key),
  });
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
                  onClick={() => onChange({ gradientDir: opt.value })}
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
                onChange={(c) => onChange({ color1: c }, 'color1')}
                {...scrub('color1')}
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
                onChange={(c) => onChange({ color2: c }, 'color2')}
                {...scrub('color2')}
              />
            </div>
          </div>
          <PatternSlider
            id="pat-grad-mid"
            label="比例"
            value={pat.gradientMid ?? 50}
            min={BG_PATTERN_LIMITS.gradientMid[0]}
            max={BG_PATTERN_LIMITS.gradientMid[1]}
            unit="%"
            onChange={(v) => onChange({ gradientMid: v }, 'gradientMid')}
            {...scrub('gradientMid')}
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
                  onClick={() => onChange({ glowPos: opt.value })}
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
                onChange={(c) => onChange({ color1: c }, 'color1')}
                {...scrub('color1')}
              />
            </div>
            <div>
              <span className="block text-xs text-gray-500 mb-1">柔光色 2</span>
              <ColorPicker
                label="柔光色 2"
                color={pat.color2 ?? 'transparent'}
                allowTransparent
                onChange={(c) => onChange({ color2: c }, 'color2')}
                {...scrub('color2')}
              />
            </div>
          </div>
          <PatternSlider
            id="pat-glow-size"
            label="柔光大小"
            value={pat.glowSize ?? 65}
            min={BG_PATTERN_LIMITS.glowSize[0]}
            max={BG_PATTERN_LIMITS.glowSize[1]}
            unit="%"
            onChange={(v) => onChange({ glowSize: v }, 'glowSize')}
            {...scrub('glowSize')}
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
              hideAlpha
              onChange={(c) => onChange({ color1: c }, 'color1')}
              {...scrub('color1')}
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
                  onClick={() => onChange({ corner: opt.value })}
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
            min={BG_PATTERN_LIMITS.widthPct[0]}
            max={BG_PATTERN_LIMITS.widthPct[1]}
            unit="%"
            onChange={(v) => onChange({ widthPct: v }, 'widthPct')}
            {...scrub('widthPct')}
          />
          <PatternSlider
            id="pat-curve-h"
            label="高度限制"
            value={pat.heightPct ?? 100}
            min={BG_PATTERN_LIMITS.heightPct[0]}
            max={BG_PATTERN_LIMITS.heightPct[1]}
            unit="%"
            onChange={(v) => onChange({ heightPct: v }, 'heightPct')}
            {...scrub('heightPct')}
          />
          <PatternSlider
            id="pat-curve-wash"
            label="底色暈染"
            value={pat.washOpacity ?? 100}
            min={BG_PATTERN_LIMITS.washOpacity[0]}
            max={BG_PATTERN_LIMITS.washOpacity[1]}
            unit="%"
            onChange={(v) => onChange({ washOpacity: v }, 'washOpacity')}
            {...scrub('washOpacity')}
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
                hideAlpha
                onChange={(c) => onChange({ color1: c }, 'color1')}
                {...scrub('color1')}
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <span className="text-xs text-gray-500">右側對比色</span>
                <button
                  type="button"
                  onClick={() => onChange({ color2: defaultLowPolyContrast(pat.color1) })}
                  className="text-[10px] text-indigo-600 hover:text-indigo-800 cursor-pointer"
                >
                  自動
                </button>
              </div>
              <ColorPicker
                label="右側對比色"
                color={pat.color2 ?? defaultLowPolyContrast(pat.color1)}
                hideAlpha
                onChange={(c) => onChange({ color2: c }, 'color2')}
                {...scrub('color2')}
              />
            </div>
          </div>
          <PatternSlider
            id="pat-poly-horiz"
            label="橫線密度"
            value={pat.polyHoriz ?? 12}
            min={BG_PATTERN_LIMITS.polyHoriz[0]}
            max={BG_PATTERN_LIMITS.polyHoriz[1]}
            unit=" 排"
            onChange={(v) =>
              onChange(
                {
                  polyHoriz: v,
                  polySeed: ((pat.polySeed ?? 0) + 1 + Math.floor(Math.random() * 999999)) % 1000000,
                },
                'polyHoriz',
              )
            }
            {...scrub('polyHoriz')}
          />
          <PatternSlider
            id="pat-poly-diag"
            label="斜線密度"
            value={pat.polyDiag ?? 12}
            min={BG_PATTERN_LIMITS.polyDiag[0]}
            max={BG_PATTERN_LIMITS.polyDiag[1]}
            unit=" 欄"
            onChange={(v) =>
              onChange(
                {
                  polyDiag: v,
                  polySeed: ((pat.polySeed ?? 0) + 1 + Math.floor(Math.random() * 999999)) % 1000000,
                },
                'polyDiag',
              )
            }
            {...scrub('polyDiag')}
          />
          <PatternSlider
            id="pat-poly-offset"
            label="橫線偏移"
            value={pat.polyHorizOffset ?? 0}
            min={BG_PATTERN_LIMITS.polyHorizOffset[0]}
            max={BG_PATTERN_LIMITS.polyHorizOffset[1]}
            unit="%"
            onChange={(v) => onChange({ polyHorizOffset: v }, 'polyHorizOffset')}
            {...scrub('polyHorizOffset')}
          />
          <PatternSlider
            id="pat-poly-rand"
            label="隨機度"
            value={pat.polyRandom ?? 50}
            min={BG_PATTERN_LIMITS.polyRandom[0]}
            max={BG_PATTERN_LIMITS.polyRandom[1]}
            unit="%"
            onChange={(v) => onChange({ polyRandom: v }, 'polyRandom')}
            {...scrub('polyRandom')}
          />
          <PatternSlider
            id="pat-poly-veil"
            label="中央柔白"
            value={pat.centerVeil ?? 50}
            min={BG_PATTERN_LIMITS.centerVeil[0]}
            max={BG_PATTERN_LIMITS.centerVeil[1]}
            unit="%"
            onChange={(v) => onChange({ centerVeil: v }, 'centerVeil')}
            {...scrub('centerVeil')}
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
                {pat.id === 'dots' ? '點色' : pat.id === 'stripes' ? '條紋色' : '線條色'}
              </span>
              <ColorPicker
                label={pat.id === 'dots' ? '點色' : pat.id === 'stripes' ? '條紋色' : '線條色'}
                color={pat.color1}
                allowTransparent
                onChange={(c) => onChange({ color1: c }, 'color1')}
                {...scrub('color1')}
              />
            </div>
            <div>
              <span className="block text-xs text-gray-500 mb-1">底色</span>
              <ColorPicker
                label="底色"
                color={pat.color2 ?? '#ffffff'}
                allowTransparent
                onChange={(c) => onChange({ color2: c }, 'color2')}
                {...scrub('color2')}
              />
            </div>
          </div>
          {(pat.id === 'stripes' || pat.id === 'diamond') && (
            <PatternSlider
              id="pat-angle"
              label="角度"
              value={pat.angle ?? (pat.id === 'stripes' ? 45 : 0)}
              min={BG_PATTERN_LIMITS.angle[0]}
              max={BG_PATTERN_LIMITS.angle[1]}
              unit="°"
              onChange={(v) => onChange({ angle: v }, 'angle')}
              {...scrub('angle')}
            />
          )}
          <PatternSlider
            id="pat-size"
            label={pat.id === 'dots' ? '點大小' : pat.id === 'stripes' ? '條紋粗細' : '線寬'}
            value={
              pat.size ??
              (pat.id === 'dots' ? 1.4 : pat.id === 'stripes' ? 4 : pat.id === 'grid' ? 1 : 1.2)
            }
            min={pat.id === 'dots' ? 0.6 : pat.id === 'stripes' ? 1 : 0.5}
            max={pat.id === 'dots' ? 3.5 : pat.id === 'stripes' ? 20 : 4}
            step={pat.id === 'stripes' ? 0.5 : 0.1}
            unit="px"
            onChange={(v) => onChange({ size: v }, 'size')}
            {...scrub('size')}
          />
          <PatternSlider
            id="pat-spacing"
            label="間距"
            value={
              pat.spacing ??
              (pat.id === 'dots' ? 24 : pat.id === 'stripes' ? 16 : pat.id === 'grid' ? 32 : 40)
            }
            min={pat.id === 'dots' ? 10 : pat.id === 'stripes' ? 8 : pat.id === 'grid' ? 12 : 16}
            max={pat.id === 'dots' ? 64 : pat.id === 'diamond' ? 100 : 80}
            unit="px"
            onChange={(v) => onChange({ spacing: v }, 'spacing')}
            {...scrub('spacing')}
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
              onChange={(c) => onChange({ color1: c }, 'color1')}
              {...scrub('color1')}
            />
          </div>
          <div>
            <span className="block text-xs text-gray-500 mb-1">疊色</span>
            <ColorPicker
              label="疊色"
              color={pat.color2 ?? 'transparent'}
              allowTransparent
              onChange={(c) => onChange({ color2: c }, 'color2')}
              {...scrub('color2')}
            />
          </div>
        </div>
      )}
    </div>
  );
}
