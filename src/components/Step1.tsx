import React, { useState } from 'react';
import * as XLSX from 'xlsx';
import { UploadCloud, FileSpreadsheet, AlertCircle } from 'lucide-react';
import { AppState } from '../types';

interface Props {
  state: AppState;
  updateState: (updates: Partial<AppState>) => void;
}

export default function Step1({ state, updateState }: Props) {
  const [hasHeader, setHasHeader] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setLoading(true);
    setError(null);

    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const bstr = evt.target?.result;
        const wb = XLSX.read(bstr, { type: 'binary' });
        const wsname = wb.SheetNames[0];
        const ws = wb.Sheets[wsname];
        
        // Convert to array of arrays first to handle header logic
        const data = XLSX.utils.sheet_to_json<any[]>(ws, { header: 1 });
        
        if (data.length === 0) {
          throw new Error('Excel 檔案是空的');
        }

        let columns: string[] = [];
        let excelData: Record<string, any>[] = [];

        if (hasHeader) {
          const rawHeaders = data[0].map((col: any, index: number) => col ? String(col).trim() : `欄位${index + 1}`);
          const headerCounts = rawHeaders.reduce((acc: Record<string, number>, curr: string) => {
            acc[curr] = (acc[curr] || 0) + 1;
            return acc;
          }, {});

          columns = rawHeaders.map((col: string, index: number) => {
            if (headerCounts[col] > 1) {
              return `${col}（第${index + 1}欄）`;
            }
            return col;
          });

          excelData = data.slice(1).map((row: any[]) => {
            const rowData: Record<string, any> = {};
            columns.forEach((col, index) => {
              rowData[col] = row[index] ?? '';
            });
            return rowData;
          });
        } else {
          columns = data[0].map((_: any, index: number) => `欄位${index + 1}`);
          excelData = data.map((row: any[]) => {
            const rowData: Record<string, any> = {};
            columns.forEach((col, index) => {
              rowData[col] = row[index] ?? '';
            });
            return rowData;
          });
        }

        updateState({
          excelData,
          columns,
          step: 2,
        });
      } catch (err: any) {
        setError(err.message || '解析 Excel 檔案時發生錯誤');
      } finally {
        setLoading(false);
      }
    };
    reader.onerror = () => {
      setError('讀取檔案時發生錯誤');
      setLoading(false);
    };
    reader.readAsBinaryString(file);
  };

  return (
    <div className="flex-1 flex items-center justify-center p-6 bg-gray-50">
      <div className="max-w-xl w-full bg-white rounded-2xl shadow-xl p-8 border border-gray-100">
        <div className="text-center mb-8">
          <div className="mx-auto w-16 h-16 bg-indigo-100 text-indigo-600 rounded-full flex items-center justify-center mb-4">
            <FileSpreadsheet size={32} />
          </div>
          <h2 className="text-2xl font-bold text-gray-900 mb-2">匯入名牌資料</h2>
          <p className="text-gray-500">請上傳包含名牌資料的 Excel 檔案 (.xlsx, .xls, .csv)</p>
        </div>

        <div className="space-y-6">
          <label className="flex items-center space-x-3 p-4 border rounded-xl cursor-pointer hover:bg-gray-50 transition-colors">
            <input
              type="checkbox"
              checked={hasHeader}
              onChange={(e) => setHasHeader(e.target.checked)}
              className="w-5 h-5 text-indigo-600 rounded focus:ring-indigo-500"
            />
            <span className="text-gray-700 font-medium">第一橫列包含標題 (例如：姓名、職稱)</span>
          </label>

          <div className="relative border-2 border-dashed border-gray-300 rounded-2xl p-10 text-center hover:border-indigo-500 hover:bg-indigo-50 transition-all group cursor-pointer">
            <input
              type="file"
              accept=".xlsx, .xls, .csv"
              onChange={handleFileUpload}
              className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
              disabled={loading}
            />
            <UploadCloud className="mx-auto h-12 w-12 text-gray-400 group-hover:text-indigo-500 mb-4" />
            <p className="text-lg font-medium text-gray-700 group-hover:text-indigo-600">
              {loading ? '處理中...' : '點擊或拖曳檔案至此'}
            </p>
            <p className="text-sm text-gray-500 mt-2">支援 Excel 或 CSV 格式</p>
          </div>

          {error && (
            <div className="flex items-center space-x-2 text-red-600 bg-red-50 p-4 rounded-xl">
              <AlertCircle size={20} />
              <span>{error}</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
