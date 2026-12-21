import { useState } from 'react';
import Step1 from './components/Step1';
import Step2 from './components/Step2';
import Step3 from './components/Step3';
import { AppState, BadgeConfig, PrintConfig } from './types';

export const initialBadgeConfig: BadgeConfig = {
  width: 90,
  height: 54,
  backgroundImage: null,
  backgroundMode: 'stretch',
  backgroundScale: 100,
  backgroundPosition: 'left top',
  backgroundX: 0,
  backgroundY: 0,
  elements: [],
};

export const initialPrintConfig: PrintConfig = {
  pageSize: 'A4',
  marginTop: 10,
  marginBottom: 10,
  marginLeft: 10,
  marginRight: 10,
  spacingX: 0,
  spacingY: 0,
  extraBlankBadges: 0,
};

export default function App() {
  const [state, setState] = useState<AppState>({
    step: 1,
    excelData: [],
    columns: [],
    badgeConfig: initialBadgeConfig,
    printConfig: initialPrintConfig,
  });

  const updateState = (updates: Partial<AppState>) => {
    setState((prev) => ({ ...prev, ...updates }));
  };

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden bg-gray-50 flex flex-col font-sans">
      <header className="bg-white shadow-sm px-4 lg:px-6 py-3 lg:py-4 flex flex-col sm:flex-row items-center justify-between border-b border-gray-200 gap-2 sm:gap-0 shrink-0">
        <h1 className="text-xl font-bold text-gray-800 tracking-tight">名牌設計產生器</h1>
        <div className="flex items-center space-x-1 sm:space-x-2 text-xs sm:text-sm font-medium text-gray-500">
          <span className={state.step >= 1 ? 'text-indigo-600' : ''}>1. 匯入資料</span>
          <span>&gt;</span>
          <span className={state.step >= 2 ? 'text-indigo-600' : ''}>2. 設計名牌</span>
          <span>&gt;</span>
          <span className={state.step >= 3 ? 'text-indigo-600' : ''}>3. 預覽與輸出</span>
        </div>
      </header>

      <main className="flex-1 flex flex-col relative lg:overflow-hidden">
        {state.step === 1 && <Step1 state={state} updateState={updateState} />}
        {state.step === 2 && <Step2 state={state} updateState={updateState} />}
        {state.step === 3 && <Step3 state={state} updateState={updateState} />}
      </main>
    </div>
  );
}
