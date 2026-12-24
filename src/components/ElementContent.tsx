import { useRef, useLayoutEffect, useState } from 'react';
import type { BadgeElement, StrokeStyle } from '../types.ts';
import { buildWavePath } from '../utils/badge.ts';
import { useFilteredImageUrl } from '../utils/imageFilter.ts';

interface Props {
  element: BadgeElement;
  displayText: string;
}

const graphemeSegmenter =
  typeof Intl !== 'undefined' && typeof Intl.Segmenter === 'function'
    ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
    : null;

function splitGraphemes(text: string): string[] {
  return graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(text), (s) => s.segment)
    : Array.from(text);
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
  const hasStroke = stroke !== 'transparent' && strokeWidth > 0;
  // 夾限封閉形狀有效描邊寬度，避免 strokeWidth >= min(w, h) 時矩形/橢圓消失或三角形翻轉
  const maxClosedSw = Math.max(0, Math.min(w, h) - 1);
  const closedSw = hasStroke ? Math.min(strokeWidth, maxClosedSw) : 0;
  const dashArray = getDashArray(element.strokeStyle, strokeWidth);
  const closedDashArray = closedSw > 0 ? getDashArray(element.strokeStyle, closedSw) : undefined;

  if (kind === 'line') {
    const cy = h / 2;
    const lineStroke = stroke !== 'transparent' ? stroke : fill;
    const lineSw = Math.max(1, strokeWidth);
    const padY = Math.max(0, Math.ceil((lineSw - h) / 2));
    const viewH = h + padY * 2;
    return (
      <svg
        width="100%"
        height={padY > 0 ? `${viewH}px` : '100%'}
        viewBox={`0 ${-padY} ${w} ${viewH}`}
        style={{
          position: padY > 0 ? 'absolute' : 'static',
          top: padY > 0 ? `${-padY}px` : undefined,
          left: 0,
          display: 'block',
          overflow: 'visible',
          pointerEvents: 'none',
        }}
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
    const rw = Math.max(1, w - closedSw);
    const rh = Math.max(1, h - closedSw);
    const rx0 = (w - rw) / 2;
    const ry0 = (h - rh) / 2;
    const rx = Math.max(0, Math.min(element.borderRadius ?? 0, Math.min(rw, rh) / 2));
    return (
      <svg
        width="100%"
        height="100%"
        viewBox={`0 0 ${w} ${h}`}
        style={{ display: 'block', overflow: 'visible', pointerEvents: 'none' }}
      >
        <rect
          x={rx0}
          y={ry0}
          width={rw}
          height={rh}
          rx={rx}
          ry={rx}
          fill={fill}
          stroke={stroke}
          strokeWidth={closedSw}
          strokeDasharray={closedDashArray}
        />
      </svg>
    );
  }

  if (kind === 'ellipse') {
    const rx = Math.max(0.5, (w - closedSw) / 2);
    const ry = Math.max(0.5, (h - closedSw) / 2);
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
          rx={rx}
          ry={ry}
          fill={fill}
          stroke={stroke}
          strokeWidth={closedSw}
          strokeDasharray={closedDashArray}
        />
      </svg>
    );
  }

  if (kind === 'triangle') {
    const half = closedSw / 2;
    const innerW = Math.max(1, w - closedSw);
    const topY = half;
    const botY = Math.max(topY + 1, h - half);
    const apexPct = Math.max(0, Math.min(100, element.triangleApex ?? 50));
    const apexX = half + (innerW * apexPct) / 100;
    const pts = `${apexX},${topY} ${half + innerW},${botY} ${half},${botY}`;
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
          strokeWidth={closedSw}
          strokeLinejoin="round"
          strokeDasharray={closedDashArray}
        />
      </svg>
    );
  }

  // wave
  const isFill = element.waveFill ?? true;
  const waveCount = element.waveCount ?? 2;
  const waveSw = isFill ? strokeWidth : Math.max(1, strokeWidth);
  const d = buildWavePath(w, h, waveCount, strokeWidth, isFill);
  const lineStroke = stroke !== 'transparent' ? stroke : fill;
  const padY = isFill
    ? hasStroke
      ? Math.ceil(waveSw / 2)
      : 0
    : Math.max(0, Math.ceil((waveSw + 2 - h) / 2));
  const viewH = h + padY * 2;
  return (
    <svg
      width="100%"
      height={padY > 0 ? `${viewH}px` : '100%'}
      viewBox={`0 ${-padY} ${w} ${viewH}`}
      style={{
        position: padY > 0 ? 'absolute' : 'static',
        top: padY > 0 ? `${-padY}px` : undefined,
        left: 0,
        display: 'block',
        overflow: 'visible',
        pointerEvents: 'none',
      }}
    >
      <path
        d={d}
        fill={isFill ? fill : 'none'}
        stroke={isFill ? stroke : lineStroke}
        strokeWidth={waveSw}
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
  const [singleLineWrapJustify, setSingleLineWrapJustify] = useState(false);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const filteredImageUrl = useFilteredImageUrl(
    element.type === 'image' ? element.imageUrl : undefined,
    element.type === 'image' ? element.imageAdjust : undefined,
  );

  const isTextLike = element.type === 'text' || element.type === 'data';
  const isShrink = isTextLike && element.overflow === 'shrink';
  const isWrapJustifySingleCandidate =
    isTextLike &&
    element.overflow === 'wrap' &&
    element.textAlign === 'justify' &&
    !displayText.includes('\n');

  useLayoutEffect(() => {
    const node = textRef.current;
    if ((!isShrink && !isWrapJustifySingleCandidate) || !node) {
      setScale(1);
      setSingleLineWrapJustify(false);
      return;
    }

    let active = true;
    const measure = () => {
      if (!active || !textRef.current) return;
      const el = textRef.current;
      // 暫時清除 transform 與 width 測量自然寬度，測量完畢務必完整還原
      const prevTransform = el.style.transform;
      const prevWidth = el.style.width;
      const prevWhiteSpace = el.style.whiteSpace;

      el.style.transform = 'none';
      el.style.width = 'max-content';
      el.style.whiteSpace = 'nowrap';

      const textWidth = el.offsetWidth;
      el.style.transform = prevTransform;
      el.style.width = prevWidth;
      el.style.whiteSpace = prevWhiteSpace;

      if (isShrink) {
        setSingleLineWrapJustify(false);
        if (textWidth > element.width && textWidth > 0) {
          setScale(element.width / textWidth);
        } else {
          setScale(1);
        }
      } else {
        setScale(1);
        setSingleLineWrapJustify(textWidth > 0 && textWidth <= element.width);
      }
    };

    measure();
    window.addEventListener('beforeprint', measure);

    const observeTarget = node.parentElement ?? node;
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver(measure) : null;
    ro?.observe(observeTarget);

    const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
    fonts?.ready.then(() => {
      if (active) measure();
    });
    fonts?.addEventListener?.('loadingdone', measure);

    return () => {
      active = false;
      window.removeEventListener('beforeprint', measure);
      ro?.disconnect();
      fonts?.removeEventListener?.('loadingdone', measure);
    };
  }, [
    isShrink,
    isWrapJustifySingleCandidate,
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
      <div style={{ position: 'relative', width: '100%', height: '100%', overflow: 'visible' }}>
        <ShapeSvg element={element} />
      </div>
    );
  }

  if (element.type === 'image') {
    const imageUrl = filteredImageUrl;
    const showFallback = !imageUrl || failedUrl === imageUrl;
    const isExternalUrl = Boolean(imageUrl && /^https?:\/\//i.test(imageUrl));
    const flipTransform =
      element.flipX || element.flipY
        ? `scale(${element.flipX ? -1 : 1}, ${element.flipY ? -1 : 1})`
        : undefined;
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
        {!showFallback ? (
          <img
            src={imageUrl}
            alt={element.content || '圖片物件'}
            decoding="async"
            crossOrigin={isExternalUrl ? 'anonymous' : undefined}
            onError={() => setFailedUrl(imageUrl ?? null)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'contain',
              opacity: Math.max(0, Math.min(100, element.opacity ?? 100)) / 100,
              ...(flipTransform ? { transform: flipTransform } : {}),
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
            {imageUrl ? '圖片無法載入' : '無圖片'}
          </div>
        )}
      </div>
    );
  }

  const isWrap = element.overflow === 'wrap';
  const isClip = element.overflow === 'hidden';
  const isJustify = element.textAlign === 'justify';
  const chars = splitGraphemes(displayText);
  // 單行分散對齊（含 wrap 模式單行）改用 flex space-between，確保預覽、html2canvas 與列印結果一致
  const useFlexJustify =
    isJustify && (!isWrap || singleLineWrapJustify) && chars.length >= 2;
  const glowColor = element.textGlowColor;
  const hasGlow = Boolean(glowColor && glowColor.toLowerCase() !== 'transparent');
  const textShadow = hasGlow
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

  const sharedTextStyle: React.CSSProperties = {
    fontSize: `${element.fontSize}px`,
    fontFamily: element.fontFamily,
    fontWeight: element.fontWeight,
    letterSpacing:
      !isJustify && element.letterSpacing ? `${element.letterSpacing}px` : undefined,
    lineHeight: element.lineHeight ?? (isWrap ? 1.3 : 1.2),
    whiteSpace: isWrap ? 'pre-wrap' : 'nowrap',
    wordBreak: isWrap ? 'break-word' : 'normal',
    width: isWrap || isJustify ? '100%' : 'max-content',
    textAlign: isJustify ? (useFlexJustify ? 'center' : 'justify') : element.textAlign,
    ...(useFlexJustify
      ? {
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
        }
      : {}),
  };

  const textTransform = !isWrap && scale < 1 ? `scale(${scale})` : 'none';
  const renderedContent = useFlexJustify
    ? chars.map((ch, idx) => <span key={idx}>{ch === ' ' ? '\u00A0' : ch}</span>)
    : displayText;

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
      {hasGlow ? (
        // 光暈改放獨立底層，避免 html2canvas 把 textShadow 疊畫在前景文字上層並加深半透明文字
        <div
          style={{
            position: 'relative',
            flexShrink: 0,
            width: isWrap || isJustify ? '100%' : 'max-content',
            transformOrigin,
            transform: textTransform,
          }}
        >
          <div
            aria-hidden="true"
            style={{
              ...sharedTextStyle,
              position: 'absolute',
              inset: 0,
              color: glowColor,
              textShadow,
              pointerEvents: 'none',
              userSelect: 'none',
            }}
          >
            {renderedContent}
          </div>
          <div
            ref={textRef}
            style={{
              ...sharedTextStyle,
              position: 'relative',
              color: element.color,
            }}
          >
            {renderedContent}
          </div>
        </div>
      ) : (
        <div
          ref={textRef}
          style={{
            ...sharedTextStyle,
            color: element.color,
            transformOrigin,
            transform: textTransform,
            flexShrink: 0,
          }}
        >
          {renderedContent}
        </div>
      )}
    </div>
  );
}
