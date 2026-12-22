import { useState, useCallback, useEffect, useRef } from 'react';
import { Check, IdCard } from 'lucide-react';
import Step1 from './components/Step1.tsx';
import Step2 from './components/Step2.tsx';
import Step3 from './components/Step3.tsx';
import type { AppState, BadgeConfig, PrintConfig } from './types.ts';
import {
  INITIAL_BADGE_CONFIG,
  INITIAL_PRINT_CONFIG,
  parseTemplateJson,
  serializeTemplateJson,
} from './utils/badge.ts';
import { ensureFontsLoaded, type FontOption } from './utils/fonts.ts';

const STORAGE_KEY = 'badge-generator-template-v1';

export type UpdateStateFn = (
  updates: Partial<AppState> | ((prev: AppState) => Partial<AppState>),
) => void;

function loadSavedTemplate(): {
  badgeConfig: BadgeConfig;
  printConfig: PrintConfig;
  loadFailed: boolean;
} {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return {
        badgeConfig: INITIAL_BADGE_CONFIG,
        printConfig: INITIAL_PRINT_CONFIG,
        loadFailed: false,
      };
    }
    const parsed = parseTemplateJson(JSON.parse(raw));
    return {
      badgeConfig: parsed.badgeConfig,
      printConfig: { ...INITIAL_PRINT_CONFIG, ...parsed.printConfig },
      loadFailed: false,
    };
  } catch {
    return {
      badgeConfig: INITIAL_BADGE_CONFIG,
      printConfig: INITIAL_PRINT_CONFIG,
      loadFailed: true,
    };
  }
}

export default function App() {
  const [initial] = useState(loadSavedTemplate);
  const skipInitialSaveRef = useRef(initial.loadFailed);
  const isPopStateRef = useRef(false);
  const [storageWarning, setStorageWarning] = useState<string | null>(
    initial.loadFailed ? '偵測到本機暫存資料損毀，已改用空白版型（重新編輯後會覆寫暫存）。' : null,
  );
  const [customFonts, setCustomFonts] = useState<FontOption[]>([]);
  const [state, setState] = useState<AppState>({
    step: 1,
    excelData: [],
    selectedRowIndices: [],
    columns: [],
    excludedColumns: [],
    badgeConfig: initial.badgeConfig,
    printConfig: initial.printConfig,
  });

  const updateState: UpdateStateFn = useCallback((updates) => {
    setState((prev) => {
      const patch = typeof updates === 'function' ? updates(prev) : updates;
      return { ...prev, ...patch };
    });
  }, []);

  // 僅自動暫存版型與輸出設定（不暫存個人名單資料以保護隱私；若原暫存損毀則略過首次寫入）
  useEffect(() => {
    if (skipInitialSaveRef.current) {
      skipInitialSaveRef.current = false;
      return;
    }
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(
          STORAGE_KEY,
          serializeTemplateJson(state.badgeConfig, state.printConfig),
        );
        setStorageWarning(null);
      } catch {
        setStorageWarning(
          '瀏覽器儲存空間已滿（可能因圖片過大），本次設計無法自動暫存，建議使用「匯出範本 JSON」備份。',
        );
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [state.badgeConfig, state.printConfig]);

  // 進入設計或預覽步驟時按需預載使用到的雲端字型（依字型清單去重，拖曳不重複觸發）
  const fontSignature = Array.from(
    new Set(
      state.badgeConfig.elements
        .filter((el) => el.type === 'text' || el.type === 'data')
        .map((el) => el.fontFamily),
    ),
  )
    .sort()
    .join('\n');

  useEffect(() => {
    if (state.step === 1 || !fontSignature) return;
    void ensureFontsLoaded(fontSignature.split('\n'));
  }, [state.step, fontSignature]);

  // 同步瀏覽器上一頁／下一頁與步驟切換（使用 history.state，不改寫網址以相容 GitHub Pages 子路徑）
  useEffect(() => {
    window.history.replaceState({ badgeStep: 1 }, '');
    const onPopState = (e: PopStateEvent) => {
      const target = (e.state as { badgeStep?: unknown } | null)?.badgeStep;
      const nextStep: 1 | 2 | 3 = target === 2 || target === 3 ? target : 1;
      isPopStateRef.current = true;
      setState((prev) => (prev.step === nextStep ? prev : { ...prev, step: nextStep }));
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }
    const current = (window.history.state as { badgeStep?: unknown } | null)?.badgeStep;
    if (current !== state.step) {
      window.history.pushState({ badgeStep: state.step }, '');
    }
  }, [state.step]);

  // 已有未暫存名單或正在編輯／預覽時，關閉或重整分頁前跳出瀏覽器原生警告
  const shouldWarnLeave = state.excelData.length > 0 || state.step > 1;
  useEffect(() => {
    if (!shouldWarnLeave) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [shouldWarnLeave]);

  const steps: { num: 1 | 2 | 3; label: string }[] = [
    { num: 1, label: '匯入資料' },
    { num: 2, label: '設計名牌' },
    { num: 3, label: '預覽輸出' },
  ];

  return (
    <div className="print-shell h-[100dvh] overflow-hidden flex flex-col">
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
        {state.step === 1 && <Step1 state={state} updateState={updateState} />}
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
