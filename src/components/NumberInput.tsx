import React, { useState, useEffect, useRef } from 'react';

interface NumberInputProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  className?: string;
  step?: number;
  decimals?: number;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  title?: string;
  'aria-label'?: string;
}

function roundToDecimals(val: number, decimals: number): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(val * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export default function NumberInput({
  value,
  onChange,
  min = -Infinity,
  max = Infinity,
  className = '',
  step = 1,
  decimals = 1,
  placeholder = '',
  id,
  disabled = false,
  title,
  'aria-label': ariaLabel,
}: NumberInputProps) {
  const [localValue, setLocalValue] = useState(String(value));
  const dirtyRef = useRef(false);
  const localValueRef = useRef(localValue);
  localValueRef.current = localValue;
  const latestRef = useRef({ value, min, max, decimals, onChange });
  latestRef.current = { value, min, max, decimals, onChange };

  useEffect(() => {
    dirtyRef.current = false;
    setLocalValue((prev) => {
      const prevParsed = parseFloat(prev);
      if (Number.isFinite(prevParsed) && prevParsed === value) return prev;
      return String(value);
    });
  }, [value]);

  const commitRaw = (raw: string, syncInput: boolean) => {
    const {
      value: curVal,
      min: curMin,
      max: curMax,
      decimals: curDec,
      onChange: curOnChange,
    } = latestRef.current;
    dirtyRef.current = false;
    const trimmed = raw.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.') {
      if (syncInput) setLocalValue(String(curVal));
      return;
    }

    let parsed = parseFloat(trimmed);
    if (!Number.isFinite(parsed)) {
      if (syncInput) setLocalValue(String(curVal));
      return;
    }

    if (parsed < curMin) parsed = curMin;
    if (parsed > curMax) parsed = curMax;
    parsed = roundToDecimals(parsed, curDec);

    if (syncInput) setLocalValue(String(parsed));
    if (parsed !== curVal) {
      curOnChange(parsed);
    }
  };

  // 編輯中點空白處或切換元件導致卸載時，將未提交修改送回原元件的 onChange
  useEffect(
    () => () => {
      if (dirtyRef.current) {
        commitRaw(localValueRef.current, false);
      }
    },
    [],
  );

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    localValueRef.current = raw;
    setLocalValue(raw);

    const trimmed = raw.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed.endsWith('.')) {
      dirtyRef.current = true;
      return;
    }

    const parsed = parseFloat(trimmed);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
      dirtyRef.current = true;
      return;
    }

    const rounded = roundToDecimals(parsed, decimals);
    dirtyRef.current = false;
    if (rounded !== value) {
      onChange(rounded);
    }
  };

  const commit = (e: React.FocusEvent<HTMLInputElement>) => {
    if (!dirtyRef.current) {
      setLocalValue(String(value));
      return;
    }
    commitRaw(e.currentTarget.value, true);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const parsed = parseFloat(localValue);
      const base = Number.isFinite(parsed) ? parsed : value;
      const delta = e.key === 'ArrowUp' ? step : -step;
      const next = roundToDecimals(Math.min(max, Math.max(min, base + delta)), decimals);
      dirtyRef.current = false;
      setLocalValue(String(next));
      if (next !== value) {
        onChange(next);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      dirtyRef.current = false;
      setLocalValue(String(value));
      e.currentTarget.blur();
    }
  };

  // ponytail: 對齊原生 min 與小數餘數，讓微調箭頭保留小數且 ±step 與鍵盤一致；邊界仍由 JS 夾限
  const parsedLocal = parseFloat(localValue);
  const curNum = Number.isFinite(parsedLocal) ? parsedLocal : value;
  const frac =
    Number.isFinite(min) && step > 0 && decimals > 0
      ? (((curNum - min) % step) + step) % step
      : 0;
  const isAligned = frac < 1e-9 || Math.abs(frac - step) < 1e-9;
  const spinnerMin = !Number.isFinite(min)
    ? undefined
    : isAligned
      ? min
      : roundToDecimals(min - (step - frac), decimals + 2);

  return (
    <input
      id={id}
      type="number"
      value={localValue}
      onChange={handleChange}
      onBlur={commit}
      onKeyDown={handleKeyDown}
      min={spinnerMin}
      max={Number.isFinite(max) ? max : undefined}
      step={step}
      disabled={disabled}
      title={title}
      className={className}
      placeholder={placeholder}
      aria-label={ariaLabel}
      aria-valuemin={Number.isFinite(min) ? min : undefined}
    />
  );
}
