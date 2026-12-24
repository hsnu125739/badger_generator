import React from 'react';
import type { BadgeConfig, BadgeElement } from '../types.ts';
import ElementContent from './ElementContent.tsx';
import { SCALE, getBackgroundStyles } from '../utils/badge.ts';
import { useFilteredImageUrl } from '../utils/imageFilter.ts';

interface Props {
  badgeConfig: BadgeConfig;
  data: Record<string, string> | null;
  isBlank?: boolean;
  missingFieldMode?: 'empty' | 'bracket';
  guidesLayer?: React.ReactNode;
  topLayer?: React.ReactNode;
  overlayLayer?: React.ReactNode;
  renderElement?: (el: BadgeElement, displayText: string) => React.ReactNode;
  onPointerDown?: React.PointerEventHandler<HTMLDivElement>;
}

const hasOwn = (obj: Record<string, string>, key: string) =>
  Object.prototype.hasOwnProperty.call(obj, key);

/** 單張名牌共用渲染容器（強制背景 z:0、內容隔離層 z:2，供 Step 2 畫布與 Step 3 輸出共用） */
export default function BadgeSurface({
  badgeConfig,
  data,
  isBlank = false,
  missingFieldMode = 'empty',
  guidesLayer,
  topLayer,
  overlayLayer,
  renderElement,
  onPointerDown,
}: Props) {
  const widthPx = `${badgeConfig.width * SCALE}px`;
  const heightPx = `${badgeConfig.height * SCALE}px`;
  const effectiveBgUrl = useFilteredImageUrl(
    badgeConfig.backgroundImage ?? undefined,
    badgeConfig.bgPattern ? undefined : badgeConfig.bgImageAdjust,
  );

  const surface = (
    <div
      onPointerDown={onPointerDown}
      style={{
        position: 'relative',
        backgroundColor: '#ffffff',
        color: '#0f172a',
        overflow: 'hidden',
        width: widthPx,
        height: heightPx,
        boxSizing: 'border-box',
        border: 'none',
        isolation: 'isolate',
      }}
    >
      {/* 卡片背景層（強制鎖定於最底部 z-index: 0） */}
      {badgeConfig.backgroundImage && (
        <div
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 0,
            opacity: (badgeConfig.bgOpacity ?? 100) / 100,
            ...getBackgroundStyles({
              ...badgeConfig,
              backgroundImage: effectiveBgUrl ?? null,
            }),
          }}
        />
      )}

      {guidesLayer}

      {/* 獨立內容圖層 stacking context：任何元素的 zIndex（含置底）都強制高於卡片本身與背景 */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          zIndex: 2,
          isolation: 'isolate',
        }}
      >
        {badgeConfig.elements.map((el) => {
          if (isBlank && el.type === 'data') return null;
          const displayText =
            el.type === 'data'
              ? data !== null && hasOwn(data, el.content)
                ? data[el.content]
                : missingFieldMode === 'bracket'
                  ? `[${el.content}]`
                  : ''
              : el.content;

          if (renderElement) {
            return <React.Fragment key={el.id}>{renderElement(el, displayText)}</React.Fragment>;
          }

          return (
            <div
              key={el.id}
              style={{
                position: 'absolute',
                left: `${el.x}px`,
                top: `${el.y}px`,
                width: `${el.width}px`,
                height: `${el.height}px`,
                zIndex: Math.max(1, el.zIndex),
                transform: el.rotation ? `rotate(${el.rotation}deg)` : undefined,
                transformOrigin: 'center center',
              }}
            >
              <ElementContent element={el} displayText={displayText} />
            </div>
          );
        })}
      </div>

      {topLayer}
    </div>
  );

  if (!overlayLayer) return surface;

  return (
    <div style={{ position: 'relative', width: widthPx, height: heightPx }}>
      {surface}
      {overlayLayer}
    </div>
  );
}
