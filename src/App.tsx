import { useState, useCallback, useEffect } from 'react';
import { Check, IdCard } from 'lucide-react';
import Step1 from './components/Step1.tsx';
import Step2 from './components/Step2.tsx';
import Step3 from './components/Step3.tsx';
import type { AppState, BadgeConfig, PrintConfig } from './types.ts';
import {
  INITIAL_BADGE_CONFIG,
  INITIAL_PRINT_CONFIG,
  parseTemplateJson,
} from './utils/badge.ts';
import type { FontOption } from './utils/fonts.ts';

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
  const [customFonts, setCustomFonts] = useState<FontOption[]>([]);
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
    { num: 1, label: '匯入資料' },
    { num: 2, label: '設計名牌' },
    { num: 3, label: '預覽輸出' },
  ];

  return (
    <div className="h-[100dvh] overflow-hidden flex flex-col">
      <header className="no-print bg-white/95 backdrop-blur-sm px-3 sm:px-5 h-14 flex items-center justify-between border-b border-slate-200 gap-2 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
            <IdCard size={18} strokeWidth={2.2} />
          </div>
          <h1 className="text-base sm:text-lg font-bold text-slate-900 tracking-tight truncate">
            名牌設計產生器
          </h1>
        </div>

        <nav aria-label="流程步驟" className="flex items-center gap-1 sm:gap-1.5 text-xs sm:text-sm font-medium shrink-0">
          {steps.map((item, idx) => {
            const isCurrent = state.step === item.num;
            const isDone = state.step > item.num;
            return (
              <span key={item.num} className="flex items-center gap-1 sm:gap-1.5">
                {idx > 0 && <span className="text-slate-300 select-none" aria-hidden="true">/</span>}
                <button
                  type="button"
                  onClick={() => updateState({ step: item.num })}
                  aria-current={isCurrent ? 'step' : undefined}
                  className={`flex items-center gap-1.5 px-2 sm:px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    isCurrent
                      ? 'bg-indigo-50 text-indigo-700 font-semibold ring-1 ring-inset ring-indigo-200'
                      : isDone
                        ? 'text-slate-700 hover:bg-slate-100'
                        : 'text-slate-500 hover:bg-slate-100 hover:text-slate-700'
                  }`}
                >
                  <span
                    className={`w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
                      isCurrent
                        ? 'bg-indigo-600 text-white'
                        : isDone
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {isDone ? <Check size={10} strokeWidth={3} /> : item.num}
                  </span>
                  <span className="hidden xs:inline sm:inline">{item.label}</span>
                  <span className="sr-only sm:hidden">{item.label}</span>
                </button>
              </span>
            );
          })}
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

      <main className="flex-1 min-h-0 flex flex-col relative overflow-hidden">
        {state.step === 1 && (
          <Step1
            state={state}
            updateState={updateState}
            hasSavedDesign={initial.hasSavedDesign}
          />
        )}
        {state.step === 2 && (
          <Step2
            state={state}
            updateState={updateState}
            customFonts={customFonts}
            onAddCustomFont={(font) =>
              setCustomFonts((prev) =>
                prev.some((f) => f.value === font.value) ? prev : [...prev, font],
              )
            }
          />
        )}
        {state.step === 3 && <Step3 state={state} updateState={updateState} />}
      </main>
    </div>
  );
}
