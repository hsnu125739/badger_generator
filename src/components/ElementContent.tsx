import { useRef, useLayoutEffect, useState } from 'react';
import type { BadgeElement, StrokeStyle } from '../types.ts';
import { buildWavePath } from '../utils/badge.ts';

interface Props {
  element: BadgeElement;
  displayText: string;
}

function getDashArray(style: StrokeStyle | undefined, strokeWidth: number): string | undefined {
  const sw = Math.max(1, strokeWidth);
  if (style === 'dashed') return `${sw * 3} ${sw * 2}`;
  if (style === 'dotted') return `${sw} ${sw * 1.6}`;
  return undefined;
}

function ShapeSvg({ element }: { element: BadgeElement }) {
  const kind = element.shapeKind ?? 'rect';
  const w = Math.max(4, element.width);
  const h = Math.max(4, element.height);
  const fill = element.fillColor ?? '#4f46e5';
  const stroke = element.strokeColor ?? 'transparent';
  const strokeWidth = Math.max(0, element.strokeWidth ?? (kind === 'line' || kind === 'wave' ? 3 : 0));
  const dashArray = getDashArray(element.strokeStyle, strokeWidth);

  if (kind === 'line') {
    const cy = h / 2;
    const lineStroke = stroke !== 'transparent' ? stroke : fill;
    const lineSw = Math.max(1, strokeWidth);
    return (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${w} ${h}`}
        style={{ display: 'block', overflow: 'visible', pointerEvents: 'none' }}
      >
        <line
          x1={0}
          y1={cy}
          x2={w}
          y2={cy}
          stroke={lineStroke}
          strokeWidth={lineSw}
          strokeDasharray={dashArray}
          strokeLinecap={element.strokeStyle === 'dotted' ? 'round' : 'butt'}
        />
      </svg>
    );
  }

  if (kind === 'rect') {
    const half = strokeWidth / 2;
    const rx = Math.max(0, Math.min(element.borderRadius ?? 0, Math.min(w, h) / 2));
    return (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${w} ${h}`}
        style={{ display: 'block', overflow: 'visible', pointerEvents: 'none' }}
      >
        <rect
          x={half}
          y={half}
          width={Math.max(0, w - strokeWidth)}
          height={Math.max(0, h - strokeWidth)}
          rx={rx}
          ry={rx}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={dashArray}
        />
      </svg>
    );
  }

  if (kind === 'ellipse') {
    const half = strokeWidth / 2;
    return (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${w} ${h}`}
        style={{ display: 'block', overflow: 'visible', pointerEvents: 'none' }}
      >
        <ellipse
          cx={w / 2}
          cy={h / 2}
          rx={Math.max(0, w / 2 - half)}
          ry={Math.max(0, h / 2 - half)}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeDasharray={dashArray}
        />
      </svg>
    );
  }

  if (kind === 'triangle') {
    const half = strokeWidth / 2;
    const apexPct = Math.max(0, Math.min(100, element.triangleApex ?? 50));
    const apexX = half + (Math.max(0, w - strokeWidth) * apexPct) / 100;
    const pts = `${apexX},${half} ${w - half},${h - half} ${half},${h - half}`;
    return (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${w} ${h}`}
        style={{ display: 'block', overflow: 'visible', pointerEvents: 'none' }}
      >
        <polygon
          points={pts}
          fill={fill}
          stroke={stroke}
          strokeWidth={strokeWidth}
          strokeLinejoin="round"
          strokeDasharray={dashArray}
        />
      </svg>
    );
  }

  // wave
  const isFill = element.waveFill ?? true;
  const waveCount = element.waveCount ?? 2;
  const d = buildWavePath(w, h, waveCount, strokeWidth, isFill);
  const lineStroke = stroke !== 'transparent' ? stroke : fill;
  return (
    <svg
      width="100%"
      height="100%"
      viewBox={`0 0 ${w} ${h}`}
      style={{ display: 'block', overflow: 'visible', pointerEvents: 'none' }}
    >
      <path
        d={d}
        fill={isFill ? fill : 'none'}
        stroke={isFill ? stroke : lineStroke}
        strokeWidth={isFill ? strokeWidth : Math.max(1, strokeWidth)}
        strokeDasharray={dashArray}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default function ElementContent({ element, displayText }: Props) {
  const textRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const node = textRef.current;
    if ((element.type === 'text' || element.type === 'data') && element.overflow === 'shrink' && node) {
      // 暫時清除 transform 與 width 測量自然寬度，測量完畢務必完整還原
      const prevTransform = node.style.transform;
      const prevWidth = node.style.width;
      const prevWhiteSpace = node.style.whiteSpace;

      node.style.transform = 'none';
      node.style.width = 'max-content';
      node.style.whiteSpace = 'nowrap';

      const textWidth = node.offsetWidth;
      node.style.transform = prevTransform;
      node.style.width = prevWidth;
      node.style.whiteSpace = prevWhiteSpace;

      if (textWidth > element.width && textWidth > 0) {
        setScale(element.width / textWidth);
      } else {
        setScale(1);
      }
    } else {
      setScale(1);
    }
  }, [
    displayText,
    element.width,
    element.fontSize,
    element.fontFamily,
    element.fontWeight,
    element.letterSpacing,
    element.lineHeight,
    element.overflow,
    element.type,
    element.textAlign,
  ]);

  if (element.type === 'shape') {
    return (
      <div style={{ width: '100%', height: '100%', overflow: 'visible' }}>
        <ShapeSvg element={element} />
      </div>
    );
  }

  if (element.type === 'image') {
    return (
      <div
        style={{
          width: '100%',
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
        }}
      >
        {element.imageUrl ? (
          <img
            src={element.imageUrl}
            alt={element.content || '圖片物件'}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              opacity: Math.max(0, Math.min(100, element.opacity ?? 100)) / 100,
              pointerEvents: 'none',
            }}
          />
        ) : (
          <div
            style={{
              width: '100%',
              height: '100%',
              backgroundColor: '#e5e7eb',
              color: '#9ca3af',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: '12px',
            }}
          >
            無圖片
          </div>
        )}
      </div>
    );
  }

  const isWrap = element.overflow === 'wrap';
  const isClip = element.overflow === 'hidden';
  const isJustify = element.textAlign === 'justify';
  const chars = Array.from(displayText);
  // 單行分散對齊改用 flex space-between，確保預覽、html2canvas 與列印結果一致
  const useFlexJustify = isJustify && !isWrap && chars.length >= 2;
  const glowColor = element.textGlowColor;
  const textShadow =
    glowColor && glowColor.toLowerCase() !== 'transparent'
      ? `0 0 4px ${glowColor}, 0 0 8px ${glowColor}, 0 0 14px ${glowColor}`
      : undefined;

  let alignItems = 'center';
  let transformOrigin = 'center center';
  if (element.textAlign === 'left') {
    alignItems = 'flex-start';
    transformOrigin = 'left center';
  } else if (element.textAlign === 'right') {
    alignItems = 'flex-end';
    transformOrigin = 'right center';
  } else if (isJustify) {
    alignItems = 'stretch';
    transformOrigin = 'left center';
  }

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems,
        overflow: isClip || isWrap ? 'hidden' : 'visible',
        backgroundColor: element.backgroundColor || 'transparent',
      }}
    >
      <div
        ref={textRef}
        style={{
          fontSize: `${element.fontSize}px`,
          fontFamily: element.fontFamily,
          fontWeight: element.fontWeight,
          color: element.color,
          textShadow,
          letterSpacing:
            !isJustify && element.letterSpacing ? `${element.letterSpacing}px` : undefined,
          lineHeight: element.lineHeight ?? (isWrap ? 1.3 : 1.2),
          whiteSpace: isWrap ? 'pre-wrap' : 'nowrap',
          wordBreak: isWrap ? 'break-word' : 'normal',
          transformOrigin,
          transform: !isWrap && scale < 1 ? `scale(${scale})` : 'none',
          flexShrink: 0,
          width: isWrap || isJustify ? '100%' : 'max-content',
          textAlign: isJustify ? (useFlexJustify ? 'center' : 'justify') : element.textAlign,
          ...(useFlexJustify
            ? {
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }
            : {}),
        }}
      >
        {useFlexJustify
          ? chars.map((ch, idx) => <span key={idx}>{ch === ' ' ? '\u00A0' : ch}</span>)
          : displayText}
      </div>
    </div>
  );
}
