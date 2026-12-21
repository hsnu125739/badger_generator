import { useState, useCallback, useEffect } from 'react';
import Step1 from './components/Step1.tsx';
import Step2 from './components/Step2.tsx';
import Step3 from './components/Step3.tsx';
import type { AppState, BadgeConfig, PrintConfig } from './types.ts';
import {
  INITIAL_BADGE_CONFIG,
  INITIAL_PRINT_CONFIG,
  parseTemplateJson,
} from './utils/badge.ts';

const STORAGE_KEY = 'badge-generator-template-v1';

export type UpdateStateFn = (
  updates: Partial<AppState> | ((prev: AppState) => Partial<AppState>),
) => void;

function loadSavedTemplate(): {
  badgeConfig: BadgeConfig;
  printConfig: PrintConfig;
  hasSavedDesign: boolean;
} {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        badgeConfig: INITIAL_BADGE_CONFIG,
        printConfig: INITIAL_PRINT_CONFIG,
        hasSavedDesign: false,
      };
    }
    const parsed = parseTemplateJson(JSON.parse(raw));
    const hasSavedDesign =
      parsed.badgeConfig.elements.length > 0 || parsed.badgeConfig.backgroundImage !== null;
    return {
      badgeConfig: parsed.badgeConfig,
      printConfig: { ...INITIAL_PRINT_CONFIG, ...parsed.printConfig },
      hasSavedDesign,
    };
  } catch {
    return {
      badgeConfig: INITIAL_BADGE_CONFIG,
      printConfig: INITIAL_PRINT_CONFIG,
      hasSavedDesign: false,
    };
  }
}

export default function App() {
  const [initial] = useState(loadSavedTemplate);
  const [storageWarning, setStorageWarning] = useState<string | null>(null);
  const [state, setState] = useState<AppState>({
    step: 1,
    excelData: [],
    selectedRowIndices: [],
    columns: [],
    badgeConfig: initial.badgeConfig,
    printConfig: initial.printConfig,
  });

  const updateState: UpdateStateFn = useCallback((updates) => {
    setState((prev) => {
      const patch = typeof updates === 'function' ? updates(prev) : updates;
      return { ...prev, ...patch };
    });
  }, []);

  // 僅自動暫存版型與輸出設定（不暫存個人名單資料以保護隱私）
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        const payload = JSON.stringify({
          version: 1,
          badgeConfig: state.badgeConfig,
          printConfig: state.printConfig,
        });
        localStorage.setItem(STORAGE_KEY, payload);
        setStorageWarning(null);
      } catch {
        setStorageWarning(
          '瀏覽器儲存空間已滿（可能因圖片過大），本次設計無法自動暫存，建議使用「匯出範本 JSON」備份。',
        );
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [state.badgeConfig, state.printConfig]);

  const steps: { num: 1 | 2 | 3; label: string }[] = [
    { num: 1, label: '1. 匯入資料' },
    { num: 2, label: '2. 設計名牌' },
    { num: 3, label: '3. 預覽與輸出' },
  ];

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-gray-50 flex flex-col font-sans">
      <header className="no-print bg-white shadow-sm px-4 lg:px-6 py-3 flex flex-col sm:flex-row items-center justify-between border-b border-gray-200 gap-2 sm:gap-0 shrink-0">
        <h1 className="text-xl font-bold text-gray-800 tracking-tight">名牌設計產生器</h1>
        <nav aria-label="流程步驟" className="flex items-center space-x-1 sm:space-x-2 text-xs sm:text-sm font-medium text-gray-500">
          {steps.map((item, idx) => (
            <span key={item.num} className="flex items-center space-x-1 sm:space-x-2">
              {idx > 0 && <span aria-hidden="true">&gt;</span>}
              <button
                type="button"
                onClick={() => updateState({ step: item.num })}
                aria-current={state.step === item.num ? 'step' : undefined}
                className={`px-2 py-1 rounded-md transition-colors cursor-pointer ${
                  state.step === item.num
                    ? 'text-indigo-700 bg-indigo-50 font-semibold'
                    : state.step > item.num
                      ? 'text-indigo-600 hover:bg-gray-100'
                      : 'text-gray-500 hover:bg-gray-100 hover:text-gray-700'
                }`}
              >
                {item.label}
              </button>
            </span>
          ))}
        </nav>
      </header>

      {storageWarning && (
        <div
          role="alert"
          className="no-print bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-800 flex items-center justify-between shrink-0"
        >
          <span>{storageWarning}</span>
          <button
            type="button"
            onClick={() => setStorageWarning(null)}
            className="ml-4 text-amber-700 hover:text-amber-900 font-medium cursor-pointer"
          >
            關閉
          </button>
        </div>
      )}

      <main className="flex-1 flex flex-col relative lg:overflow-hidden">
        {state.step === 1 && (
          <Step1
            state={state}
            updateState={updateState}
            hasSavedDesign={initial.hasSavedDesign}
          />
        )}
        {state.step === 2 && <Step2 state={state} updateState={updateState} />}
        {state.step === 3 && <Step3 state={state} updateState={updateState} />}
      </main>
    </div>
  );
}
