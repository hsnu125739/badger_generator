import React, { useState, useEffect } from 'react';

interface NumberInputProps {
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max?: number;
  className?: string;
  step?: number;
  placeholder?: string;
}

export default function NumberInput({ 
  value, 
  onChange, 
  min = -Infinity, 
  max = Infinity, 
  className = '', 
  step = 1,
  placeholder = ''
}: NumberInputProps) {
  const [localValue, setLocalValue] = useState(value.toString());

  useEffect(() => {
    setLocalValue(value.toString());
  }, [value]);

  const handleBlur = () => {
    if (localValue === '' || localValue === '-') {
      setLocalValue(value.toString());
      return;
    }
    
    let parsed = parseFloat(localValue);
    if (isNaN(parsed)) {
      setLocalValue(value.toString());
      return;
    }
    
    if (parsed < min) parsed = min;
    if (parsed > max) parsed = max;
    
    setLocalValue(parsed.toString());
    if (parsed !== value) {
      onChange(parsed);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      handleBlur();
    }
  };

  return (
    <input
      type="number"
      value={localValue}
      onChange={(e) => setLocalValue(e.target.value)}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      min={min !== -Infinity ? min : undefined}
      max={max !== Infinity ? max : undefined}
      step={step}
      className={className}
      placeholder={placeholder}
    />
  );
}
