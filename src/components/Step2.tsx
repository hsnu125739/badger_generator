import React, { useState, useRef, useEffect } from 'react';
import { Rnd } from 'react-rnd';
import { Settings, Type, Database, Image as ImageIcon, Trash2, ArrowRight, ArrowLeft, AlignLeft, AlignCenter, AlignRight, AlignJustify } from 'lucide-react';
import { AppState, BadgeElement, BadgeConfig } from '../types';
import ElementContent from './ElementContent';
import NumberInput from './NumberInput';
import ColorPicker from './ColorPicker';
import { initialBadgeConfig } from '../App';

interface Props {
  state: AppState;
  updateState: (updates: Partial<AppState>) => void;
}

const SCALE = 4; // 1mm = 4px in editor

export default function Step2({ state, updateState }: Props) {
  const { badgeConfig, columns, excelData } = state;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  
  // Use the first row for preview data
  const previewData = excelData[0] || {};

  const handleAddElement = (type: 'text' | 'data') => {
    const newElement: BadgeElement = {
      id: Math.random().toString(36).substr(2, 9),
      type,
      content: type === 'text' ? '固定文字' : (columns[0] || '資料'),
      x: 20,
      y: 20,
      width: 120,
      height: 40,
      fontSize: 24,
      fontFamily: 'sans-serif',
      fontWeight: 'normal',
      textAlign: 'left',
      color: '#000000',
      backgroundColor: 'transparent',
      overflow: 'visible',
    };
    updateState({
      badgeConfig: {
        ...badgeConfig,
        elements: [...badgeConfig.elements, newElement],
      },
    });
    setSelectedId(newElement.id);
  };

  const handleUpdateElement = (id: string, updates: Partial<BadgeElement>) => {
    updateState({
      badgeConfig: {
        ...badgeConfig,
        elements: badgeConfig.elements.map((el) => (el.id === id ? { ...el, ...updates } : el)),
      },
    });
  };

  const handleDeleteElement = (id: string) => {
    updateState({
      badgeConfig: {
        ...badgeConfig,
        elements: badgeConfig.elements.filter((el) => el.id !== id),
      },
    });
    setSelectedId(null);
  };

  const handleBackgroundUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        const dataUrl = evt.target?.result as string;
        const img = new Image();
        img.onload = () => {
          updateState({
            badgeConfig: {
              ...badgeConfig,
              backgroundImage: dataUrl,
              bgOriginalWidth: img.width / SCALE,
              bgOriginalHeight: img.height / SCALE,
            },
          });
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    }
  };

  const handleImageElementUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (evt) => {
        const dataUrl = evt.target?.result as string;
        const img = new Image();
        img.onload = () => {
          const badgePxWidth = badgeConfig.width * SCALE;
          const badgePxHeight = badgeConfig.height * SCALE;
          const maxScaleX = badgePxWidth / img.width;
          const maxScaleY = badgePxHeight / img.height;
          const maxScale = Math.min(maxScaleX, maxScaleY);
          const initialScale = Math.min(1, maxScale);

          const newElement: BadgeElement = {
            id: Math.random().toString(36).substr(2, 9),
            type: 'image',
            content: '圖片',
            x: 20,
            y: 20,
            width: img.width * initialScale,
            height: img.height * initialScale,
            fontSize: 24,
            fontFamily: 'sans-serif',
            fontWeight: 'normal',
            textAlign: 'left',
            color: '#000000',
            overflow: 'visible',
            imageUrl: dataUrl,
            zIndex: badgeConfig.elements.length,
            scale: initialScale,
            origWidth: img.width,
            origHeight: img.height,
          };
          updateState({
            badgeConfig: {
              ...badgeConfig,
              elements: [...badgeConfig.elements, newElement],
            },
          });
          setSelectedId(newElement.id);
        };
        img.src = dataUrl;
      };
      reader.readAsDataURL(file);
    }
  };

  const selectedElement = badgeConfig.elements.find((el) => el.id === selectedId);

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

  return (
    <div className="flex-1 flex flex-col lg:flex-row overflow-hidden bg-gray-100">
      {/* Left/Top Toolbar */}
      <div className="w-full lg:w-16 bg-white border-b lg:border-b-0 lg:border-r flex flex-row lg:flex-col items-center justify-center lg:justify-start py-2 lg:py-4 space-x-4 lg:space-x-0 lg:space-y-4 shadow-sm z-10">
        <button
          onClick={() => handleAddElement('text')}
          className="p-3 text-gray-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors"
          title="新增文字方塊"
        >
          <Type size={24} />
        </button>
        <button
          onClick={() => handleAddElement('data')}
          className="p-3 text-gray-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors"
          title="新增資料方塊"
        >
          <Database size={24} />
        </button>
        <label className="p-3 text-gray-600 hover:text-indigo-600 hover:bg-indigo-50 rounded-xl transition-colors cursor-pointer" title="插入圖片物件">
          <ImageIcon size={24} />
          <input type="file" accept="image/*" className="hidden" onChange={handleImageElementUpload} />
        </label>
      </div>

      {/* Main Editor Area */}
      <div 
        className="flex-1 overflow-auto flex items-center justify-center p-4 lg:p-8 relative"
        onPointerDown={() => setSelectedId(null)}
      >
        <div
          className="bg-white shadow-2xl relative overflow-hidden"
          style={{
            width: `${badgeConfig.width * SCALE}px`,
            height: `${badgeConfig.height * SCALE}px`,
          }}
          onPointerDown={(e) => {
            e.stopPropagation();
            setSelectedId(null);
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
            const isSelected = el.id === selectedId;
            const displayText = el.type === 'data' ? (previewData[el.content] || `[${el.content}]`) : el.content;
            
            return (
              <Rnd
                key={el.id}
                size={{ width: el.width, height: el.height }}
                position={{ x: el.x, y: el.y }}
                enableResizing={el.type !== 'image'}
                onDragStart={() => setSelectedId(el.id)}
                onResizeStart={() => setSelectedId(el.id)}
                onDragStop={(e, d) => handleUpdateElement(el.id, { x: d.x, y: d.y })}
                onResizeStop={(e, direction, ref, delta, position) => {
                  handleUpdateElement(el.id, {
                    width: parseInt(ref.style.width, 10),
                    height: parseInt(ref.style.height, 10),
                    ...position,
                  });
                }}
                bounds="parent"
                className={`group ${isSelected ? 'ring-2 ring-indigo-500' : 'hover:ring-1 hover:ring-gray-300'}`}
                style={{ zIndex: isSelected ? 9999 : (el.zIndex ?? 10) }}
                onPointerDown={(e: any) => {
                  e.stopPropagation();
                  setSelectedId(el.id);
                }}
              >
                <ElementContent element={el} displayText={displayText} />
                {isSelected && (
                  <button
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      handleDeleteElement(el.id);
                    }}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleDeleteElement(el.id);
                    }}
                    className="absolute -top-3 -right-3 bg-red-500 text-white p-1.5 rounded-full shadow hover:bg-red-600 z-50"
                  >
                    <Trash2 size={16} />
                  </button>
                )}
              </Rnd>
            );
          })}
        </div>
      </div>

      {/* Right/Bottom Properties Panel */}
      <div className="w-full lg:w-80 h-[45vh] lg:h-full bg-white border-t lg:border-t-0 lg:border-l flex flex-col shadow-lg z-20 shrink-0">
        <div className="p-4 border-b bg-gray-50 flex items-center">
          <button 
            onClick={() => {
              if (window.confirm('返回上一步將會清空目前的設計與資料，確定要重新匯入資料嗎？')) {
                updateState({ 
                  step: 1,
                  excelData: [],
                  columns: [],
                  badgeConfig: initialBadgeConfig
                });
              }
            }}
            className="mr-3 text-gray-500 hover:text-indigo-600 transition-colors"
            title="返回匯入資料"
          >
            <ArrowLeft size={20} />
          </button>
          <Settings size={20} className="text-gray-500 mr-2" />
          <h3 className="font-bold text-gray-800">屬性設定</h3>
        </div>
        
        <div className="flex-1 overflow-y-auto p-6 space-y-6">
          {!selectedElement ? (
            <div className="space-y-4">
              <h4 className="font-semibold text-gray-700 border-b pb-2">名牌尺寸 (mm)</h4>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-gray-500 mb-1">寬度</label>
                  <NumberInput
                    value={badgeConfig.width}
                    onChange={(val) => updateState({ badgeConfig: { ...badgeConfig, width: val } })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs text-gray-500 mb-1">高度</label>
                  <NumberInput
                    value={badgeConfig.height}
                    onChange={(val) => updateState({ badgeConfig: { ...badgeConfig, height: val } })}
                    className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                </div>
              </div>
              
              <div className="pt-4">
                <label className="block text-xs text-gray-500 mb-2">背景圖片</label>
                {badgeConfig.backgroundImage ? (
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <img src={badgeConfig.backgroundImage} alt="Background" className="w-full h-24 object-cover rounded border" />
                      <button 
                        onClick={() => updateState({ badgeConfig: { ...badgeConfig, backgroundImage: null } })}
                        className="text-xs text-red-600 hover:text-red-800"
                      >
                        移除背景
                      </button>
                    </div>

                    <div className="border-t pt-4 space-y-4">
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">背景圖片顯示方式</label>
                        <select
                          value={badgeConfig.backgroundMode || 'stretch'}
                          onChange={(e) => updateState({ badgeConfig: { ...badgeConfig, backgroundMode: e.target.value as any } })}
                          className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white font-medium text-gray-700"
                        >
                          <option value="stretch">符合長寬</option>
                          <option value="repeat">重複圖片</option>
                          <option value="custom">自訂大小</option>
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs text-gray-500 mb-1">背景圖片透明度 (%)</label>
                        <div className="flex items-center gap-2">
                          <input
                            type="range"
                            min="0"
                            max="100"
                            step="1"
                            value={badgeConfig.bgOpacity ?? 100}
                            onChange={(e) => updateState({ badgeConfig: { ...badgeConfig, bgOpacity: parseInt(e.target.value, 10) } })}
                            className="w-full accent-indigo-600 h-1.5 bg-gray-200 rounded-lg appearance-none cursor-pointer"
                          />
                          <span className="text-xs text-gray-600 font-semibold min-w-[4ch] text-right">{badgeConfig.bgOpacity ?? 100}%</span>
                        </div>
                      </div>

                      {badgeConfig.backgroundMode === 'repeat' && (
                        <div className="space-y-3 bg-gray-50 p-3 rounded-lg border">
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">縮放比例 (%)</label>
                            <NumberInput
                              value={badgeConfig.backgroundScale || 100}
                              onChange={(val) => updateState({ badgeConfig: { ...badgeConfig, backgroundScale: val } })}
                              className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                            />
                          </div>
                          <div>
                            <label className="block text-xs text-gray-500 mb-1">定位點</label>
                            <select
                              value={badgeConfig.backgroundPosition || 'left top'}
                              onChange={(e) => updateState({ badgeConfig: { ...badgeConfig, backgroundPosition: e.target.value } })}
                              className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                            >
                              <option value="left top">左上</option>
                              <option value="center top">上方</option>
                              <option value="right top">右上</option>
                              <option value="left center">左側</option>
                              <option value="center center">正中</option>
                              <option value="right center">右側</option>
                              <option value="left bottom">左下</option>
                              <option value="center bottom">下方</option>
                              <option value="right bottom">右下</option>
                            </select>
                          </div>
                        </div>
                      )}

                      {badgeConfig.backgroundMode === 'custom' && (() => {
                        const origWMm = badgeConfig.bgOriginalWidth || badgeConfig.width;
                        const origHMm = badgeConfig.bgOriginalHeight || badgeConfig.height;
                        const scale = badgeConfig.backgroundScale || 100;
                        const scaledWMm = origWMm * (scale / 100);
                        const scaledHMm = origHMm * (scale / 100);
                        
                        const minX = -Math.round(scaledWMm);
                        const maxX = badgeConfig.width;
                        const minY = -Math.round(scaledHMm);
                        const maxY = badgeConfig.height;

                        return (
                          <div className="space-y-3 bg-gray-50 p-3 rounded-lg border">
                            <div>
                              <label className="block text-xs text-gray-500 mb-1">縮放比例 (%)</label>
                              <NumberInput
                                value={badgeConfig.backgroundScale || 100}
                                onChange={(val) => updateState({ badgeConfig: { ...badgeConfig, backgroundScale: val } })}
                                className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                              />
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                              <div>
                                <label className="block text-xs text-gray-500 mb-1">X 座標</label>
                                <NumberInput
                                  value={badgeConfig.backgroundX ?? 0}
                                  min={minX}
                                  max={maxX}
                                  onChange={(val) => updateState({ badgeConfig: { ...badgeConfig, backgroundX: val } })}
                                  className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                              <div>
                                <label className="block text-xs text-gray-500 mb-1">Y 座標</label>
                                <NumberInput
                                  value={badgeConfig.backgroundY ?? 0}
                                  min={minY}
                                  max={maxY}
                                  onChange={(val) => updateState({ badgeConfig: { ...badgeConfig, backgroundY: val } })}
                                  className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                                />
                              </div>
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                ) : (
                  <label className="flex items-center justify-center w-full h-24 border-2 border-dashed rounded-lg cursor-pointer hover:bg-gray-50">
                    <span className="text-sm text-gray-500">點擊上傳</span>
                    <input type="file" accept="image/*" className="hidden" onChange={handleBackgroundUpload} />
                  </label>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-5">
              <h4 className="font-semibold text-gray-700 border-b pb-2">
                {selectedElement.type === 'image' ? '圖片物件' : (selectedElement.type === 'text' ? '文字方塊' : '資料方塊')}
              </h4>
              
              {selectedElement.type !== 'image' && (
                <>
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">內容</label>
                    {selectedElement.type === 'text' ? (
                      <input
                        type="text"
                        value={selectedElement.content}
                        onChange={(e) => handleUpdateElement(selectedElement.id, { content: e.target.value })}
                        className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                      />
                    ) : (
                      <select
                        value={selectedElement.content}
                        onChange={(e) => handleUpdateElement(selectedElement.id, { content: e.target.value })}
                        className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                      >
                        {columns.map((col) => (
                          <option key={col} value={col}>{col}</option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">字體大小 (px)</label>
                      <NumberInput
                        value={selectedElement.fontSize}
                        onChange={(val) => handleUpdateElement(selectedElement.id, { fontSize: val })}
                        className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">顏色</label>
                      <ColorPicker
                        color={selectedElement.color}
                        onChange={(color) => handleUpdateElement(selectedElement.id, { color })}
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">底色</label>
                      <ColorPicker
                        color={selectedElement.backgroundColor || 'transparent'}
                        onChange={(color) => handleUpdateElement(selectedElement.id, { backgroundColor: color })}
                        allowTransparent={true}
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs text-gray-500 mb-1">字型</label>
                    <select
                      value={selectedElement.fontFamily}
                      onChange={(e) => handleUpdateElement(selectedElement.id, { fontFamily: e.target.value })}
                      className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                    >
                      <option value="sans-serif">無襯線體 (Sans-serif)</option>
                      <option value="serif">襯線體 (Serif)</option>
                      <option value="monospace">等寬字體 (Monospace)</option>
                      <option value="'Microsoft JhengHei', sans-serif">微軟正黑體</option>
                      <option value="'PMingLiU', serif">新細明體</option>
                      <option value="'DFKai-SB', serif">標楷體</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs text-gray-500 mb-1">字重</label>
                    <select
                      value={selectedElement.fontWeight}
                      onChange={(e) => handleUpdateElement(selectedElement.id, { fontWeight: e.target.value })}
                      className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                    >
                      <option value="normal">一般 (Normal)</option>
                      <option value="bold">粗體 (Bold)</option>
                      <option value="lighter">細體 (Lighter)</option>
                    </select>
                  </div>

                   <div>
                     <label className="block text-xs text-gray-500 mb-2">對齊方式</label>
                     <div className="flex bg-gray-100 p-1 rounded-lg animate-fade-in">
                       <button
                         onClick={() => handleUpdateElement(selectedElement.id, { textAlign: 'left' })}
                         className={`flex-1 flex justify-center py-1.5 rounded-md transition-all ${selectedElement.textAlign === 'left' ? 'bg-white shadow-sm text-indigo-600' : 'text-gray-500 hover:text-gray-700'}`}
                         title="靠左對齊"
                       >
                         <AlignLeft size={18} />
                       </button>
                       <button
                         onClick={() => handleUpdateElement(selectedElement.id, { textAlign: 'center' })}
                         className={`flex-1 flex justify-center py-1.5 rounded-md transition-all ${selectedElement.textAlign === 'center' ? 'bg-white shadow-sm text-indigo-600' : 'text-gray-500 hover:text-gray-700'}`}
                         title="置中對齊"
                       >
                         <AlignCenter size={18} />
                       </button>
                       <button
                         onClick={() => handleUpdateElement(selectedElement.id, { textAlign: 'right' })}
                         className={`flex-1 flex justify-center py-1.5 rounded-md transition-all ${selectedElement.textAlign === 'right' ? 'bg-white shadow-sm text-indigo-600' : 'text-gray-500 hover:text-gray-700'}`}
                         title="靠右對齊"
                       >
                         <AlignRight size={18} />
                       </button>
                       <button
                         onClick={() => handleUpdateElement(selectedElement.id, { textAlign: 'justify' })}
                         className={`flex-1 flex justify-center py-1.5 rounded-md transition-all ${selectedElement.textAlign === 'justify' ? 'bg-white shadow-sm text-indigo-600' : 'text-gray-500 hover:text-gray-700'}`}
                         title="左右對齊"
                       >
                         <AlignJustify size={18} />
                       </button>
                     </div>
                   </div>

                  {selectedElement.type === 'data' && (
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">文字超出範圍時</label>
                      <select
                        value={selectedElement.overflow}
                        onChange={(e) => handleUpdateElement(selectedElement.id, { overflow: e.target.value as any })}
                        className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                      >
                        <option value="visible">超出範圍 (不換行)</option>
                        <option value="shrink">縮小以符合寬度</option>
                      </select>
                    </div>
                  )}
                </>
              )}

              {selectedElement.type === 'image' && (() => {
                const badgePxWidth = badgeConfig.width * SCALE;
                const badgePxHeight = badgeConfig.height * SCALE;
                const origW = selectedElement.origWidth || (selectedElement.width / (selectedElement.scale || 1));
                const origH = selectedElement.origHeight || (selectedElement.height / (selectedElement.scale || 1));
                const maxScale = Math.min(badgePxWidth / origW, badgePxHeight / origH);

                return (
                  <>
                    <div>
                      <label className="block text-xs text-gray-500 mb-1">縮放比例</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min="0.01"
                          max={maxScale}
                          step="0.01"
                          value={selectedElement.scale || 1}
                          onChange={(e) => {
                            const newScale = parseFloat(e.target.value);
                            handleUpdateElement(selectedElement.id, { 
                              scale: newScale,
                              width: origW * newScale,
                              height: origH * newScale
                            });
                          }}
                          className="w-full accent-indigo-600"
                        />
                        <span className="text-xs text-gray-600 min-w-[4ch]">{Math.round((selectedElement.scale || 1) * 100)}%</span>
                      </div>
                    </div>
                    
                    <div>
                      <label className="block text-xs text-gray-500 mb-2">圖層順序</label>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleUpdateElement(selectedElement.id, { zIndex: 20 })}
                          className={`flex-1 py-1.5 px-3 text-xs rounded-md transition-colors ${
                            (selectedElement.zIndex ?? 10) >= 10
                              ? 'bg-indigo-100 text-indigo-700 ring-1 ring-indigo-500'
                              : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                          }`}
                        >
                          置於文字前
                        </button>
                        <button
                          onClick={() => handleUpdateElement(selectedElement.id, { zIndex: 0 })}
                          className={`flex-1 py-1.5 px-3 text-xs rounded-md transition-colors ${
                            (selectedElement.zIndex ?? 10) < 10
                              ? 'bg-indigo-100 text-indigo-700 ring-1 ring-indigo-500'
                              : 'bg-gray-100 hover:bg-gray-200 text-gray-700'
                          }`}
                        >
                          置於文字後
                        </button>
                      </div>
                    </div>
                  </>
                );
              })()}

              <div className="pt-4 border-t mt-4">
                <h4 className="text-xs font-semibold text-gray-700 mb-3">位置與尺寸微調 (px)</h4>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">X 座標 (左)</label>
                    <NumberInput
                      value={Math.round(selectedElement.x)}
                      onChange={(val) => handleUpdateElement(selectedElement.id, { x: val })}
                      className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-gray-500 mb-1">Y 座標 (上)</label>
                    <NumberInput
                      value={Math.round(selectedElement.y)}
                      onChange={(val) => handleUpdateElement(selectedElement.id, { y: val })}
                      className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                    />
                  </div>
                  {selectedElement.type !== 'image' && (
                    <>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">寬度</label>
                        <NumberInput
                          value={Math.round(selectedElement.width)}
                          onChange={(val) => handleUpdateElement(selectedElement.id, { width: Math.max(10, val) })}
                          className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-gray-500 mb-1">高度</label>
                        <NumberInput
                          value={Math.round(selectedElement.height)}
                          onChange={(val) => handleUpdateElement(selectedElement.id, { height: Math.max(10, val) })}
                          className="w-full border rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                        />
                      </div>
                    </>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 border-t bg-gray-50">
          <button
            onClick={() => updateState({ step: 3 })}
            className="w-full bg-indigo-600 hover:bg-indigo-700 text-white font-bold py-3 px-4 rounded-xl shadow-md transition-colors flex items-center justify-center"
          >
            <span>下一步：輸出名牌</span>
            <ArrowRight size={20} className="ml-2" />
          </button>
        </div>
      </div>
    </div>
  );
}
