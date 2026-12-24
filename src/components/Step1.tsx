import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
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
  X,
  Check,
  Heading,
  ChevronLeft,
  ChevronRight,
  Plus,
  Pencil,
  Trash2,
} from 'lucide-react';
import type { AppState, BadgeConfig, CatalogTemplate } from '../types.ts';
import type { UpdateStateFn } from '../App.tsx';
import BadgeSurface from './BadgeSurface.tsx';
import {
  BADGE_PRESETS,
  INITIAL_BADGE_CONFIG,
  SCALE,
  decodeCsvBuffer,
  parseSheetRows,
} from '../utils/badge.ts';
import { applyTemplateWithColumns, formatBadgeSizeKey } from '../utils/catalog.ts';

interface Props {
  state: AppState;
  updateState: UpdateStateFn;
  templates: CatalogTemplate[];
  templatesLoading?: boolean;
  isAdminMode?: boolean;
  onAdminNewTemplate?: (size?: { width: number; height: number }) => void;
  onAdminEditTemplate?: (tpl: CatalogTemplate) => void;
  onAdminDeleteTemplate?: (id: string) => void;
  onAdminMoveTemplate?: (id: string, dir: -1 | 1) => void;
  onClearEditingTarget?: () => void;
  proceedHandlerRef?: React.MutableRefObject<((targetStep: 2 | 3) => boolean) | null>;
}

type TemplateSelection = 'saved' | 'blank' | string;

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

const TemplateThumb = React.memo(function TemplateThumb({
  badgeConfig,
  data,
}: {
  badgeConfig: BadgeConfig;
  data: Record<string, string> | null;
}) {
  const boxW = 92;
  const boxH = 56;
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
          <BadgeSurface badgeConfig={badgeConfig} data={data} missingFieldMode="bracket" />
        </div>
      </div>
    </div>
  );
});

function readWorkbookRawRows(
  xlsx: typeof XLSXType,
  wb: XLSXType.WorkBook,
  sheetName: string,
): string[][] {
  const ws = wb.Sheets[sheetName];
  if (!ws) {
    throw new Error(`找不到工作表「${sheetName}」`);
  }
  const rawRows = xlsx.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: false,
    defval: '',
  });
  const nonEmpty = rawRows
    .map((row) => (Array.isArray(row) ? row.map((cell) => (cell == null ? '' : String(cell))) : []))
    .filter((row) => row.some((cell) => cell.trim() !== ''));
  if (nonEmpty.length === 0) {
    throw new Error('工作表沒有有效資料');
  }
  return nonEmpty;
}

export default function Step1({
  state,
  updateState,
  templates,
  templatesLoading = false,
  isAdminMode = false,
  onAdminNewTemplate,
  onAdminEditTemplate,
  onAdminDeleteTemplate,
  onAdminMoveTemplate,
  onClearEditingTarget,
  proceedHandlerRef,
}: Props) {
  const hasExistingDesign =
    state.badgeConfig.elements.length > 0 || state.badgeConfig.backgroundImage !== null;
  const [hasHeader, setHasHeader] = useState(true);
  const [headerRowIndex, setHeaderRowIndex] = useState<number | null>(0);
  const [sheetRows, setSheetRows] = useState<string[][]>([]);
  const [selectedTemplate, setSelectedTemplate] = useState<TemplateSelection>(
    hasExistingDesign ? 'saved' : 'blank',
  );
  const [selectedSizeKey, setSelectedSizeKey] = useState<string>(() =>
    formatBadgeSizeKey(BADGE_PRESETS[0].width, BADGE_PRESETS[0].height),
  );
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [fileName, setFileName] = useState<string | null>(null);
  const [workbook, setWorkbook] = useState<XLSXType.WorkBook | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [scrollState, setScrollState] = useState({ left: false, right: false });
  const [colToast, setColToast] = useState<string | null>(null);

  const xlsxRef = useRef<typeof XLSXType | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const templateRowRef = useRef<HTMLDivElement>(null);
  const toastTimerRef = useRef<number | null>(null);
  const parseSeqRef = useRef(0);
  const prevStepRef = useRef(state.step);

  // 常駐掛載下，從步驟 2/3 返回步驟 1 且已有設計時切回「繼續上次設計」，避免下一步誤覆蓋
  useEffect(() => {
    if (prevStepRef.current !== 1 && state.step === 1 && hasExistingDesign) {
      setSelectedTemplate('saved');
    }
    prevStepRef.current = state.step;
  }, [state.step, hasExistingDesign]);

  const clearColToast = useCallback(() => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
      toastTimerRef.current = null;
    }
    setColToast(null);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const showColToast = (msg: string) => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    setColToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      setColToast(null);
      toastTimerRef.current = null;
    }, 2200);
  };

  const sizeOptions = useMemo(() => {
    const options: { key: string; label: string; width: number; height: number }[] =
      BADGE_PRESETS.map((p) => ({
        key: formatBadgeSizeKey(p.width, p.height),
        label: p.label,
        width: p.width,
        height: p.height,
      }));
    const seen = new Set(options.map((o) => o.key));
    for (const tpl of templates) {
      const key = formatBadgeSizeKey(tpl.badgeConfig.width, tpl.badgeConfig.height);
      if (!seen.has(key)) {
        seen.add(key);
        options.push({
          key,
          label: `自訂 (${key})`,
          width: tpl.badgeConfig.width,
          height: tpl.badgeConfig.height,
        });
      }
    }
    return options;
  }, [templates]);

  const activeSizeOption = useMemo(
    () => sizeOptions.find((o) => o.key === selectedSizeKey) ?? sizeOptions[0],
    [sizeOptions, selectedSizeKey],
  );

  const filteredTemplates = useMemo(
    () =>
      templates.filter(
        (t) =>
          formatBadgeSizeKey(t.badgeConfig.width, t.badgeConfig.height) === activeSizeOption.key,
      ),
    [templates, activeSizeOption.key],
  );

  const handleSizeFilterChange = (nextKey: string) => {
    setSelectedSizeKey(nextKey);
    if (selectedTemplate !== 'saved' && selectedTemplate !== 'blank') {
      const current = templates.find((t) => t.id === selectedTemplate);
      if (
        !current ||
        formatBadgeSizeKey(current.badgeConfig.width, current.badgeConfig.height) !== nextKey
      ) {
        setSelectedTemplate('blank');
      }
    }
    templateRowRef.current?.scrollTo({ left: 0 });
  };

  // 目錄重新載入或切換尺寸後，若目前選取的模板不在可見清單內，自動回退至空白
  useEffect(() => {
    if (templatesLoading || selectedTemplate === 'blank') return;
    if (selectedTemplate === 'saved') {
      if (!hasExistingDesign) setSelectedTemplate('blank');
      return;
    }
    if (!filteredTemplates.some((t) => t.id === selectedTemplate)) {
      setSelectedTemplate('blank');
    }
  }, [filteredTemplates, templatesLoading, selectedTemplate, hasExistingDesign]);

  const excludedSet = useMemo(
    () => new Set(state.excludedColumns),
    [state.excludedColumns],
  );
  const activeColumns = useMemo(
    () => state.columns.filter((col) => !excludedSet.has(col)),
    [state.columns, excludedSet],
  );
  // 「繼續上次設計」縮圖預覽改取首筆已勾選列，並排除停用欄位避免顯示已停用個資
  const previewRow = useMemo(() => {
    const first =
      state.selectedRowIndices.length > 0 ? state.excelData[state.selectedRowIndices[0]] : null;
    if (!first) return null;
    if (excludedSet.size === 0) return first;
    const filtered: Record<string, string> = {};
    for (const col of activeColumns) {
      filtered[col] = first[col] ?? '';
    }
    return filtered;
  }, [state.excelData, state.selectedRowIndices, activeColumns, excludedSet]);

  const toggleColumn = (col: string) => {
    const isExcluded = excludedSet.has(col);
    updateState((prev) => ({
      excludedColumns: isExcluded
        ? prev.excludedColumns.filter((c) => c !== col)
        : [...prev.excludedColumns, col],
    }));
    showColToast(isExcluded ? `已加入「${col}」欄位` : `已移除「${col}」欄位`);
  };

  const hasData = state.excelData.length > 0;

  const syncScrollState = useCallback(() => {
    const el = templateRowRef.current;
    if (!el) return;
    setScrollState({
      left: el.scrollLeft > 2,
      right: el.scrollLeft + el.clientWidth < el.scrollWidth - 2,
    });
  }, []);

  useEffect(() => {
    syncScrollState();
    const el = templateRowRef.current;
    if (!el) return;
    const ro = new ResizeObserver(syncScrollState);
    ro.observe(el);
    return () => ro.disconnect();
  }, [syncScrollState, hasExistingDesign, filteredTemplates.length, activeSizeOption.key, templatesLoading]);

  const scrollTemplates = (dir: -1 | 1) => {
    templateRowRef.current?.scrollBy({ left: dir * 280, behavior: 'smooth' });
  };

  const commitParsedSheet = (
    rows: string[][],
    nextHeaderIdx: number | null,
    preserveSelection: boolean,
    columns: string[],
    excelData: Record<string, string>[],
  ) => {
    const prevHeaderIdx = headerRowIndex;
    const hasRows = excelData.length > 0;

    let nextSelected: number[];
    if (preserveSelection) {
      const oldDataRowIndices = rows.map((_, i) => i).filter((i) => i !== prevHeaderIdx);
      const selectedSheetRows = new Set(
        state.selectedRowIndices
          .map((dIdx) => oldDataRowIndices[dIdx])
          .filter((v): v is number => v !== undefined),
      );
      const newDataRowIndices = rows.map((_, i) => i).filter((i) => i !== nextHeaderIdx);
      nextSelected = newDataRowIndices
        .map((sIdx, dIdx) =>
          selectedSheetRows.has(sIdx) || (nextHeaderIdx === null && sIdx === prevHeaderIdx)
            ? dIdx
            : -1,
        )
        .filter((v) => v >= 0);
    } else {
      nextSelected = excelData.map((_, i) => i);
    }

    setSheetRows(rows);
    setHeaderRowIndex(nextHeaderIdx);
    setHasHeader(nextHeaderIdx !== null);
    setSearchQuery('');
    setError(
      nextHeaderIdx !== null && !hasRows
        ? '此工作表只有標題列，沒有有效資料列（若無標題列請取消勾選「包含標題列」）。'
        : null,
    );
    updateState({
      // 無資料列時同步清空 columns，避免殘留欄位汙染「略過匯入」
      columns: hasRows ? columns : [],
      excludedColumns: [],
      excelData,
      selectedRowIndices: nextSelected,
    });
  };

  const applySheetWithHeader = (
    rows: string[][],
    nextHeaderIdx: number | null,
    preserveSelection: boolean,
  ) => {
    const { columns, excelData } = parseSheetRows(
      rows,
      nextHeaderIdx !== null,
      nextHeaderIdx ?? 0,
    );
    commitParsedSheet(rows, nextHeaderIdx, preserveSelection, columns, excelData);
  };

  const handleSetHeaderRow = (dataIdx: number) => {
    if (sheetRows.length === 0) return;
    const dataToSheetIdx = sheetRows
      .map((_, i) => i)
      .filter((i) => i !== headerRowIndex);
    const targetSheetIdx = dataToSheetIdx[dataIdx];
    if (targetSheetIdx === undefined) return;
    applySheetWithHeader(sheetRows, targetSheetIdx, true);
    showColToast(`已將第 ${targetSheetIdx + 1} 列設為標題列（可自行取消勾選其他列）`);
  };

  const prefetchXlsx = useCallback(() => {
    if (xlsxRef.current) return;
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;
    void import('xlsx').then((mod) => {
      xlsxRef.current = mod;
    });
  }, []);

  const processFile = async (file: File) => {
    const seq = ++parseSeqRef.current;
    setLoading(true);
    setError(null);
    try {
      const xlsx = xlsxRef.current ?? (await import('xlsx'));
      if (seq !== parseSeqRef.current) return;
      xlsxRef.current = xlsx;
      const lowerName = file.name.toLowerCase();
      const buffer = await file.arrayBuffer();
      if (seq !== parseSeqRef.current) return;
      let wb: XLSXType.WorkBook;
      if (lowerName.endsWith('.csv')) {
        // CSV 支援 UTF-16LE/BE、UTF-8 BOM 移除與 Big5 回退，並以 raw: true 保留前導零與日期
        const text = decodeCsvBuffer(buffer);
        wb = xlsx.read(text, { type: 'string', raw: true });
      } else {
        wb = xlsx.read(buffer, { type: 'array' });
      }

      if (wb.SheetNames.length === 0) {
        throw new Error('檔案中找不到任何工作表');
      }

      // 先完成工作表讀取與解析驗證，成功後才原子更新檔名、工作表與名單狀態
      let targetSheet = wb.SheetNames[0];
      let rows: string[][];
      let autoSwitched = false;
      try {
        rows = readWorkbookRawRows(xlsx, wb, targetSheet);
      } catch (firstErr) {
        if (wb.SheetNames.length <= 1) throw firstErr;
        let foundSheet: string | null = null;
        let foundRows: string[][] | null = null;
        for (const name of wb.SheetNames.slice(1)) {
          try {
            foundRows = readWorkbookRawRows(xlsx, wb, name);
            foundSheet = name;
            break;
          } catch {
            // 繼續搜尋下一個非空工作表
          }
        }
        if (!foundSheet || !foundRows) throw firstErr;
        targetSheet = foundSheet;
        rows = foundRows;
        autoSwitched = true;
      }

      const nextHeaderIdx = hasHeader ? 0 : null;
      const { columns, excelData } = parseSheetRows(rows, nextHeaderIdx !== null, nextHeaderIdx ?? 0);

      clearColToast();
      setFileName(file.name);
      setWorkbook(wb);
      setSelectedSheet(targetSheet);
      commitParsedSheet(rows, nextHeaderIdx, false, columns, excelData);
      if (autoSwitched) {
        showColToast(`工作表「${wb.SheetNames[0]}」為空，已自動切換至「${targetSheet}」`);
      }
    } catch (err) {
      if (seq !== parseSeqRef.current) return;
      setError(err instanceof Error ? err.message : '解析 Excel 檔案時發生錯誤');
    } finally {
      if (seq === parseSeqRef.current) setLoading(false);
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await processFile(file);
  };

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!isDragging) setIsDragging(true);
  };

  const handleDragLeave = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node)) {
      setIsDragging(false);
    }
  };

  const handleDrop = async (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await processFile(file);
  };

  const handleClearData = () => {
    parseSeqRef.current += 1;
    clearColToast();
    setLoading(false);
    setError(null);
    setFileName(null);
    setWorkbook(null);
    setSelectedSheet('');
    setSheetRows([]);
    setHeaderRowIndex(hasHeader ? 0 : null);
    setSearchQuery('');
    updateState({
      columns: [],
      excludedColumns: [],
      excelData: [],
      selectedRowIndices: [],
    });
  };

  const handleLoadSample = () => {
    parseSeqRef.current += 1;
    clearColToast();
    setLoading(false);
    setError(null);
    setWorkbook(null);
    setSelectedSheet('');
    setFileName('範例名單（6 筆）');
    setSearchQuery('');
    const rows = [
      SAMPLE_COLUMNS,
      ...SAMPLE_ROWS.map((r) => SAMPLE_COLUMNS.map((c) => r[c] ?? '')),
    ];
    applySheetWithHeader(rows, 0, false);
  };

  const handleSheetChange = (sheetName: string) => {
    if (!workbook || !xlsxRef.current) return;
    try {
      const rows = readWorkbookRawRows(xlsxRef.current, workbook, sheetName);
      const nextHeaderIdx = hasHeader ? 0 : null;
      const { columns, excelData } = parseSheetRows(rows, nextHeaderIdx !== null, nextHeaderIdx ?? 0);
      clearColToast();
      setSelectedSheet(sheetName);
      commitParsedSheet(rows, nextHeaderIdx, false, columns, excelData);
    } catch (err) {
      setError(err instanceof Error ? err.message : '切換工作表時發生錯誤');
    }
  };

  const handleHeaderToggle = (checked: boolean) => {
    setHasHeader(checked);
    if (sheetRows.length === 0) {
      setHeaderRowIndex(checked ? 0 : null);
      return;
    }
    setError(null);
    try {
      applySheetWithHeader(sheetRows, checked ? 0 : null, true);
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
      activeColumns.some((col) => (row[col] ?? '').toLowerCase().includes(q)),
    );
  }, [state.excelData, activeColumns, searchQuery]);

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
    const colSet = new Set(activeColumns);
    const missing = new Set<string>();
    for (const el of state.badgeConfig.elements) {
      if (el.type === 'data' && !colSet.has(el.content)) {
        missing.add(el.content);
      }
    }
    return Array.from(missing);
  }, [state.badgeConfig.elements, state.columns.length, activeColumns]);

  const handleProceed = useCallback(
    (targetStep: 2 | 3 = 2): boolean => {
      if (state.excelData.length > 0 && state.selectedRowIndices.length === 0) {
        setError('請至少勾選一筆要製作的名單，或清除名單改為略過匯入');
        return false;
      }
      setError(null);
      if (selectedTemplate === 'saved') {
        updateState({ step: targetStep });
      } else if (selectedTemplate === 'blank') {
        onClearEditingTarget?.();
        updateState({
          badgeConfig: {
            ...INITIAL_BADGE_CONFIG,
            width: activeSizeOption.width,
            height: activeSizeOption.height,
          },
          step: targetStep,
        });
      } else {
        onClearEditingTarget?.();
        const tpl = templates.find((t) => t.id === selectedTemplate);
        updateState({
          badgeConfig: tpl
            ? applyTemplateWithColumns(tpl, activeColumns)
            : {
                ...INITIAL_BADGE_CONFIG,
                width: activeSizeOption.width,
                height: activeSizeOption.height,
              },
          step: targetStep,
        });
      }
      return true;
    },
    [
      state.excelData.length,
      state.selectedRowIndices.length,
      selectedTemplate,
      updateState,
      onClearEditingTarget,
      templates,
      activeColumns,
      activeSizeOption.width,
      activeSizeOption.height,
    ],
  );

  // 註冊最新 handleProceed 供頂部步驟導覽直跳步驟 2/3 時共用相同防呆與套用邏輯
  useEffect(() => {
    if (!proceedHandlerRef) return;
    proceedHandlerRef.current = handleProceed;
    return () => {
      proceedHandlerRef.current = null;
    };
  }, [proceedHandlerRef, handleProceed]);

  const cardBase = (active: boolean) =>
    `flex flex-col items-center gap-1.5 rounded-xl border p-2 transition-colors cursor-pointer text-center shrink-0 w-[124px] ${
      active
        ? 'border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500'
        : 'border-slate-200 bg-white hover:border-indigo-300 hover:bg-slate-50'
    }`;

  return (
    <div className="flex-1 min-h-0 overflow-y-auto thin-scroll p-3 sm:p-4 bg-slate-50 flex flex-col">
      <input
        ref={fileInputRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        onChange={handleFileUpload}
        className="hidden"
        disabled={loading}
        aria-label="上傳 Excel 或 CSV 檔案"
      />

      <div className="flex-1 flex items-center justify-center">
        <div className="max-w-4xl w-full bg-white rounded-2xl border border-slate-200 shadow-sm p-4 sm:p-5 space-y-3 min-w-0">
          {/* 標題 */}
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-xl font-bold text-slate-900 tracking-tight">匯入名牌資料</h2>
            <p className="text-xs text-slate-500">
              支援 .xlsx、.xls、.csv（自動保留前導零與日期文字）
            </p>
          </div>

          {/* 主資料區：原地切換上傳虛線框 / 已匯入資料表格 */}
          <div
            onPointerEnter={prefetchXlsx}
            onDragEnter={prefetchXlsx}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
            className="relative"
          >
            {!hasData ? (
              <div className="space-y-2">
                {workbook && workbook.SheetNames.length > 1 && (
                  <div className="px-3 py-2 border border-slate-200 rounded-xl bg-slate-50/80 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileSpreadsheet size={16} className="text-indigo-600 shrink-0" />
                      <span className="text-xs font-semibold text-slate-900 truncate max-w-[180px] sm:max-w-[240px]">
                        {fileName ?? '已匯入檔案'}
                      </span>
                      <select
                        id="sheet-select"
                        aria-label="選擇工作表"
                        value={selectedSheet}
                        onChange={(e) => handleSheetChange(e.target.value)}
                        className="h-7 border border-slate-300 rounded-md px-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      >
                        {workbook.SheetNames.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={handleClearData}
                      title="清除檔案並重新上傳"
                      aria-label="清除名單"
                      className="w-7 h-7 rounded-md flex items-center justify-center text-red-600 bg-red-50 border border-red-200 hover:text-red-700 hover:bg-red-100 transition-colors cursor-pointer shrink-0"
                    >
                      <X size={16} strokeWidth={2.5} />
                    </button>
                  </div>
                )}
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
                  className={`h-[200px] sm:h-[224px] border-2 border-dashed rounded-xl px-6 flex flex-col items-center justify-center text-center transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                    isDragging
                      ? 'border-indigo-500 bg-indigo-50'
                      : 'border-slate-300 hover:border-indigo-400 hover:bg-slate-50'
                  }`}
                >
                  <UploadCloud
                    className={`h-10 w-10 mb-2.5 transition-colors ${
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
              </div>
            ) : (
              <div
                className={`h-[200px] sm:h-[224px] border rounded-xl flex flex-col overflow-hidden bg-white transition-colors ${
                  isDragging ? 'border-indigo-500 ring-2 ring-indigo-500/20' : 'border-slate-200'
                }`}
              >
                {/* 內部檔案工具列＋右上角清除 × */}
                <div className="px-3 py-2 border-b border-slate-200 bg-slate-50/80 flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <FileSpreadsheet size={16} className="text-indigo-600 shrink-0" />
                    <span className="text-xs font-semibold text-slate-900 truncate max-w-[180px] sm:max-w-[240px]">
                      {fileName ?? '已匯入名單'}
                    </span>
                    <span className="text-[11px] text-slate-500 tabular-nums shrink-0">
                      {state.excelData.length} 筆 ·{' '}
                      {state.excludedColumns.length > 0
                        ? `${activeColumns.length}/${state.columns.length} 欄`
                        : `${state.columns.length} 欄`}
                    </span>
                    {workbook && workbook.SheetNames.length > 1 && (
                      <select
                        id="sheet-select"
                        aria-label="選擇工作表"
                        value={selectedSheet}
                        onChange={(e) => handleSheetChange(e.target.value)}
                        className="h-7 border border-slate-300 rounded-md px-2 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      >
                        {workbook.SheetNames.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="flex items-center gap-2 ml-auto">
                    <div className="relative w-36 sm:w-44">
                      <Search
                        size={13}
                        className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none"
                      />
                      <input
                        type="search"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="搜尋勾選…"
                        aria-label="搜尋名單"
                        className="w-full h-7 pl-7 pr-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
                      />
                    </div>
                    <span className="text-[11px] text-slate-600 tabular-nums hidden sm:inline shrink-0">
                      已選 <strong className="text-indigo-700">{state.selectedRowIndices.length}</strong>/{state.excelData.length}
                    </span>
                    <button
                      type="button"
                      onClick={handleClearData}
                      title="清除名單並重新上傳"
                      aria-label="清除名單"
                      className="w-7 h-7 rounded-md flex items-center justify-center text-red-600 bg-red-50 border border-red-200 hover:text-red-700 hover:bg-red-100 transition-colors cursor-pointer shrink-0"
                    >
                      <X size={16} strokeWidth={2.5} />
                    </button>
                  </div>
                </div>

                {/* 內部資料表格 */}
                <div className="flex-1 min-h-0 overflow-auto thin-scroll">
                  <table className="w-full text-xs sm:text-sm text-left border-collapse">
                    <thead className="bg-slate-50 sticky top-0 z-10 border-b border-slate-200">
                      <tr>
                        <th className="px-3 py-1.5 w-9 text-center">
                          <input
                            type="checkbox"
                            checked={allFilteredSelected}
                            ref={(el) => {
                              if (el) el.indeterminate = someFilteredSelected;
                            }}
                            onChange={toggleAllFiltered}
                            aria-label="全選或取消全選目前顯示列"
                            className="w-3.5 h-3.5 accent-indigo-600 rounded cursor-pointer"
                          />
                        </th>
                        <th className="px-2 py-1.5 w-12 text-center text-xs font-semibold text-slate-500">#</th>
                        {state.columns.map((col) => {
                          const isExcluded = excludedSet.has(col);
                          return (
                            <th
                              key={col}
                              className={`group px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition-colors ${
                                isExcluded
                                  ? 'bg-slate-100 text-slate-400'
                                  : 'text-slate-600'
                              }`}
                            >
                              <div className="inline-flex items-center gap-1">
                                <span className={isExcluded ? 'line-through' : ''}>{col}</span>
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.currentTarget.blur();
                                    toggleColumn(col);
                                  }}
                                  title={isExcluded ? `加入「${col}」欄位` : `移除「${col}」欄位`}
                                  aria-label={isExcluded ? `加入「${col}」欄位` : `移除「${col}」欄位`}
                                  className={`p-0.5 rounded opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer ${
                                    isExcluded
                                      ? 'text-emerald-600 hover:text-emerald-700 hover:bg-emerald-100'
                                      : 'text-red-500 hover:text-red-700 hover:bg-red-100'
                                  }`}
                                >
                                  {isExcluded ? (
                                    <Check size={13} strokeWidth={2.5} />
                                  ) : (
                                    <X size={13} strokeWidth={2.5} />
                                  )}
                                </button>
                              </div>
                            </th>
                          );
                        })}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {visibleRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={state.columns.length + 2}
                            className="px-4 py-8 text-center text-xs text-slate-500"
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
                              className={`group cursor-pointer transition-colors ${
                                checked
                                  ? 'hover:bg-indigo-50/40 text-slate-800'
                                  : 'bg-slate-50/60 text-slate-400 hover:bg-slate-100/60'
                              }`}
                            >
                              <td
                                className="px-3 py-1.5 text-center"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleRow(idx)}
                                  aria-label={`選取第 ${idx + 1} 筆資料`}
                                  className="w-3.5 h-3.5 accent-indigo-600 rounded cursor-pointer"
                                />
                              </td>
                              <td
                                className="px-2 py-1.5 w-12 text-center relative"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <span
                                  className={`text-xs text-slate-400 tabular-nums transition-opacity ${
                                    sheetRows.length > 0
                                      ? 'group-hover:opacity-0 group-has-[button:focus-visible]:opacity-0'
                                      : ''
                                  }`}
                                >
                                  {idx + 1}
                                </span>
                                {sheetRows.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.currentTarget.blur();
                                      handleSetHeaderRow(idx);
                                    }}
                                    title="將此列設為標題列"
                                    aria-label={`將第 ${idx + 1} 列設為標題列`}
                                    className="absolute inset-0 m-auto w-7 h-6 rounded flex items-center justify-center text-indigo-600 hover:bg-indigo-100 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity cursor-pointer"
                                  >
                                    <Heading size={14} strokeWidth={2.2} />
                                  </button>
                                )}
                              </td>
                              {state.columns.map((col) => {
                                const isExcluded = excludedSet.has(col);
                                return (
                                  <td
                                    key={col}
                                    className={`px-3 py-1.5 whitespace-nowrap max-w-[200px] truncate transition-colors ${
                                      isExcluded ? 'bg-slate-100/80 text-slate-400' : ''
                                    }`}
                                  >
                                    {row[col]}
                                  </td>
                                );
                              })}
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>

                {filteredRows.length > PREVIEW_LIMIT && (
                  <div className="px-3 py-1 text-[11px] text-slate-500 bg-slate-50 border-t border-slate-100 shrink-0">
                    表格僅顯示前 {PREVIEW_LIMIT} 筆，實際輸出包含全部已勾選資料列。
                  </div>
                )}
              </div>
            )}

            {/* 拖曳覆蓋提示（已有資料時） */}
            {hasData && isDragging && (
              <div className="absolute inset-0 rounded-xl bg-indigo-50/90 border-2 border-dashed border-indigo-500 flex items-center justify-center pointer-events-none z-20">
                <p className="text-sm font-semibold text-indigo-700">放開檔案以更換名單</p>
              </div>
            )}

            {/* 欄位移除／加入短暫提示（浮動顯示，不影響版面高度） */}
            {colToast && (
              <div
                role="status"
                aria-live="polite"
                className="pointer-events-none absolute bottom-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-full bg-slate-900/90 text-white text-xs font-medium shadow-lg whitespace-nowrap"
              >
                {colToast}
              </div>
            )}
          </div>

          {/* 固定控制列 */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={hasHeader}
                  onChange={(e) => handleHeaderToggle(e.target.checked)}
                  className="w-4 h-4 accent-indigo-600 rounded"
                />
                <span>包含標題列</span>
              </label>
              {hasData && sheetRows.length > 0 && (
                <span className="text-[11px] text-slate-400">
                  {!hasHeader
                    ? '點擊列號可改設為標題'
                    : headerRowIndex !== null && headerRowIndex > 0
                      ? `目前第 ${headerRowIndex + 1} 列`
                      : '預設第一列，點擊列號可改設'}
                </span>
              )}
            </div>

            {!hasData ? (
              <button
                type="button"
                onClick={handleLoadSample}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-indigo-700 hover:text-indigo-800 hover:bg-indigo-50 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <Sparkles size={14} />
                <span>載入範例名單試用</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={loading}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700 hover:text-indigo-700 hover:bg-indigo-50 border border-slate-200 px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer"
              >
                <RefreshCw size={13} />
                <span>{loading ? '解析中…' : '更換檔案'}</span>
              </button>
            )}
          </div>

          {/* 模板選擇列（固定單列、可左右捲動） */}
          <div className="pt-2.5 border-t border-slate-100 space-y-2 min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <label
                  htmlFor="step1-template-size"
                  className="text-xs font-semibold text-slate-700 tracking-wide"
                >
                  選擇模板：
                </label>
                <select
                  id="step1-template-size"
                  value={activeSizeOption.key}
                  onChange={(e) => handleSizeFilterChange(e.target.value)}
                  className="h-7 rounded-md border border-slate-200 bg-white px-2 text-xs font-medium text-slate-700 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 cursor-pointer"
                >
                  {sizeOptions.map((opt) => (
                    <option key={opt.key} value={opt.key}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
              <span className="text-[11px] text-slate-400">
                {hasData ? '按「下一步」後依名單欄位自動套用' : '按「略過匯入」後依所選模板開始'}
              </span>
            </div>

            <div className="relative">
              {scrollState.left && (
                <button
                  type="button"
                  onClick={() => scrollTemplates(-1)}
                  aria-label="向左捲動模板"
                  className="hidden sm:flex absolute left-1 top-1/2 -translate-y-1/2 z-10 w-8 h-8 items-center justify-center rounded-full bg-white/95 border border-slate-200 shadow-md text-slate-700 hover:text-indigo-700 hover:border-indigo-300 cursor-pointer"
                >
                  <ChevronLeft size={16} />
                </button>
              )}

              <div
                ref={templateRowRef}
                onScroll={syncScrollState}
                role="radiogroup"
                aria-label="選擇模板"
                className="flex flex-nowrap gap-2.5 overflow-x-auto thin-scroll py-1 px-0.5 scroll-smooth"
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
                      data={previewRow}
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

                {(() => {
                  const blankScale = Math.min(
                    92 / (activeSizeOption.width * SCALE),
                    56 / (activeSizeOption.height * SCALE),
                  );
                  return (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selectedTemplate === 'blank'}
                      onClick={() => setSelectedTemplate('blank')}
                      className={cardBase(selectedTemplate === 'blank')}
                    >
                      <div className="flex items-center justify-center rounded bg-slate-100/80 shrink-0 w-[100px] h-[64px]">
                        <div
                          className="bg-white border border-dashed border-slate-300 rounded-[2px] flex items-center justify-center text-[10px] text-slate-400"
                          style={{
                            width: `${Math.round(activeSizeOption.width * SCALE * blankScale)}px`,
                            height: `${Math.round(activeSizeOption.height * SCALE * blankScale)}px`,
                          }}
                        >
                          空白
                        </div>
                      </div>
                      <div className="min-w-0 w-full">
                        <div className="text-[11px] font-semibold text-slate-800 truncate">空白</div>
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          {activeSizeOption.key} mm
                        </div>
                      </div>
                    </button>
                  );
                })()}

                {templatesLoading
                  ? Array.from({ length: 4 }, (_, i) => (
                      <div
                        key={`tpl-skeleton-${i}`}
                        aria-hidden="true"
                        className="shrink-0 w-[124px] rounded-xl border border-slate-200 bg-white p-2 flex flex-col items-center gap-1.5"
                      >
                        <div className="w-[100px] h-[64px] rounded bg-slate-100 animate-pulse" />
                        <div className="w-16 h-3 rounded bg-slate-100 animate-pulse" />
                        <div className="w-12 h-2.5 rounded bg-slate-100 animate-pulse" />
                      </div>
                    ))
                  : filteredTemplates.length === 0 && !isAdminMode
                    ? (
                      <div className="flex items-center px-3 text-xs text-slate-400 shrink-0">
                        此尺寸尚無範本，可直接以空白開始
                      </div>
                    )
                    : filteredTemplates.map((tpl, idx) => (
                  <div key={tpl.id} className="relative shrink-0 flex flex-col">
                    <button
                      type="button"
                      role="radio"
                      aria-checked={selectedTemplate === tpl.id}
                      onClick={() => setSelectedTemplate(tpl.id)}
                      className={cardBase(selectedTemplate === tpl.id)}
                    >
                      <TemplateThumb badgeConfig={tpl.badgeConfig} data={tpl.previewData} />
                      <div className="min-w-0 w-full">
                        <div className="text-[11px] font-semibold text-slate-800 truncate">
                          {tpl.label}
                        </div>
                        <div className="text-[10px] text-slate-400 tabular-nums">
                          {tpl.badgeConfig.width}×{tpl.badgeConfig.height} mm
                        </div>
                      </div>
                    </button>

                    {isAdminMode && (
                      <div className="mt-1 flex items-center justify-center gap-0.5 bg-amber-50 border border-amber-200 rounded-lg px-1 py-0.5">
                        <button
                          type="button"
                          onClick={() => onAdminEditTemplate?.(tpl)}
                          title={`編輯模板「${tpl.label}」`}
                          aria-label={`編輯模板「${tpl.label}」`}
                          className="p-1 rounded text-amber-800 hover:bg-amber-200/70 cursor-pointer"
                        >
                          <Pencil size={11} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => onAdminMoveTemplate?.(tpl.id, -1)}
                          title="向左移動"
                          aria-label={`左移「${tpl.label}」`}
                          className="p-1 rounded text-amber-800 hover:bg-amber-200/70 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                        >
                          <ChevronLeft size={11} />
                        </button>
                        <button
                          type="button"
                          disabled={idx === filteredTemplates.length - 1}
                          onClick={() => onAdminMoveTemplate?.(tpl.id, 1)}
                          title="向右移動"
                          aria-label={`右移「${tpl.label}」`}
                          className="p-1 rounded text-amber-800 hover:bg-amber-200/70 disabled:opacity-30 cursor-pointer disabled:cursor-default"
                        >
                          <ChevronRight size={11} />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(`確定要刪除模板「${tpl.label}」嗎？`)) {
                              if (selectedTemplate === tpl.id) setSelectedTemplate('blank');
                              onAdminDeleteTemplate?.(tpl.id);
                            }
                          }}
                          title={`刪除模板「${tpl.label}」`}
                          aria-label={`刪除模板「${tpl.label}」`}
                          className="p-1 rounded text-rose-600 hover:bg-rose-100 cursor-pointer"
                        >
                          <Trash2 size={11} />
                        </button>
                      </div>
                    )}
                  </div>
                ))}

                {isAdminMode && !templatesLoading && (
                  <button
                    type="button"
                    onClick={() =>
                      onAdminNewTemplate?.({
                        width: activeSizeOption.width,
                        height: activeSizeOption.height,
                      })
                    }
                    className="flex flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed border-amber-300 bg-amber-50/50 hover:bg-amber-100/70 hover:border-amber-400 p-2 transition-colors cursor-pointer text-center shrink-0 w-[124px] h-[112px] text-amber-800"
                  >
                    <Plus size={20} />
                    <span className="text-[11px] font-semibold">新增模板</span>
                  </button>
                )}
              </div>

              {scrollState.left && (
                <div className="pointer-events-none hidden sm:block absolute inset-y-0 left-0 w-10 bg-gradient-to-r from-white to-transparent" />
              )}
              {scrollState.right && (
                <>
                  <div className="pointer-events-none hidden sm:block absolute inset-y-0 right-0 w-10 bg-gradient-to-l from-white to-transparent" />
                  <button
                    type="button"
                    onClick={() => scrollTemplates(1)}
                    aria-label="向右捲動模板"
                    className="hidden sm:flex absolute right-1 top-1/2 -translate-y-1/2 z-10 w-8 h-8 items-center justify-center rounded-full bg-white/95 border border-slate-200 shadow-md text-slate-700 hover:text-indigo-700 hover:border-indigo-300 cursor-pointer"
                  >
                    <ChevronRight size={16} />
                  </button>
                </>
              )}
            </div>
          </div>

          {/* 統一提示區 */}
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 text-red-700 bg-red-50 border border-red-200 p-2.5 rounded-lg text-xs sm:text-sm"
            >
              <AlertCircle size={16} className="shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {hasData && missingColumns.length > 0 && selectedTemplate === 'saved' && (
            <div
              role="alert"
              className="flex items-start gap-2 text-amber-800 bg-amber-50 border border-amber-200 px-3 py-2 rounded-lg text-xs"
            >
              <AlertTriangle size={15} className="shrink-0 mt-0.5" />
              <span>
                現有設計引用了新名單中不存在的欄位：
                <strong>{missingColumns.join('、')}</strong>，請於下一步重新指定。
              </span>
            </div>
          )}

          {/* 底部操作列＋單行隱私說明 */}
          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-2.5 border-t border-slate-100">
            <div className="flex items-center gap-1.5 text-[11px] text-slate-500">
              <ShieldCheck size={14} className="text-indigo-600 shrink-0" />
              <span>所有名單僅於本機解析，不上傳伺服器也不會存入暫存。</span>
            </div>

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center gap-2 shrink-0">
              {!hasData ? (
                <>
                  <button
                    type="button"
                    onClick={() => handleProceed(2)}
                    className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 bg-white hover:bg-slate-50 rounded-lg transition-colors cursor-pointer"
                  >
                    {selectedTemplate === 'saved'
                      ? '略過匯入，繼續上次設計'
                      : selectedTemplate === 'blank'
                        ? '略過匯入，以空白開始'
                        : '略過匯入，套用模板設計'}
                  </button>
                  <button
                    type="button"
                    disabled
                    className="px-5 py-2 text-sm font-semibold rounded-lg bg-slate-100 text-slate-400 cursor-not-allowed flex items-center justify-center gap-1.5"
                  >
                    <span>下一步：設計名牌</span>
                    <ArrowRight size={15} />
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => handleProceed(2)}
                  disabled={state.selectedRowIndices.length === 0}
                  className={`px-5 py-2 text-sm font-semibold rounded-lg transition-colors flex items-center justify-center gap-1.5 ${
                    state.selectedRowIndices.length === 0
                      ? 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs cursor-pointer'
                  }`}
                >
                  <span>下一步：設計名牌（已選 {state.selectedRowIndices.length} 筆）</span>
                  <ArrowRight size={15} />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
