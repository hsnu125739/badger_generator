import React, { useState, useMemo } from 'react';
import * as XLSX from 'xlsx';
import {
  UploadCloud,
  FileSpreadsheet,
  AlertCircle,
  ShieldCheck,
  ArrowRight,
  AlertTriangle,
} from 'lucide-react';
import type { AppState } from '../types.ts';
import type { UpdateStateFn } from '../App.tsx';
import { INITIAL_BADGE_CONFIG, decodeCsvBuffer, parseSheetRows } from '../utils/badge.ts';

interface Props {
  state: AppState;
  updateState: UpdateStateFn;
  hasSavedDesign: boolean;
}

const PREVIEW_LIMIT = 200;

function readWorkbookSheet(
  wb: XLSX.WorkBook,
  sheetName: string,
  hasHeader: boolean,
): { columns: string[]; excelData: Record<string, string>[] } {
  const ws = wb.Sheets[sheetName];
  if (!ws) {
    throw new Error(`找不到工作表「${sheetName}」`);
  }
  const rawRows = XLSX.utils.sheet_to_json<unknown[]>(ws, {
    header: 1,
    raw: false,
    defval: '',
  });
  return parseSheetRows(rawRows, hasHeader);
}

export default function Step1({ state, updateState, hasSavedDesign }: Props) {
  const [hasHeader, setHasHeader] = useState(true);
  const [keepDesign, setKeepDesign] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const [fileName, setFileName] = useState<string | null>(null);
  const [workbook, setWorkbook] = useState<XLSX.WorkBook | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');

  const hasExistingDesign =
    state.badgeConfig.elements.length > 0 || state.badgeConfig.backgroundImage !== null;

  const applyParsedSheet = (
    wb: XLSX.WorkBook,
    sheetName: string,
    headerFlag: boolean,
    preserveDesign: boolean,
  ) => {
    const { columns, excelData } = readWorkbookSheet(wb, sheetName, headerFlag);
    const allIndices = excelData.map((_, i) => i);
    updateState((prev) => ({
      columns,
      excelData,
      selectedRowIndices: allIndices,
      badgeConfig: preserveDesign ? prev.badgeConfig : INITIAL_BADGE_CONFIG,
    }));
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    // 重置 input 值，讓使用者可重複選取同一檔案
    input.value = '';
    if (!file) return;

    setLoading(true);
    setError(null);

    try {
      const lowerName = file.name.toLowerCase();
      const buffer = await file.arrayBuffer();
      let wb: XLSX.WorkBook;
      if (lowerName.endsWith('.csv')) {
        // CSV 支援 UTF-8 BOM 移除與 Big5 回退，並以 raw: true 讀取字串保留前導零與日期
        const text = decodeCsvBuffer(buffer);
        wb = XLSX.read(text, { type: 'string', raw: true });
      } else {
        wb = XLSX.read(buffer, { type: 'array' });
      }

      if (wb.SheetNames.length === 0) {
        throw new Error('檔案中找不到任何工作表');
      }

      const firstSheet = wb.SheetNames[0];
      setFileName(file.name);
      setWorkbook(wb);
      setSelectedSheet(firstSheet);
      applyParsedSheet(wb, firstSheet, hasHeader, keepDesign);
    } catch (err) {
      setError(err instanceof Error ? err.message : '解析 Excel 檔案時發生錯誤');
    } finally {
      setLoading(false);
    }
  };

  const handleSheetChange = (sheetName: string) => {
    setSelectedSheet(sheetName);
    if (!workbook) return;
    setError(null);
    try {
      applyParsedSheet(workbook, sheetName, hasHeader, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '切換工作表時發生錯誤');
    }
  };

  const handleHeaderToggle = (checked: boolean) => {
    setHasHeader(checked);
    if (!workbook || !selectedSheet) return;
    setError(null);
    try {
      applyParsedSheet(workbook, selectedSheet, checked, true);
    } catch (err) {
      setError(err instanceof Error ? err.message : '重新解析標題列時發生錯誤');
    }
  };

  const selectedSet = useMemo(
    () => new Set(state.selectedRowIndices),
    [state.selectedRowIndices],
  );

  const toggleRow = (index: number) => {
    updateState((prev) => {
      const next = new Set(prev.selectedRowIndices);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return { selectedRowIndices: Array.from(next).sort((a, b) => a - b) };
    });
  };

  const selectAllRows = () => {
    updateState((prev) => ({
      selectedRowIndices: prev.excelData.map((_, i) => i),
    }));
  };

  const clearAllRows = () => {
    updateState({ selectedRowIndices: [] });
  };

  // 檢查現有設計中的資料欄位是否仍存在於新名單中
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
    if (!keepDesign && hasExistingDesign) {
      updateState({ badgeConfig: INITIAL_BADGE_CONFIG, step: 2 });
    } else {
      updateState({ step: 2 });
    }
  };

  const previewRows = state.excelData.slice(0, PREVIEW_LIMIT);

  return (
    <div className="flex-1 overflow-y-auto p-4 lg:p-8 bg-gray-50">
      <div className="max-w-4xl mx-auto space-y-6">
        <div className="bg-white rounded-2xl shadow-xl p-6 lg:p-8 border border-gray-100">
          <div className="text-center mb-6">
            <div className="mx-auto w-14 h-14 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center mb-3">
              <FileSpreadsheet size={28} />
            </div>
            <h2 className="text-2xl font-bold text-gray-900 mb-1">匯入名牌資料</h2>
            <p className="text-sm text-gray-500">支援 .xlsx、.xls、.csv 格式，也可略過匯入直接設計空白或固定文字名牌</p>
          </div>

          <div className="space-y-4">
            <div className="flex flex-wrap gap-3">
              <label className="flex items-center space-x-2.5 px-4 py-2.5 border border-gray-200 rounded-xl cursor-pointer hover:bg-gray-50 transition-colors text-sm">
                <input
                  type="checkbox"
                  checked={hasHeader}
                  onChange={(e) => handleHeaderToggle(e.target.checked)}
                  className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                />
                <span className="text-gray-700 font-medium">第一列包含標題（例如：姓名、職稱）</span>
              </label>

              {hasExistingDesign && (
                <label className="flex items-center space-x-2.5 px-4 py-2.5 border border-indigo-200 bg-indigo-50/60 rounded-xl cursor-pointer hover:bg-indigo-50 transition-colors text-sm">
                  <input
                    type="checkbox"
                    checked={keepDesign}
                    onChange={(e) => setKeepDesign(e.target.checked)}
                    className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                  />
                  <span className="text-indigo-800 font-medium">保留目前設計版型，僅更換名單</span>
                </label>
              )}
            </div>

            <div className="relative border-2 border-dashed border-gray-300 rounded-2xl p-8 text-center hover:border-indigo-500 hover:bg-indigo-50/50 transition-all group cursor-pointer">
              <input
                type="file"
                accept=".xlsx,.xls,.csv"
                onChange={handleFileUpload}
                className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
                disabled={loading}
                aria-label="上傳 Excel 或 CSV 檔案"
              />
              <UploadCloud className="mx-auto h-10 w-10 text-gray-400 group-hover:text-indigo-500 mb-3" />
              <p className="text-base font-medium text-gray-700 group-hover:text-indigo-600">
                {loading ? '解析中...' : fileName ? `已載入：${fileName}（點擊可重新上傳）` : '點擊或拖曳檔案至此'}
              </p>
              <p className="text-xs text-gray-500 mt-1">支援多個工作表切換與前導零／日期格式保留</p>
            </div>

            <div className="flex items-center justify-center gap-1.5 text-xs text-emerald-700 bg-emerald-50 border border-emerald-100 rounded-lg px-3 py-2">
              <ShieldCheck size={16} className="shrink-0" />
              <span>所有名單檔案僅於瀏覽器本機解析與產生 PDF，不會上傳至任何伺服器，亦不會存入瀏覽器暫存。</span>
            </div>

            {error && (
              <div role="alert" className="flex items-center space-x-2 text-red-700 bg-red-50 border border-red-200 p-3.5 rounded-xl text-sm">
                <AlertCircle size={18} className="shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {workbook && workbook.SheetNames.length > 1 && (
              <div className="flex items-center gap-3 pt-1">
                <label htmlFor="sheet-select" className="text-sm font-medium text-gray-700 shrink-0">
                  選擇工作表
                </label>
                <select
                  id="sheet-select"
                  value={selectedSheet}
                  onChange={(e) => handleSheetChange(e.target.value)}
                  className="border border-gray-300 rounded-lg px-3 py-2 text-sm bg-white focus:ring-2 focus:ring-indigo-500 outline-none"
                >
                  {workbook.SheetNames.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {missingColumns.length > 0 && keepDesign && (
              <div role="alert" className="flex items-start gap-2 text-amber-800 bg-amber-50 border border-amber-200 p-3.5 rounded-xl text-sm">
                <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                <span>
                  注意：目前設計中的資料方塊引用了不存在於新名單的欄位：
                  <strong>{missingColumns.join('、')}</strong>。請在下一步重新指定欄位。
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              {hasSavedDesign && state.excelData.length === 0 ? (
                <button
                  type="button"
                  onClick={() => updateState({ step: 2 })}
                  className="px-4 py-2.5 text-sm font-medium text-indigo-700 bg-indigo-50 hover:bg-indigo-100 rounded-xl transition-colors cursor-pointer"
                >
                  使用暫存設計進入編輯
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => updateState({ step: 2 })}
                  className="px-4 py-2.5 text-sm font-medium text-gray-600 hover:bg-gray-100 rounded-xl transition-colors cursor-pointer"
                >
                  略過匯入，直接設計
                </button>
              )}

              <button
                type="button"
                onClick={handleProceed}
                disabled={state.excelData.length === 0}
                className={`px-6 py-2.5 text-sm font-bold rounded-xl shadow-sm transition-colors flex items-center gap-2 ${
                  state.excelData.length === 0
                    ? 'bg-gray-200 text-gray-400 cursor-not-allowed'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer'
                }`}
              >
                <span>下一步：設計名牌（已選 {state.selectedRowIndices.length} / {state.excelData.length} 筆）</span>
                <ArrowRight size={16} />
              </button>
            </div>
          </div>
        </div>

        {/* 資料預覽與勾選列補印 */}
        {state.excelData.length > 0 && (
          <div className="bg-white rounded-2xl shadow-md border border-gray-100 overflow-hidden">
            <div className="px-5 py-3.5 border-b border-gray-100 flex flex-wrap items-center justify-between gap-2 bg-gray-50">
              <div className="text-sm text-gray-700">
                共 <strong className="text-gray-900">{state.excelData.length}</strong> 筆資料、
                <strong className="text-gray-900">{state.columns.length}</strong> 個欄位；已勾選{' '}
                <strong className="text-indigo-600">{state.selectedRowIndices.length}</strong> 筆輸出（可取消勾選以補印特定人員）
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={selectAllRows}
                  className="text-xs px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 cursor-pointer"
                >
                  全選
                </button>
                <button
                  type="button"
                  onClick={clearAllRows}
                  className="text-xs px-2.5 py-1 rounded border border-gray-300 bg-white hover:bg-gray-50 text-gray-700 cursor-pointer"
                >
                  全部取消
                </button>
              </div>
            </div>

            <div className="overflow-auto max-h-80">
              <table className="w-full text-sm text-left border-collapse">
                <thead className="bg-gray-50 sticky top-0 z-10 border-b border-gray-200">
                  <tr>
                    <th className="px-3 py-2 w-10 text-center text-xs font-semibold text-gray-500">印</th>
                    <th className="px-3 py-2 w-12 text-xs font-semibold text-gray-500">#</th>
                    {state.columns.map((col) => (
                      <th key={col} className="px-3 py-2 text-xs font-semibold text-gray-600 whitespace-nowrap">
                        {col}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {previewRows.map((row, idx) => {
                    const checked = selectedSet.has(idx);
                    return (
                      <tr
                        key={idx}
                        onClick={() => toggleRow(idx)}
                        className={`cursor-pointer transition-colors ${
                          checked ? 'hover:bg-indigo-50/40' : 'bg-gray-50/70 text-gray-400'
                        }`}
                      >
                        <td className="px-3 py-2 text-center" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleRow(idx)}
                            aria-label={`選取第 ${idx + 1} 筆資料`}
                            className="w-4 h-4 text-indigo-600 rounded focus:ring-indigo-500"
                          />
                        </td>
                        <td className="px-3 py-2 text-xs text-gray-400 tabular-nums">{idx + 1}</td>
                        {state.columns.map((col) => (
                          <td key={col} className="px-3 py-2 whitespace-nowrap max-w-[200px] truncate">
                            {row[col]}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {state.excelData.length > PREVIEW_LIMIT && (
              <div className="px-5 py-2 text-xs text-gray-500 bg-gray-50 border-t border-gray-100">
                表格僅預覽前 {PREVIEW_LIMIT} 筆；若要全部輸出請確認已按「全選」（其餘筆數亦會一併輸出）。
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
