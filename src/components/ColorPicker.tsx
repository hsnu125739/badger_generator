import React, { useState, useEffect, useRef } from 'react';

interface Props {
  color: string;
  onChange: (color: string) => void;
  allowTransparent?: boolean;
}

function parseColor(color: string) {
  if (!color || color.toLowerCase() === 'transparent') {
    return { h: 0, s: 0, l: 0, a: 0 };
  }
  if (color.startsWith('#')) {
    let hex = color.slice(1);
    if (hex.length === 3 || hex.length === 4) {
      hex = hex.split('').map(c => c + c).join('');
    }
    const r = parseInt(hex.substring(0, 2), 16) / 255 || 0;
    const g = parseInt(hex.substring(2, 4), 16) / 255 || 0;
    const b = parseInt(hex.substring(4, 6), 16) / 255 || 0;
    const a = hex.length === 8 ? parseInt(hex.substring(6, 8), 16) / 255 : 1;
    return rgbToHsla(r, g, b, a);
  }
  if (color.startsWith('rgb')) {
    const match = color.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
    if (match) {
      const r = parseInt(match[1]) / 255;
      const g = parseInt(match[2]) / 255;
      const b = parseInt(match[3]) / 255;
      const a = match[4] !== undefined ? parseFloat(match[4]) : 1;
      return rgbToHsla(r, g, b, a);
    }
  }
  if (color.startsWith('hsl')) {
    const match = color.match(/hsla?\((\d+),\s*([\d.]+)%,\s*([\d.]+)%(?:,\s*([\d.]+))?\)/);
    if (match) {
      return {
        h: parseInt(match[1]),
        s: parseFloat(match[2]),
        l: parseFloat(match[3]),
        a: match[4] !== undefined ? parseFloat(match[4]) : 1
      };
    }
  }
  return { h: 0, s: 0, l: 0, a: 1 };
}

function rgbToHsla(r: number, g: number, b: number, a: number) {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  let h = 0, s = 0, l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: h = (g - b) / d + (g < b ? 6 : 0); break;
      case g: h = (b - r) / d + 2; break;
      case b: h = (r - g) / d + 4; break;
    }
  }
  return { h: Math.round(h * 60), s: Math.round(s * 100), l: Math.round(l * 100), a };
}

function hslaToString(h: number, s: number, l: number, a: number) {
  if (a === 0) return 'transparent';
  if (a === 1) {
    const f = (n: number) => {
      const k = (n + h / 30) % 12;
      const color = l/100 - (s/100 * Math.min(l/100, 1 - l/100)) * Math.max(Math.min(k - 3, 9 - k, 1), -1);
      return Math.round(255 * color).toString(16).padStart(2, '0');
    };
    return `#${f(0)}${f(8)}${f(4)}`;
  }
  return `rgba(${hslToRgb(h, s, l).join(', ')}, ${a.toFixed(2)})`;
}

function hslToRgb(h: number, s: number, l: number) {
  s /= 100;
  l /= 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) =>
    l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [Math.round(255 * f(0)), Math.round(255 * f(8)), Math.round(255 * f(4))];
}

const BASE_PRESET_COLORS = [
  { label: '黑色', value: '#000000' },
  { label: '白色', value: '#ffffff' },
  { label: '紅色', value: '#ff0000' },
  { label: '藍色', value: '#0000ff' },
  { label: '綠色', value: '#008000' },
  { label: '黃色', value: '#ffff00' },
];

export default function ColorPicker({ color, onChange, allowTransparent = false }: Props) {
  const [mode, setMode] = useState<'preset' | 'custom'>('preset');
  const [hsla, setHsla] = useState({ h: 0, s: 100, l: 100, a: 1 });
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const isInternalChange = useRef(false);

  const presetColors = React.useMemo(() => allowTransparent 
    ? [{ label: '透明', value: 'transparent' }, ...BASE_PRESET_COLORS]
    : BASE_PRESET_COLORS, [allowTransparent]);

  useEffect(() => {
    if (isInternalChange.current) {
      isInternalChange.current = false;
    } else {
      const isPreset = presetColors.some(c => c.value.toLowerCase() === color?.toLowerCase());
      if (isPreset) {
        setMode('preset');
      } else {
        setMode('custom');
      }
      setHsla(parseColor(color));
    }
  }, [color, presetColors]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleModeChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const val = e.target.value;
    if (val === 'custom') {
      setMode('custom');
      setHsla(parseColor(color));
    } else {
      isInternalChange.current = true;
      setMode('preset');
      setHsla(parseColor(val));
      onChange(val);
    }
  };

  const handleHslaChange = (key: keyof typeof hsla, value: number) => {
    isInternalChange.current = true;
    const newHsla = { ...hsla, [key]: value };
    setHsla(newHsla);
    onChange(hslaToString(newHsla.h, newHsla.s, newHsla.l, newHsla.a));
  };

  const displayColorText = color?.toLowerCase() === 'transparent' ? '透明' : color;

  return (
    <div className="relative" ref={containerRef}>
      <div 
        className="w-full h-9 border rounded-lg cursor-pointer flex items-center px-2 justify-between bg-white"
        onClick={() => setIsOpen(!isOpen)}
      >
        <div className="flex items-center gap-2 overflow-hidden">
          <div 
            className="w-5 h-5 rounded border shadow-sm shrink-0" 
            style={{ 
              backgroundColor: color,
              backgroundImage: color?.toLowerCase() === 'transparent' 
                ? 'conic-gradient(#ccc 25%, white 25%, white 50%, #ccc 50%, #ccc 75%, white 75%, white)' 
                : 'none',
              backgroundSize: '8px 8px'
            }}
          />
          <span className="text-sm text-gray-700 truncate uppercase">{displayColorText}</span>
        </div>
      </div>

      {isOpen && (
        <div className="absolute z-50 top-full left-0 mt-1 w-64 bg-white border rounded-lg shadow-xl p-4">
          <div className="mb-4">
            <label className="block text-xs text-gray-500 mb-1">顏色模式</label>
            <select
              value={mode === 'preset' ? color?.toLowerCase() : 'custom'}
              onChange={handleModeChange}
              className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
            >
              <optgroup label="預設顏色">
                {presetColors.map(c => (
                  <option key={c.value} value={c.value}>{c.label}</option>
                ))}
              </optgroup>
              <option value="custom">自訂</option>
            </select>
          </div>

          {mode === 'custom' && (
            <div className="space-y-4">
              <div>
                <div className="flex justify-between text-xs text-gray-600 mb-1">
                  <span>色相 (Hue)</span>
                  <span>{hsla.h}°</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="360"
                  value={hsla.h}
                  onChange={(e) => handleHslaChange('h', Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-gray-600 mb-1">
                  <span>飽和度 (Saturation)</span>
                  <span>{hsla.s}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={hsla.s}
                  onChange={(e) => handleHslaChange('s', Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-gray-600 mb-1">
                  <span>亮度 (Lightness)</span>
                  <span>{hsla.l}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="100"
                  value={hsla.l}
                  onChange={(e) => handleHslaChange('l', Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs text-gray-600 mb-1">
                  <span>透明度 (Opacity)</span>
                  <span>{Math.round(hsla.a * 100)}%</span>
                </div>
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.01"
                  value={hsla.a}
                  onChange={(e) => handleHslaChange('a', Number(e.target.value))}
                  className="w-full accent-indigo-600"
                />
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
