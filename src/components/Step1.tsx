import React, { useState, useMemo, useRef } from 'react';
import type * as XLSXType from 'xlsx';
import {
  UploadCloud,
  FileSpreadsheet,
  AlertCircle,
  ShieldCheck,
  ArrowRight,
  AlertTriangle,
  Search,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import type { AppState, BadgeConfig } from '../types.ts';
import type { UpdateStateFn } from '../App.tsx';
import BadgeSurface from './BadgeSurface.tsx';
import { INITIAL_BADGE_CONFIG, SCALE, decodeCsvBuffer, parseSheetRows } from '../utils/badge.ts';
import {
  STARTER_TEMPLATES,
  buildStarterTemplate,
  type StarterTemplateId,
} from '../utils/presets.ts';

interface Props {
  state: AppState;
  updateState: UpdateStateFn;
}

type TemplateSelection = 'saved' | 'blank' | StarterTemplateId;

const DEFAULT_TEMPLATE_COLOR = '#4f46e5';

function TemplateThumb({
  badgeConfig,
  data,
  boxW,
  boxH,
}: {
  badgeConfig: BadgeConfig;
  data: Record<string, string> | null;
  boxW: number;
  boxH: number;
}) {
  const fullW = badgeConfig.width * SCALE;
  const fullH = badgeConfig.height * SCALE;
  const scale = Math.min(boxW / fullW, boxH / fullH);
  return (
    <div
      className="flex items-center justify-center rounded bg-slate-100/80 overflow-hidden shrink-0"
      style={{ width: `${boxW + 8}px`, height: `${boxH + 8}px` }}
    >
      <div
        className="shadow-xs ring-1 ring-slate-900/10 bg-white overflow-hidden"
        style={{ width: `${fullW * scale}px`, height: `${fullH * scale}px` }}
      >
        <div
          style={{
            transform: `scale(${scale})`,
            transformOrigin: 'top left',
            pointerEvents: 'none',
          }}
        >
          <BadgeSurface
            badgeConfig={badgeConfig}
            data={data}
            missingFieldMode="bracket"
          />
        </div>
      </div>
    </div>
  );
}

const PREVIEW_LIMIT = 200;

const SAMPLE_COLUMNS = ['姓名', '單位', '職稱', '編號'];
const SAMPLE_ROWS: Record<string, string>[] = [
  { 姓名: '王小明', 單位: '產品研發部', 職稱: '資深工程師', 編號: '001' },
  { 姓名: '林美華', 單位: '品牌設計中心', 職稱: '設計總監', 編號: '002' },
  { 姓名: '陳志豪', 單位: '客戶成功部', 職稱: '專案經理', 編號: '003' },
  { 姓名: '張雅婷', 單位: '資料科學組', 職稱: '主任研究員', 編號: '004' },
  { 姓名: '黃建宏', 單位: '財務管理處', 職稱: '資深專員', 編號: '005' },
  { 姓名: '李思穎', 單位: '營運規劃部', 職稱: '副理', 編號: '006' },
];

function readWorkbookSheet(
  xlsx: typeof XLSXType,
  wb: XLSXType.WorkBook,
  sheetName: string,
  hasHeader: boolean,
): { columns: string[]; excelData: Record<string, string>[] } {
  const ws = wb.Sheets[sheetName];
  if (!ws) {
    throw new Error(`找不到工作表「${sheetName}」`);
  }
  const rawRows = xlsx.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: false,
    defval: '',
  });
  return parseSheetRows(rawRows, hasHeader);
}

export default function Step1({ state, updateState }: Props) {
  const hasExistingDesign =
    state.badgeConfig.elements.length > 0 || state.badgeConfig.backgroundImage !== null;
  const [hasHeader, setHasHeader] = useState(true);
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateSelection>(
    hasExistingDesign ? 'saved' : 'blank',
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [fileName, setFileName] = useState<string | null>(null);
  const [workbook, setWorkbook] = useState<XLSXType.WorkBook | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const xlsxRef = useRef<typeof XLSXType | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const hasData = state.excelData.length > 0;

  const templatePreviews = useMemo(
    () =>
      STARTER_TEMPLATES.map((meta) => ({
        meta,
        config: buildStarterTemplate(meta.id, [], DEFAULT_TEMPLATE_COLOR),
      })),
    [],
  );

  const applyParsedSheet = (
    xlsx: typeof XLSXType,
    wb: XLSXType.WorkBook,
    sheetName: string,
    headerFlag: boolean,
  ) => {
    const { columns, excelData } = readWorkbookSheet(xlsx, wb, sheetName, headerFlag);
    if (headerFlag && excelData.length === 0) {
      setError('此工作表只有標題列，沒有有效資料列（若無標題列請取消勾選「第一列為標題列」）。');
    }
    const allIndices = excelData.map((_, i) => i);
    setSearchQuery('');
    updateState({
      columns,
      excelData,
      selectedRowIndices: allIndices,
    });
  };

  const processFile = async (file: File) => {
    setLoading(true);
    setError(null);
    try {
      const xlsx = xlsxRef.current ?? (await import('xlsx'));
      xlsxRef.current = xlsx;
      const lowerName = file.name.toLowerCase();
      const buffer = await file.arrayBuffer();
      let wb: XLSXType.WorkBook;
      if (lowerName.endsWith('.csv')) {
        // CSV 支援 UTF-8 BOM 移除與 Big5 回退，並以 raw: true 讀取字串保留前導零與日期
        const text = decodeCsvBuffer(buffer);
        wb = xlsx.read(text, { type: 'string', raw: true });
      } else {
        wb = xlsx.read(buffer, { type: 'array' });
      }

      if (wb.SheetNames.length === 0) {
        throw new Error('檔案中找不到任何工作表');
      }

      const firstSheet = wb.SheetNames[0];
      setFileName(file.name);
      setWorkbook(wb);
      setSelectedSheet(firstSheet);
      applyParsedSheet(xlsx, wb, firstSheet, hasHeader);
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析 Excel 檔案時發生錯誤');
    } finally {
      setLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await processFile(file);
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processFile(file);
  };

  const handleLoadSample = () => {
    setError(null);
    setWorkbook(null);
    setSelectedSheet('');
    setFileName('範例名單（6 筆）');
    setSearchQuery('');
    updateState({
      columns: SAMPLE_COLUMNS,
      excelData: SAMPLE_ROWS,
      selectedRowIndices: SAMPLE_ROWS.map((_, i) => i),
    });
  };

  const handleSheetChange = (sheetName: string) => {
    setSelectedSheet(sheetName);
    if (!workbook || !xlsxRef.current) return;
    setError(null);
    try {
      applyParsedSheet(xlsxRef.current, workbook, sheetName, hasHeader);
    } catch (err) {
      setError(err instanceof Error ? err.message : '切換工作表時發生錯誤');
    }
  };

  const handleHeaderToggle = (checked: boolean) => {
    setHasHeader(checked);
    if (!workbook || !selectedSheet || !xlsxRef.current) return;
    setError(null);
    try {
      applyParsedSheet(xlsxRef.current, workbook, selectedSheet, checked);
    } catch (err) {
      setError(err instanceof Error ? err.message : '重新解析標題列時發生錯誤');
    }
  };

  const selectedSet = useMemo(
    () => new Set(state.selectedRowIndices),
    [state.selectedRowIndices],
  );

  // 依關鍵字篩選顯示列，保留原始資料索引以便正確勾選補印
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const mapped = state.excelData.map((row, idx) => ({ row, idx }));
    if (!q) return mapped;
    return mapped.filter(({ row }) =>
      state.columns.some((col) => (row[col] ?? '').toLowerCase().includes(q)),
    );
  }, [state.excelData, state.columns, searchQuery]);

  const visibleRows = filteredRows.slice(0, PREVIEW_LIMIT);
  const allFilteredSelected =
    filteredRows.length > 0 && filteredRows.every(({ idx }) => selectedSet.has(idx));
  const someFilteredSelected =
    filteredRows.some(({ idx }) => selectedSet.has(idx)) && !allFilteredSelected;

  const toggleRow = (index: number) => {
    updateState((prev) => {
      const next = new Set(prev.selectedRowIndices);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return { selectedRowIndices: Array.from(next).sort((a, b) => a - b) };
    });
  };

  const toggleAllFiltered = () => {
    updateState((prev) => {
      const next = new Set(prev.selectedRowIndices);
      if (allFilteredSelected) {
        for (const { idx } of filteredRows) next.delete(idx);
      } else {
        for (const { idx } of filteredRows) next.add(idx);
      }
      return { selectedRowIndices: Array.from(next).sort((a, b) => a - b) };
    });
  };

  const missingColumns = useMemo(() => {
    if (state.columns.length === 0) return [];
    const colSet = new Set(state.columns);
    const missing = new Set<string>();
    for (const el of state.badgeConfig.elements) {
      if (el.type === 'data' && !colSet.has(el.content)) {
        missing.add(el.content);
      }
    }
    return Array.from(missing);
  }, [state.badgeConfig.elements, state.columns]);

  const handleProceed = () => {
    if (selectedTemplate === 'saved') {
      updateState({ step: 2 });
    } else if (selectedTemplate === 'blank') {
      updateState({ badgeConfig: INITIAL_BADGE_CONFIG, step: 2 });
    } else {
      updateState({
        badgeConfig: buildStarterTemplate(
          selectedTemplate,
          state.columns,
          DEFAULT_TEMPLATE_COLOR,
        ),
        step: 2,
      });
    }
  };

  const renderTemplatePicker = (compact: boolean) => {
    const boxW = compact ? 68 : 96;
    const boxH = compact ? 44 : 60;
    const cardBase = (active: boolean) =>
      `group flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors cursor-pointer text-center shrink-0 ${
        active
          ? 'border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500'
          : 'border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50'
      }`;

    return (
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-slate-700 tracking-wide">
            選擇模板
          </h3>
          <span className="text-[11px] text-slate-400">
            按「{hasData ? '下一步' : '進入設計'}」後依名單欄位自動套用
          </span>
        </div>
        <div
          role="radiogroup"
          aria-label="選擇模板"
          className={
            compact
              ? 'flex gap-2 overflow-x-auto thin-scroll pb-1'
              : 'grid grid-cols-2 sm:grid-cols-4 gap-2.5'
          }
        >
          {hasExistingDesign && (
            <button
              type="button"
              role="radio"
              aria-checked={selectedTemplate === 'saved'}
              onClick={() => setSelectedTemplate('saved')}
              className={cardBase(selectedTemplate === 'saved')}
            >
              <TemplateThumb
                badgeConfig={state.badgeConfig}
                data={state.excelData[0] ?? null}
                boxW={boxW}
                boxH={boxH}
              />
              <div className="min-w-0 w-full">
                <div className="text-[11px] font-semibold text-slate-800 truncate">
                  繼續上次設計
                </div>
                <div className="text-[10px] text-slate-400 tabular-nums">
                  {state.badgeConfig.width}×{state.badgeConfig.height} mm
                </div>
              </div>
            </button>
          )}

          <button
            type="button"
            role="radio"
            aria-checked={selectedTemplate === 'blank'}
            onClick={() => setSelectedTemplate('blank')}
            className={cardBase(selectedTemplate === 'blank')}
          >
            <div
              className="flex items-center justify-center rounded bg-slate-100/80 shrink-0"
              style={{ width: `${boxW + 8}px`, height: `${boxH + 8}px` }}
            >
              <div
                className="bg-white border border-dashed border-slate-300 rounded-[2px] flex items-center justify-center text-[10px] text-slate-400"
                style={{ width: `${boxW}px`, height: `${boxH}px` }}
              >
                空白
              </div>
            </div>
            <div className="min-w-0 w-full">
              <div className="text-[11px] font-semibold text-slate-800 truncate">
                空白
              </div>
              <div className="text-[10px] text-slate-400 tabular-nums">
                90×54 mm
              </div>
            </div>
          </button>

          {templatePreviews.map(({ meta, config }) => (
            <button
              key={meta.id}
              type="button"
              role="radio"
              aria-checked={selectedTemplate === meta.id}
              onClick={() => setSelectedTemplate(meta.id)}
              className={cardBase(selectedTemplate === meta.id)}
            >
              <TemplateThumb
                badgeConfig={config}
                data={null}
                boxW={boxW}
                boxH={boxH}
              />
              <div className="min-w-0 w-full">
                <div className="text-[11px] font-semibold text-slate-800 truncate">
                  {meta.label}
                </div>
                <div className="text-[10px] text-slate-400 tabular-nums">
                  {meta.sizeLabel}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>
    );
  };

  const hiddenFileInput = (
    <input
      ref={fileInputRef}
      type="file"
      accept=".xlsx,.xls,.csv"
      onChange={handleFileUpload}
      className="hidden"
      disabled={loading}
      aria-label="上傳 Excel 或 CSV 檔案"
    />
  );

  return (
    <div className="flex-1 min-h-0 overflow-y-auto thin-scroll p-4 lg:p-6 bg-slate-50 flex flex-col">
      {hiddenFileInput}

      {!hasData ? (
        /* 空狀態：聚焦上傳、模板選擇、隱私說明與快速體驗 */
        <div className="flex-1 flex items-center justify-center py-4">
          <div className="max-w-3xl w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-6 sm:p-8 space-y-5">
            <div className="space-y-1">
              <h2 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                匯入名牌資料
              </h2>
              <p className="text-sm text-slate-500">
                上傳 .xlsx、.xls 或 .csv 名單，系統會自動保留前導零與日期文字。
              </p>
            </div>

            <div
              role="button"
              tabIndex={0}
              onClick={() => fileInputRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  fileInputRef.current?.click();
                }
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragging(true);
              }}
              onDragLeave={() => setIsDragging(false)}
              onDrop={handleDrop}
              className={`border-2 border-dashed rounded-xl px-6 py-10 text-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                isDragging
                  ? 'border-indigo-500 bg-indigo-50'
                  : 'border-slate-300 hover:border-indigo-400 hover:bg-slate-50'
              }`}
            >
              <UploadCloud
                className={`mx-auto h-10 w-10 mb-3 transition-colors ${
                  isDragging ? 'text-indigo-600' : 'text-slate-400'
                }`}
              />
              <p className="text-base font-semibold text-slate-800">
                {loading ? '正在解析檔案…' : '點擊選擇或拖曳檔案至此'}
              </p>
              <p className="text-xs text-slate-500 mt-1">
                支援多工作表切換、UTF-8 BOM 與 Big5 編碼 CSV
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hasHeader}
                  onChange={(e) => handleHeaderToggle(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
                <span>第一列為標題列</span>
              </label>

              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:text-indigo-800 hover:bg-indigo-50 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <Sparkles size={14} />
                <span>載入範例名單試用</span>
              </button>
            </div>

            <div className="pt-2 border-t border-slate-100">
              {renderTemplatePicker(false)}
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 text-red-700 bg-red-50 border border-red-200 p-3 rounded-lg text-sm"
              >
                <AlertCircle size={17} className="shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex items-start gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200/80 rounded-lg px-3 py-2.5">
              <ShieldCheck size={15} className="text-indigo-600 shrink-0 mt-0.5" />
              <span>所有名單僅在瀏覽器本機解析與輸出，不會上傳伺服器，也不會存入瀏覽器暫存。</span>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={handleProceed}
                className="w-full sm:w-auto px-4 py-2.5 text-sm font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
              >
                {selectedTemplate === 'saved'
                  ? '繼續上次設計'
                  : selectedTemplate === 'blank'
                    ? '略過匯入，以空白開始'
                    : '略過匯入，套用模板設計'}
              </button>

              <button
                type="button"
                disabled
                className="w-full sm:w-auto px-5 py-2.5 text-sm font-semibold rounded-lg bg-slate-100 text-slate-400 cursor-not-allowed flex items-center justify-center gap-2"
              >
                <span>下一步：設計名牌</span>
                <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* 已載入狀態：收合檔案列，將主要視覺空間交給資料表格與勾選操作 */
        <div className="max-w-5xl w-full mx-auto flex-1 min-h-0 flex flex-col gap-3">
          {/* 緊湊檔案工具列 */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs px-4 py-3 flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-9 h-9 rounded-lg bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                <FileSpreadsheet size={20} />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-slate-900 truncate">
                  {fileName ?? '已匯入名單'}
                </p>
                <p className="text-xs text-slate-500 tabular-nums">
                  共 {state.excelData.length} 筆 · {state.columns.length} 欄 · 本機處理不上傳
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {workbook && workbook.SheetNames.length > 1 && (
                <select
                  id="sheet-select"
                  aria-label="選擇工作表"
                  value={selectedSheet}
                  onChange={(e) => handleSheetChange(e.target.value)}
                  className="h-9 border border-slate-300 rounded-lg px-2.5 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                >
                  {workbook.SheetNames.map((name) => (
                    <option key={name} value={name}>
                      工作表：{name}
                    </option>
                  ))}
                </select>
              )}

              {workbook && (
                <label className="h-9 flex items-center gap-1.5 px-3 border border-slate-200 rounded-lg cursor-pointer hover:bg-slate-50 text-xs text-slate-700 select-none">
                  <input
                    type="checkbox"
                    checked={hasHeader}
                    onChange={(e) => handleHeaderToggle(e.target.checked)}
                    className="w-3.5 h-3.5 accent-indigo-600 rounded"
                  />
                  <span>首列標題</span>
                </label>
              )}

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={loading}
                className="h-9 inline-flex items-center gap-1.5 px-3 text-xs font-medium border border-slate-300 rounded-lg bg-white hover:bg-slate-50 text-slate-700 cursor-pointer transition-colors"
              >
                <RefreshCw size={13} />
                <span>{loading ? '解析中…' : '更換檔案'}</span>
              </button>
            </div>
          </div>

          <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 shrink-0">
            {renderTemplatePicker(true)}
          </div>

          {error && (
            <div role="alert" className="flex items-center gap-2 text-red-700 bg-red-50 border border-red-200 px-3.5 py-2.5 rounded-lg text-sm shrink-0">
              <AlertCircle size={17} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {missingColumns.length > 0 && selectedTemplate === 'saved' && (
            <div role="alert" className="flex items-start gap-2 text-amber-800 bg-amber-50 border border-amber-200 px-3.5 py-2.5 rounded-lg text-xs sm:text-sm shrink-0">
              <AlertTriangle size={17} className="shrink-0 mt-0.5" />
              <span>
                現有設計引用了新名單中不存在的欄位：
                <strong>{missingColumns.join('、')}</strong>，請於下一步重新指定。
              </span>
            </div>
          )}

          {/* 資料預覽卡片：佔滿剩餘高度 */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-xs flex-1 min-h-[260px] flex flex-col overflow-hidden">
            <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 bg-slate-50/70 shrink-0">
              <div className="relative flex-1 min-w-[180px] max-w-xs">
                <Search
                  size={15}
                  className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜尋姓名或欄位以勾選補印…"
                  aria-label="搜尋名單"
                  className="w-full h-8 pl-8 pr-2.5 text-xs border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                />
              </div>

              <div className="text-xs text-slate-600 tabular-nums">
                已勾選 <strong className="text-indigo-700">{state.selectedRowIndices.length}</strong> /{' '}
                {state.excelData.length} 筆
                {searchQuery.trim() && `（篩選顯示 ${filteredRows.length} 筆）`}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-auto thin-scroll">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                  <tr>
                    <th className="px-3 py-2 w-10 text-center">
                      <input
                        type="checkbox"
                        checked={allFilteredSelected}
                        ref={(el) => {
                          if (el) el.indeterminate = someFilteredSelected;
                        }}
                        onChange={toggleAllFiltered}
                        aria-label="全選或取消全選目前顯示列"
                        className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                      />
                    </th>
                    <th className="px-2.5 py-2 w-12 text-xs font-semibold text-slate-500">#</th>
                    {state.columns.map((col) => (
                      <th
                        key={col}
                        className="px-3 py-2 text-xs font-semibold text-slate-600 whitespace-nowrap"
                      >
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {visibleRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={state.columns.length + 2}
                        className="px-4 py-8 text-center text-sm text-slate-500"
                      >
                        找不到符合「{searchQuery}」的資料。
                      </td>
                    </tr>
                  ) : (
                    visibleRows.map(({ row, idx }) => {
                      const checked = selectedSet.has(idx);
                      return (
                        <tr
                          key={idx}
                          onClick={() => toggleRow(idx)}
                          className={`cursor-pointer transition-colors ${
                            checked
                              ? 'hover:bg-indigo-50/40 text-slate-800'
                              : 'bg-slate-50/60 text-slate-400 hover:bg-slate-100/60'
                          }`}
                        >
                          <td
                            className="px-3 py-2 text-center"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleRow(idx)}
                              aria-label={`選取第 ${idx + 1} 筆資料`}
                              className="w-4 h-4 accent-indigo-600 rounded cursor-pointer"
                            />
                          </td>
                          <td className="px-2.5 py-2 text-xs text-slate-400 tabular-nums">
                            {idx + 1}
                          </td>
                          {state.columns.map((col) => (
                            <td
                              key={col}
                              className="px-3 py-2 whitespace-nowrap max-w-[220px] truncate"
                            >
                              {row[col]}
                            </td>
                          ))}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            {filteredRows.length > PREVIEW_LIMIT && (
              <div className="px-4 py-1.5 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-100 shrink-0">
                表格僅顯示前 {PREVIEW_LIMIT} 筆，實際輸出會包含所有已勾選資料列。
              </div>
            )}
          </div>

          {/* 底部主操作列 */}
          <div className="flex items-center justify-end gap-3 shrink-0 pt-1">
            <button
              type="button"
              onClick={handleProceed}
              className="w-full sm:w-auto px-6 py-2.5 text-sm font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white shadow-sm transition-colors flex items-center justify-center gap-2 cursor-pointer"
            >
              <span>下一步：設計名牌（已選 {state.selectedRowIndices.length} 筆）</span>
              <ArrowRight size={16} />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
