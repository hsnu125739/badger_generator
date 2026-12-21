import { useRef, useLayoutEffect, useState } from 'react';
import type { BadgeElement } from '../types.ts';

interface Props {
  element: BadgeElement;
  displayText: string;
}

export default function ElementContent({ element, displayText }: Props) {
  const textRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useLayoutEffect(() => {
    const node = textRef.current;
    if (element.type !== 'image' && element.overflow === 'shrink' && node) {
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
    element.overflow,
    element.type,
    element.textAlign,
  ]);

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
          lineHeight: isWrap ? 1.3 : 1.2,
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
