import React, { useState, useEffect } from 'react';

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

  useEffect(() => {
    setLocalValue((prev) => {
      const prevParsed = parseFloat(prev);
      if (Number.isFinite(prevParsed) && prevParsed === value) return prev;
      return String(value);
    });
  }, [value]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setLocalValue(raw);

    const trimmed = raw.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed.endsWith('.')) {
      return;
    }

    const parsed = parseFloat(trimmed);
    if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
      return;
    }

    const rounded = roundToDecimals(parsed, decimals);
    if (rounded !== value) {
      onChange(rounded);
    }
  };

  const commit = (e: React.FocusEvent<HTMLInputElement>) => {
    const trimmed = e.currentTarget.value.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.') {
      setLocalValue(String(value));
      return;
    }

    let parsed = parseFloat(trimmed);
    if (!Number.isFinite(parsed)) {
      setLocalValue(String(value));
      return;
    }

    if (parsed < min) parsed = min;
    if (parsed > max) parsed = max;
    parsed = roundToDecimals(parsed, decimals);

    setLocalValue(String(parsed));
    if (parsed !== value) {
      onChange(parsed);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const parsed = parseFloat(localValue);
      const base = Number.isFinite(parsed) ? parsed : value;
      const delta = e.key === 'ArrowUp' ? step : -step;
      const next = roundToDecimals(Math.min(max, Math.max(min, base + delta)), decimals);
      setLocalValue(String(next));
      if (next !== value) {
        onChange(next);
      }
      return;
    }
    if (e.key === 'Enter') {
      e.currentTarget.blur();
    } else if (e.key === 'Escape') {
      setLocalValue(String(value));
      e.currentTarget.blur();
    }
  };

  return (
    <input
      id={id}
      type="number"
      value={localValue}
      onChange={handleChange}
      onBlur={commit}
      onKeyDown={handleKeyDown}
      min={Number.isFinite(min) ? min : undefined}
      max={Number.isFinite(max) ? max : undefined}
      step={step}
      disabled={disabled}
      title={title}
      className={className}
      placeholder={placeholder}
      aria-label={ariaLabel}
    />
  );
}
