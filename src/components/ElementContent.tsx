import React, { useRef, useEffect, useState } from 'react';
import { BadgeElement } from '../types';

interface Props {
  element: BadgeElement;
  displayText: string;
}

export default function ElementContent({ element, displayText }: Props) {
  const textRef = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    // Only apply shrink logic for data elements with shrink enabled
    if (element.type === 'data' && element.overflow === 'shrink' && textRef.current) {
      // Temporarily set width to measure natural width
      const prevWidth = textRef.current.style.width;
      textRef.current.style.transform = 'none';
      textRef.current.style.width = 'max-content';
      
      const textWidth = textRef.current.offsetWidth;
      
      if (textWidth > element.width && textWidth > 0) {
        // Scale down uniformly to fit the width
        setScale(element.width / textWidth);
      } else {
        setScale(1);
      }
      textRef.current.style.width = prevWidth;
    } else {
      setScale(1);
    }
  }, [displayText, element.width, element.fontSize, element.fontFamily, element.fontWeight, element.overflow, element.type]);

  if (element.type === 'image') {
    return (
      <div className="w-full h-full flex items-center justify-center overflow-hidden">
        {element.imageUrl ? (
          <img 
            src={element.imageUrl} 
            alt="Image Element" 
            className="w-full h-full object-contain pointer-events-none"
          />
        ) : (
          <div className="w-full h-full bg-gray-200 flex items-center justify-center text-gray-400 text-xs">
            無圖片
          </div>
        )}
      </div>
    );
  }

  let alignItems = 'center';
  let transformOrigin = 'center center';

  if (element.textAlign === 'left') {
    alignItems = 'flex-start';
    transformOrigin = 'left center';
  } else if (element.textAlign === 'right') {
    alignItems = 'flex-end';
    transformOrigin = 'right center';
  } else if (element.textAlign === 'justify') {
    alignItems = 'stretch';
    transformOrigin = 'left center';
  }

  return (
    <div
      className="w-full h-full flex flex-col"
      style={{
        justifyContent: 'center', // Vertical centering
        alignItems: alignItems,   // Horizontal alignment based on textAlign
        overflow: 'visible',      // Never clip the bounding box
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
          lineHeight: 1.2,
          whiteSpace: 'nowrap', // NEVER WRAP
          transformOrigin,
          transform: scale < 1 ? `scale(${scale})` : 'none',
          flexShrink: 0,        // Prevent flexbox from squishing it
          width: element.textAlign === 'justify' ? '100%' : 'max-content', // Ensure stretch for justify
          textAlign: element.textAlign === 'justify' ? 'justify' : element.textAlign,
          textAlignLast: element.textAlign === 'justify' ? 'justify' : 'auto',
        }}
      >
        {displayText}
      </div>
    </div>
  );
}
