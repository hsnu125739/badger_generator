import React, { useState, useRef, useEffect } from 'react';
import { Download, Settings, Loader2, ArrowLeft } from 'lucide-react';
import { jsPDF } from 'jspdf';
import html2canvas from 'html2canvas';
import { AppState, BadgeConfig, PrintConfig } from '../types';
import ElementContent from './ElementContent';
import NumberInput from './NumberInput';

interface Props {
  state: AppState;
  updateState: (updates: Partial<AppState>) => void;
}

const SCALE = 4; // Same scale as editor

const PAGE_SIZES: Record<string, { width: number; height: number }> = {
  A4: { width: 210, height: 297 },
  A3: { width: 297, height: 420 },
  B4: { width: 250, height: 353 },
  B5: { width: 176, height: 250 },
  Letter: { width: 215.9, height: 279.4 },
};

export default function Step3({ state, updateState }: Props) {
  const { badgeConfig, printConfig, excelData } = state;
  const [isGenerating, setIsGenerating] = useState(false);
  const [progress, setProgress] = useState(0);
  const hiddenContainerRef = useRef<HTMLDivElement>(null);

  const pageSize = PAGE_SIZES[printConfig.pageSize];
  
  // Calculate layout
  const availableWidth = pageSize.width - printConfig.marginLeft - printConfig.marginRight;
  const availableHeight = pageSize.height - printConfig.marginTop - printConfig.marginBottom;
  
  const cols = Math.max(1, Math.floor((availableWidth + printConfig.spacingX) / (badgeConfig.width + printConfig.spacingX)));
  const rows = Math.max(1, Math.floor((availableHeight + printConfig.spacingY) / (badgeConfig.height + printConfig.spacingY)));
  const badgesPerPage = cols * rows;
  
  const totalBadges = excelData.length + (printConfig.extraBlankBadges || 0);
  const totalPages = Math.ceil(totalBadges / badgesPerPage);

  const allBadgesData = [
    ...excelData.map(data => ({ data, isBlank: false })),
    ...Array(printConfig.extraBlankBadges || 0).fill(null).map(() => ({ data: {}, isBlank: true }))
  ];

  const generatePDF = async () => {
    if (!hiddenContainerRef.current) return;
    setIsGenerating(true);
    setProgress(0);

    try {
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: printConfig.pageSize.toLowerCase(),
      });

      const badgeElements = hiddenContainerRef.current.children;

      for (let i = 0; i < totalBadges; i++) {
        const badgeEl = badgeElements[i] as HTMLElement;
        const pageIndex = Math.floor(i / badgesPerPage);
        const indexOnPage = i % badgesPerPage;
        
        const col = indexOnPage % cols;
        const row = Math.floor(indexOnPage / cols);

        const x = printConfig.marginLeft + col * (badgeConfig.width + printConfig.spacingX);
        const y = printConfig.marginTop + row * (badgeConfig.height + printConfig.spacingY);

        if (i > 0 && indexOnPage === 0) {
          pdf.addPage();
        }

        // Render to canvas
        const canvas = await html2canvas(badgeEl, {
          scale: 2, // 2x scale for better print quality
          useCORS: true,
          logging: false,
          backgroundColor: null,
        });

        const imgData = canvas.toDataURL('image/png');
        pdf.addImage(imgData, 'PNG', x, y, badgeConfig.width, badgeConfig.height);

        setProgress(Math.round(((i + 1) / totalBadges) * 100));
      }

      pdf.save('badges.pdf');
    } catch (error) {
      console.error('Error generating PDF:', error);
      alert('生成 PDF 時發生錯誤');
    } finally {
      setIsGenerating(false);
      setProgress(0);
    }
  };

  const getBackgroundStyles = (): React.CSSProperties => {
    if (!badgeConfig.backgroundImage) return { backgroundImage: 'none' };
    
    const mode = badgeConfig.backgroundMode || 'stretch';
    const scale = badgeConfig.backgroundScale || 100;
    
    const origWMm = badgeConfig.bgOriginalWidth || badgeConfig.width;
    const origHMm = badgeConfig.bgOriginalHeight || badgeConfig.height;
    const scaledWPx = origWMm * (scale / 100) * SCALE;
    const scaledHPx = origHMm * (scale / 100) * SCALE;
    
    if (mode === 'stretch') {
      return {
        backgroundImage: `url(${badgeConfig.backgroundImage})`,
        backgroundSize: '100% 100%',
        backgroundRepeat: 'no-repeat',
        backgroundPosition: '0 0',
      };
    } else if (mode === 'repeat') {
      return {
        backgroundImage: `url(${badgeConfig.backgroundImage})`,
        backgroundSize: `${scaledWPx}px ${scaledHPx}px`,
        backgroundRepeat: 'repeat',
        backgroundPosition: badgeConfig.backgroundPosition || 'left top',
      };
    } else if (mode === 'custom') {
      return {
        backgroundImage: `url(${badgeConfig.backgroundImage})`,
        backgroundSize: `${scaledWPx}px ${scaledHPx}px`,
        backgroundRepeat: 'no-repeat',
        backgroundPosition: `${(Number(badgeConfig.backgroundX) || 0) * SCALE}px ${(Number(badgeConfig.backgroundY) || 0) * SCALE}px`,
      };
    }
    return {};
  };

  // Render a single badge for preview/generation
  const renderBadge = (data: Record<string, any>, index: number, isPreview = false, isBlank = false) => {
    return (
      <div
        key={index}
        className={`relative bg-white overflow-hidden ${isPreview ? 'shadow-sm border border-gray-200' : ''}`}
        style={{
          width: `${badgeConfig.width * SCALE}px`,
          height: `${badgeConfig.height * SCALE}px`,
        }}
      >
        {badgeConfig.backgroundImage && (
          <div
            className="absolute inset-0 pointer-events-none"
            style={{
              zIndex: 0,
              opacity: (badgeConfig.bgOpacity ?? 100) / 100,
              ...getBackgroundStyles(),
            }}
          />
        )}
        {badgeConfig.elements.map((el) => {
          if (isBlank && el.type === 'data') return null;
          const displayText = el.type === 'data' ? (data[el.content] || '') : el.content;
          return (
            <div
              key={el.id}
              style={{
                position: 'absolute',
                left: `${el.x}px`,
                top: `${el.y}px`,
                width: `${el.width}px`,
                height: `${el.height}px`,
                zIndex: el.zIndex ?? 10,
              }}
            >
              <ElementContent element={el} displayText={displayText} />
            </div>
          );
        })}
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-gray-100">
      {/* Hidden container for html2canvas to render full-size badges */}
      <div 
        ref={hiddenContainerRef} 
        className="absolute -z-50 opacity-0 pointer-events-none"
        style={{ left: '-9999px', top: '-9999px' }}
      >
        {allBadgesData.map((item, index) => renderBadge(item.data, index, false, item.isBlank))}
      </div>

      {/* Main Preview Area */}
      <div className="flex-1 overflow-auto flex flex-col items-center py-4 lg:py-8 px-4">
        <div className="mb-6 text-center">
          <h2 className="text-2xl font-bold text-gray-800">預覽輸出</h2>
          <p className="text-gray-500 mt-1">
            共 {totalBadges} 張名牌，將輸出 {totalPages} 頁 {printConfig.pageSize}
          </p>
        </div>

        {/* Page Preview (showing first page layout) */}
        <div 
          className="bg-white shadow-xl relative"
          style={{
            width: `${pageSize.width * 2}px`, // 2px per mm for preview
            height: `${pageSize.height * 2}px`,
          }}
        >
          {/* Margins indicator */}
          <div 
            className="absolute border border-blue-200 border-dashed pointer-events-none"
            style={{
              top: `${printConfig.marginTop * 2}px`,
              bottom: `${printConfig.marginBottom * 2}px`,
              left: `${printConfig.marginLeft * 2}px`,
              right: `${printConfig.marginRight * 2}px`,
            }}
          />

          {/* Badges on first page */}
          {allBadgesData.slice(0, badgesPerPage).map((item, index) => {
            const col = index % cols;
            const row = Math.floor(index / cols);
            
            const x = printConfig.marginLeft + col * (badgeConfig.width + printConfig.spacingX);
            const y = printConfig.marginTop + row * (badgeConfig.height + printConfig.spacingY);

            return (
              <div 
                key={index}
                className="absolute border border-gray-300 bg-gray-50"
                style={{
                  left: `${x * 2}px`,
                  top: `${y * 2}px`,
                  width: `${badgeConfig.width * 2}px`,
                  height: `${badgeConfig.height * 2}px`,
                  overflow: 'hidden',
                }}
              >
                {/* Scale down the actual badge to fit the preview box */}
                <div style={{ transform: `scale(${2 / SCALE})`, transformOrigin: 'top left' }}>
                  {renderBadge(item.data, index, true, item.isBlank)}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Right/Bottom Properties Panel */}
      <div className="w-full lg:w-80 h-[45vh] lg:h-full bg-white border-t lg:border-t-0 lg:border-l flex flex-col shadow-lg z-20 shrink-0">
        <div className="p-4 border-b bg-gray-50 flex items-center">
          <button 
            onClick={() => updateState({ step: 2 })}
            className="mr-3 text-gray-500 hover:text-indigo-600 transition-colors"
            title="返回設計"
          >
            <ArrowLeft size={20} />
          </button>
          <Settings size={20} className="text-gray-500 mr-2" />
          <h3 className="font-bold text-gray-800">輸出設定</h3>
        </div>
        
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">紙張大小</label>
            <select
              value={printConfig.pageSize}
              onChange={(e) => updateState({ printConfig: { ...printConfig, pageSize: e.target.value as any } })}
              className="w-full border rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
            >
              {Object.keys(PAGE_SIZES).map((size) => (
                <option key={size} value={size}>{size}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">額外空白名牌數量</label>
            <NumberInput
              value={printConfig.extraBlankBadges || 0}
              min={0}
              onChange={(val) => updateState({ printConfig: { ...printConfig, extraBlankBadges: val } })}
              className="w-full border rounded-lg px-3 py-2 focus:ring-2 focus:ring-indigo-500 outline-none"
              placeholder="輸入數量"
            />
            <p className="text-xs text-gray-500 mt-1">在資料名牌後方加入不含資料方塊的空白名牌</p>
          </div>

          <div>
            <h4 className="text-sm font-medium text-gray-700 mb-3 border-b pb-2">邊界設定 (mm)</h4>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-gray-500 mb-1">上邊界</label>
                <NumberInput
                  value={printConfig.marginTop}
                  onChange={(val) => updateState({ printConfig: { ...printConfig, marginTop: val } })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">下邊界</label>
                <NumberInput
                  value={printConfig.marginBottom}
                  onChange={(val) => updateState({ printConfig: { ...printConfig, marginBottom: val } })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">左邊界</label>
                <NumberInput
                  value={printConfig.marginLeft}
                  onChange={(val) => updateState({ printConfig: { ...printConfig, marginLeft: val } })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">右邊界</label>
                <NumberInput
                  value={printConfig.marginRight}
                  onChange={(val) => updateState({ printConfig: { ...printConfig, marginRight: val } })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>
          </div>

          <div>
            <h4 className="text-sm font-medium text-gray-700 mb-3 border-b pb-2">間距設定 (mm)</h4>
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-gray-500 mb-1">水平間距</label>
                <NumberInput
                  value={printConfig.spacingX}
                  onChange={(val) => updateState({ printConfig: { ...printConfig, spacingX: val } })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">垂直間距</label>
                <NumberInput
                  value={printConfig.spacingY}
                  onChange={(val) => updateState({ printConfig: { ...printConfig, spacingY: val } })}
                  className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                />
              </div>
            </div>
          </div>

          <div className="bg-blue-50 p-4 rounded-xl border border-blue-100">
            <h4 className="text-sm font-semibold text-blue-800 mb-2">版面資訊</h4>
            <ul className="text-xs text-blue-700 space-y-1">
              <li>名牌尺寸：{badgeConfig.width} x {badgeConfig.height} mm</li>
              <li>每頁可印：{cols} x {rows} = {badgesPerPage} 張</li>
              <li>總計頁數：{totalPages} 頁</li>
            </ul>
          </div>
        </div>

        <div className="p-4 border-t bg-gray-50">
          <button
            onClick={generatePDF}
            disabled={isGenerating}
            className={`w-full font-bold py-3 px-4 rounded-xl shadow-md transition-colors flex items-center justify-center ${
              isGenerating 
                ? 'bg-indigo-400 cursor-not-allowed text-white' 
                : 'bg-indigo-600 hover:bg-indigo-700 text-white'
            }`}
          >
            {isGenerating ? (
              <>
                <Loader2 size={20} className="mr-2 animate-spin" />
                <span>處理中 {progress}%</span>
              </>
            ) : (
              <>
                <Download size={20} className="mr-2" />
                <span>確認並下載 PDF</span>
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}
