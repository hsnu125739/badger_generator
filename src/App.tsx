import { useState, useCallback, useEffect, useRef, lazy, Suspense } from 'react';
import { Check, IdCard } from 'lucide-react';
import Step1 from './components/Step1.tsx';
import type { AdminEditTarget } from './components/AdminBar.tsx';

const Step2 = lazy(() => import('./components/Step2.tsx'));
const Step3 = lazy(() => import('./components/Step3.tsx'));
const AdminBar = lazy(() => import('./components/AdminBar.tsx'));
import type {
  AppState,
  BadgeConfig,
  CatalogData,
  CatalogShapeDeco,
  CatalogTemplate,
  PrintConfig,
} from './types.ts';
import {
  INITIAL_BADGE_CONFIG,
  INITIAL_PRINT_CONFIG,
  createId,
  normalizeZOrder,
  parseTemplateJson,
  serializeTemplateJson,
} from './utils/badge.ts';
import {
  clearCatalogDraft,
  clearRecentPublishedCatalog,
  createEmptyCatalogPatch,
  fetchAdminCatalogWithSha,
  fetchRemoteCatalog,
  isCatalogPatchEmpty,
  loadCatalogDraft,
  loadDefaultCatalog,
  loadRecentPublishedCatalog,
  moveDecoWithinSize,
  packCanvasShapesAsDeco,
  reduceCatalogPatch,
  renameDataField,
  saveCatalogDraft,
  saveRecentPublishedCatalog,
  syncPreviewDataForConfig,
  type CatalogPatch,
  type CatalogPatchOp,
} from './utils/catalog.ts';
import { ensureFontsLoaded, type FontOption } from './utils/fonts.ts';

function readIsAdminParam(): boolean {
  return new URLSearchParams(window.location.search).get('edit') === 'true';
}

function moveItem<T extends { id: string }>(items: T[], id: string, dir: -1 | 1): T[] {
  const idx = items.findIndex((item) => item.id === id);
  const nextIdx = idx + dir;
  if (idx === -1 || nextIdx < 0 || nextIdx >= items.length) return items;
  const copy = [...items];
  const [target] = copy.splice(idx, 1);
  copy.splice(nextIdx, 0, target);
  return copy;
}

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
  const hasUserEditedRef = useRef(false);
  const pendingSaveRef = useRef<{ badgeConfig: BadgeConfig; printConfig: PrintConfig } | null>(null);
  const savedUserConfigRef = useRef<BadgeConfig | null>(null);
  const step1ProceedRef = useRef<((targetStep: 2 | 3) => boolean) | null>(null);
  const isPopStateRef = useRef(false);
  const adminLoadSeqRef = useRef(0);
  const [storageWarning, setStorageWarning] = useState<string | null>(
    initial.loadFailed ? '偵測到本機暫存資料損毀，已改用空白版型（重新編輯後會覆寫暫存）。' : null,
  );
  const [customFonts, setCustomFonts] = useState<FontOption[]>([]);
  const [isAdminMode, setIsAdminMode] = useState(readIsAdminParam);
  const isAdminModeRef = useRef(isAdminMode);
  isAdminModeRef.current = isAdminMode;
  const [initialDraftResult] = useState(() =>
    readIsAdminParam() ? loadCatalogDraft() : { data: null, patch: null, corrupted: false },
  );
  const [initialRecentPublished] = useState<CatalogData | null>(() =>
    readIsAdminParam() && initialDraftResult.data === null ? loadRecentPublishedCatalog() : null,
  );
  const [catalogDraftWarning, setCatalogDraftWarning] = useState<string | null>(
    initialDraftResult.corrupted
      ? '偵測到管理目錄本機草稿損毀，已改為載入線上正式版目錄。'
      : null,
  );
  const [catalog, setCatalog] = useState<CatalogData>(
    () =>
      initialDraftResult.data ??
      initialRecentPublished ?? { version: 1, templates: [], shapeDecos: [] },
  );
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;
  const catalogPatchRef = useRef<CatalogPatch>(
    initialDraftResult.patch ?? createEmptyCatalogPatch(),
  );
  const [catalogLoading, setCatalogLoading] = useState(
    () => initialDraftResult.data === null && initialRecentPublished === null,
  );
  const [catalogDirty, setCatalogDirty] = useState(() => initialDraftResult.data !== null);
  const catalogRevRef = useRef(initialDraftResult.data !== null ? 1 : 0);
  const [catalogRev, setCatalogRev] = useState(catalogRevRef.current);
  const [canvasSessionKey, setCanvasSessionKey] = useState(0);
  const [editingTarget, setEditingTarget] = useState<AdminEditTarget>(null);
  const editingTargetRef = useRef<AdminEditTarget>(editingTarget);
  editingTargetRef.current = editingTarget;
  const [state, setState] = useState<AppState>({
    step: 1,
    excelData: [],
    selectedRowIndices: [],
    columns: [],
    excludedColumns: [],
    badgeConfig: initial.badgeConfig,
    printConfig: initial.printConfig,
  });
  const stepRef = useRef<1 | 2 | 3>(state.step);
  stepRef.current = state.step;

  const updateState: UpdateStateFn = useCallback((updates) => {
    setState((prev) => {
      const patch = typeof updates === 'function' ? updates(prev) : updates;
      if (
        editingTargetRef.current === null &&
        ('badgeConfig' in patch || 'printConfig' in patch)
      ) {
        hasUserEditedRef.current = true;
      }
      return { ...prev, ...patch };
    });
  }, []);

  const restoreSavedUserConfig = useCallback(() => {
    const saved = savedUserConfigRef.current;
    if (!saved) return;
    savedUserConfigRef.current = null;
    pendingSaveRef.current = null;
    setState((prev) => ({ ...prev, badgeConfig: saved }));
    setCanvasSessionKey((k) => k + 1);
  }, []);

  // 首頁掛載後於瀏覽器閒置時背景預載 Step2／Step3 chunk（尊重節省流量模式），讓點擊「下一步」無等待感
  useEffect(() => {
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) return;
    const prefetch = () => {
      void import('./components/Step2.tsx');
      void import('./components/Step3.tsx');
    };
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof win.requestIdleCallback === 'function') {
      const id = win.requestIdleCallback(prefetch, { timeout: 2000 });
      return () => win.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetch, 1200);
    return () => window.clearTimeout(timer);
  }, []);

  // 僅於管理模式按需預熱 GAS 兩段網域 TLS 連線（一般訪客零請求），加速「儲存發布」與「還原線上版」
  useEffect(() => {
    if (!isAdminMode) return;
    for (const href of ['https://script.google.com', 'https://script.googleusercontent.com']) {
      if (document.head.querySelector(`link[rel="preconnect"][href="${href}"]`)) continue;
      const link = document.createElement('link');
      link.rel = 'preconnect';
      link.href = href;
      document.head.appendChild(link);
    }
  }, [isAdminMode]);

  // 啟動或切換管理模式時載入目錄（管理模式秒讀草稿／5 分鐘剛發布快取／./catalog.json，不再卡 GAS doGet）
  useEffect(() => {
    let active = true;
    const reqSeq = ++adminLoadSeqRef.current;
    if (isAdminMode) {
      if (catalogRevRef.current > 0) {
        setCatalogLoading(false);
        return;
      }
      const draft = loadCatalogDraft();
      if (draft.data !== null) {
        catalogPatchRef.current = draft.patch ?? createEmptyCatalogPatch();
        catalogRef.current = draft.data;
        catalogRevRef.current = 1;
        setCatalogRev(1);
        setCatalog(draft.data);
        setCatalogDirty(true);
        setCatalogDraftWarning(null);
        setCatalogLoading(false);
        return;
      }
      if (draft.corrupted) {
        setCatalogDraftWarning('偵測到管理目錄本機草稿損毀，已改為載入線上正式版目錄。');
      }
      const recent = loadRecentPublishedCatalog();
      if (recent !== null) {
        catalogPatchRef.current = createEmptyCatalogPatch();
        catalogRef.current = recent;
        setCatalog(recent);
        setCatalogDirty(false);
        setCatalogLoading(false);
        return;
      }
      setCatalogLoading(true);
      void fetchRemoteCatalog(false).then((loaded) => {
        if (!active || adminLoadSeqRef.current !== reqSeq || !isAdminModeRef.current) return;
        // 載入期間若使用者已產生本機草稿修改，不覆蓋草稿
        if (catalogRevRef.current > 0) {
          setCatalogLoading(false);
          return;
        }
        catalogPatchRef.current = createEmptyCatalogPatch();
        catalogRef.current = loaded;
        setCatalog(loaded);
        setCatalogLoading(false);
      });
    } else {
      setCatalogLoading(true);
      void fetchRemoteCatalog(false).then((loaded) => {
        if (!active || adminLoadSeqRef.current !== reqSeq || isAdminModeRef.current) return;
        catalogRef.current = loaded;
        setCatalog(loaded);
        setCatalogLoading(false);
      });
    }
    return () => {
      active = false;
    };
  }, [isAdminMode]);

  const commitCatalog = useCallback(
    (
      updater: (prev: CatalogData) => CatalogData,
      patchOp: CatalogPatchOp | ((next: CatalogData, prev: CatalogData) => CatalogPatchOp),
    ) => {
      const prev = catalogRef.current;
      const next = updater(prev);
      const resolvedOp = typeof patchOp === 'function' ? patchOp(next, prev) : patchOp;
      const nextPatch = reduceCatalogPatch(catalogPatchRef.current, resolvedOp);
      catalogRef.current = next;
      catalogPatchRef.current = nextPatch;
      catalogRevRef.current += 1;
      setCatalogRev(catalogRevRef.current);
      setCatalog(next);
      if (isCatalogPatchEmpty(nextPatch)) {
        clearCatalogDraft();
        setCatalogDraftWarning(null);
        setCatalogDirty(false);
        return;
      }
      setCatalogDirty(true);
      try {
        saveCatalogDraft(next, nextPatch);
        setCatalogDraftWarning(null);
      } catch {
        setCatalogDraftWarning(
          '目錄草稿過大，無法暫存至瀏覽器，請盡快點「儲存發布」或「匯出」備份。',
        );
      }
    },
    [],
  );

  const handleAdminNewTemplate = () => {
    if (catalogLoading) return;
    if (editingTargetRef.current === null && savedUserConfigRef.current === null) {
      savedUserConfigRef.current = state.badgeConfig;
    }
    const nextTarget: AdminEditTarget = {
      kind: 'template',
      id: null,
      label: `新模板 ${catalog.templates.length + 1}`,
      previewData: {},
    };
    editingTargetRef.current = nextTarget;
    pendingSaveRef.current = null;
    updateState({ badgeConfig: INITIAL_BADGE_CONFIG, step: 2 });
    setCanvasSessionKey((k) => k + 1);
    setEditingTarget(nextTarget);
  };

  const handleAdminEditTemplate = (tpl: CatalogTemplate) => {
    if (catalogLoading) return;
    if (editingTargetRef.current === null && savedUserConfigRef.current === null) {
      savedUserConfigRef.current = state.badgeConfig;
    }
    const nextTarget: AdminEditTarget = {
      kind: 'template',
      id: tpl.id,
      label: tpl.label,
      previewData: { ...tpl.previewData },
    };
    editingTargetRef.current = nextTarget;
    pendingSaveRef.current = null;
    updateState({
      badgeConfig: {
        ...tpl.badgeConfig,
        ...(tpl.badgeConfig.bgPattern ? { bgPattern: { ...tpl.badgeConfig.bgPattern } } : {}),
        elements: tpl.badgeConfig.elements.map((el) => ({ ...el })),
      },
      step: 2,
    });
    setCanvasSessionKey((k) => k + 1);
    setEditingTarget(nextTarget);
  };

  const handleStartSaveCurrentAsTemplate = () => {
    if (catalogLoading) return;
    // 保留當前畫布內容供另存為模板，不快照也不覆寫 savedUserConfigRef
    const nextTarget: AdminEditTarget = {
      kind: 'template',
      id: null,
      label: `自訂模板 ${catalog.templates.length + 1}`,
      previewData: syncPreviewDataForConfig(state.badgeConfig),
    };
    editingTargetRef.current = nextTarget;
    pendingSaveRef.current = null;
    setEditingTarget(nextTarget);
  };

  const handleAdminPackDeco = () => {
    if (catalogLoading) return;
    const label = window.prompt('請輸入新形狀裝飾的名稱：', `裝飾 ${catalog.shapeDecos.length + 1}`);
    if (label === null) return;
    try {
      const packed = packCanvasShapesAsDeco(createId(), label, state.badgeConfig);
      commitCatalog(
        (prev) => ({ ...prev, shapeDecos: [...prev.shapeDecos, packed] }),
        { type: 'upsertDeco', item: packed, isNew: true },
      );
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '打包形狀裝飾失敗');
    }
  };

  const handleAdminEditDeco = (deco: CatalogShapeDeco) => {
    if (catalogLoading) return;
    if (editingTargetRef.current === null && savedUserConfigRef.current === null) {
      savedUserConfigRef.current = state.badgeConfig;
    }
    const nextTarget: AdminEditTarget = { kind: 'deco', id: deco.id, label: deco.label };
    editingTargetRef.current = nextTarget;
    pendingSaveRef.current = null;
    updateState({
      badgeConfig: {
        ...INITIAL_BADGE_CONFIG,
        width: deco.baseWidth,
        height: deco.baseHeight,
        elements: normalizeZOrder(deco.elements.map((el) => ({ ...el, id: createId() }))),
      },
      step: 2,
    });
    setCanvasSessionKey((k) => k + 1);
    setEditingTarget(nextTarget);
  };

  const handleCancelEdit = () => {
    editingTargetRef.current = null;
    setEditingTarget(null);
    restoreSavedUserConfig();
  };

  const handleRenamePreviewField = (oldKey: string, newKey: string) => {
    if (editingTarget?.kind !== 'template') return;
    const renamed = renameDataField(state.badgeConfig, editingTarget.previewData, oldKey, newKey);
    if (!renamed) return;
    updateState({ badgeConfig: renamed.badgeConfig });
    setCanvasSessionKey((k) => k + 1);
    setEditingTarget({ ...editingTarget, previewData: renamed.previewData });
  };

  const handleSaveEditingTarget = (): boolean => {
    if (!editingTarget || catalogLoading) return false;
    if (editingTarget.kind === 'template') {
      const label = editingTarget.label.trim() || '未命名模板';
      const syncedPreview = syncPreviewDataForConfig(state.badgeConfig, editingTarget.previewData);
      const nextTpl: CatalogTemplate = {
        id: editingTarget.id ?? createId(),
        label,
        badgeConfig: {
          ...state.badgeConfig,
          ...(state.badgeConfig.bgPattern ? { bgPattern: { ...state.badgeConfig.bgPattern } } : {}),
          elements: normalizeZOrder(state.badgeConfig.elements.map((el) => ({ ...el }))),
        },
        previewData: syncedPreview,
      };
      commitCatalog(
        (prev) => {
          const exists = prev.templates.some((t) => t.id === nextTpl.id);
          return {
            ...prev,
            templates: exists
              ? prev.templates.map((t) => (t.id === nextTpl.id ? nextTpl : t))
              : [...prev.templates, nextTpl],
          };
        },
        (_next, prev) => ({
          type: 'upsertTemplate',
          item: nextTpl,
          isNew: !editingTarget.id || !prev.templates.some((t) => t.id === nextTpl.id),
        }),
      );
      setEditingTarget({
        kind: 'template',
        id: nextTpl.id,
        label: nextTpl.label,
        previewData: syncedPreview,
      });
      return true;
    }

    // deco（若原 ID 已不存在於目錄則改為新增，避免靜默遺失）
    try {
      const packed = packCanvasShapesAsDeco(editingTarget.id, editingTarget.label, state.badgeConfig);
      commitCatalog(
        (prev) => {
          const exists = prev.shapeDecos.some((d) => d.id === packed.id);
          return {
            ...prev,
            shapeDecos: exists
              ? prev.shapeDecos.map((d) => (d.id === packed.id ? packed : d))
              : [...prev.shapeDecos, packed],
          };
        },
        (_next, prev) => ({
          type: 'upsertDeco',
          item: packed,
          isNew: !prev.shapeDecos.some((d) => d.id === packed.id),
        }),
      );
      setEditingTarget({ kind: 'deco', id: packed.id, label: packed.label });
      return true;
    } catch (err) {
      window.alert(err instanceof Error ? err.message : '更新形狀裝飾失敗');
      return false;
    }
  };

  const handleExitAdmin = () => {
    if (catalogDirty && !window.confirm('尚有未發布的管理草稿，確定要退出管理模式嗎？')) return;
    clearCatalogDraft();
    setCatalogDraftWarning(null);
    setCatalogDirty(false);
    catalogPatchRef.current = createEmptyCatalogPatch();
    catalogRevRef.current = 0;
    setCatalogRev(0);
    const url = new URL(window.location.href);
    url.searchParams.delete('edit');
    window.history.replaceState(window.history.state, '', url.toString());
    editingTargetRef.current = null;
    setEditingTarget(null);
    restoreSavedUserConfig();
    isAdminModeRef.current = false;
    setIsAdminMode(false);
  };

  // 僅在使用者真正修改一般設計時自動暫存（不暫存個人名單資料；管理編輯期間絕不寫入 STORAGE_KEY）
  useEffect(() => {
    if (!hasUserEditedRef.current || editingTarget !== null) {
      pendingSaveRef.current = null;
      return;
    }
    pendingSaveRef.current = { badgeConfig: state.badgeConfig, printConfig: state.printConfig };
    const timer = window.setTimeout(() => {
      if (editingTargetRef.current !== null) {
        pendingSaveRef.current = null;
        return;
      }
      const pending = pendingSaveRef.current;
      if (!pending) return;
      pendingSaveRef.current = null;
      try {
        localStorage.setItem(
          STORAGE_KEY,
          serializeTemplateJson(pending.badgeConfig, pending.printConfig),
        );
        setStorageWarning(null);
      } catch {
        setStorageWarning(
          '瀏覽器儲存空間已滿（可能因圖片過大），本次設計無法自動暫存，建議使用「匯出範本 JSON」備份。',
        );
      }
    }, 400);
    return () => window.clearTimeout(timer);
  }, [state.badgeConfig, state.printConfig, editingTarget]);

  // 離開或隱藏頁面前立即 flush 尚未寫入的 debounce 設計暫存（管理編輯期間禁止寫入）
  useEffect(() => {
    const flushOnLeave = () => {
      if (!hasUserEditedRef.current || editingTargetRef.current !== null) {
        pendingSaveRef.current = null;
        return;
      }
      const pending = pendingSaveRef.current;
      if (!pending) return;
      pendingSaveRef.current = null;
      try {
        localStorage.setItem(
          STORAGE_KEY,
          serializeTemplateJson(pending.badgeConfig, pending.printConfig),
        );
      } catch {
        // 離開頁面時無法安全顯示提示
      }
    };
    window.addEventListener('pagehide', flushOnLeave);
    window.addEventListener('beforeunload', flushOnLeave);
    return () => {
      window.removeEventListener('pagehide', flushOnLeave);
      window.removeEventListener('beforeunload', flushOnLeave);
    };
  }, []);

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
    const initialState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    window.history.replaceState({ ...initialState, badgeStep: stepRef.current }, '');
    const onPopState = (e: PopStateEvent) => {
      const target = (e.state as { badgeStep?: unknown } | null)?.badgeStep;
      const nextStep: 1 | 2 | 3 = target === 2 || target === 3 ? target : 1;
      if (stepRef.current !== nextStep) {
        isPopStateRef.current = true;
        stepRef.current = nextStep;
        setState((prev) => ({ ...prev, step: nextStep }));
      }
      const nextAdmin = readIsAdminParam();
      if (isAdminModeRef.current !== nextAdmin) {
        const leavingAdmin = isAdminModeRef.current && !nextAdmin;
        isAdminModeRef.current = nextAdmin;
        if (leavingAdmin) {
          // 切回一般模式：不刪除 CATALOG_DRAFT_KEY，僅重置管理狀態並由 effect 重新載入 ./catalog.json
          editingTargetRef.current = null;
          setEditingTarget(null);
          restoreSavedUserConfig();
          catalogRevRef.current = 0;
          setCatalogRev(0);
          catalogPatchRef.current = createEmptyCatalogPatch();
          setCatalogDirty(false);
          setCatalogDraftWarning(null);
        }
        setIsAdminMode(nextAdmin);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [restoreSavedUserConfig]);

  useEffect(() => {
    if (isPopStateRef.current) {
      isPopStateRef.current = false;
      return;
    }
    const prevState =
      window.history.state && typeof window.history.state === 'object'
        ? (window.history.state as Record<string, unknown>)
        : {};
    if (prevState.badgeStep !== state.step) {
      window.history.pushState({ ...prevState, badgeStep: state.step }, '');
    }
  }, [state.step]);

  // 已有未暫存名單或正在編輯／預覽時，關閉或重整分頁前跳出瀏覽器原生警告
  const shouldWarnLeave = state.excelData.length > 0 || state.step > 1 || catalogDirty;
  useEffect(() => {
    if (!shouldWarnLeave) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [shouldWarnLeave]);

  const editingTargetLabel = editingTarget
    ? `${editingTarget.kind === 'template' ? '模板' : '形狀裝飾'}「${editingTarget.label}」`
    : null;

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
                  onClick={() => {
                    if (state.step === 1 && (item.num === 2 || item.num === 3)) {
                      if (step1ProceedRef.current) {
                        step1ProceedRef.current(item.num);
                        return;
                      }
                    }
                    updateState({ step: item.num });
                  }}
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

      {isAdminMode && (
        <Suspense
          fallback={
            <div className="no-print bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-800 shrink-0">
              載入管理列…
            </div>
          }
        >
          <AdminBar
            step={state.step}
            badgeConfig={state.badgeConfig}
            catalog={catalog}
            catalogRev={catalogRev}
            catalogLoading={catalogLoading}
            dirty={catalogDirty}
            editingTarget={editingTarget}
            onChangeEditingTarget={setEditingTarget}
            onRenamePreviewField={handleRenamePreviewField}
            onSaveEditingTarget={handleSaveEditingTarget}
            onCancelEdit={handleCancelEdit}
            onStartSaveCurrentAsTemplate={handleStartSaveCurrentAsTemplate}
            onRestoreRemote={async () => {
              if (catalogLoading) return false;
              const reqSeq = ++adminLoadSeqRef.current;
              const { catalog: remote } = await fetchAdminCatalogWithSha(true);
              if (!isAdminModeRef.current || adminLoadSeqRef.current !== reqSeq) {
                return false;
              }
              clearCatalogDraft();
              clearRecentPublishedCatalog();
              setCatalogDraftWarning(null);
              catalogPatchRef.current = createEmptyCatalogPatch();
              catalogRef.current = remote;
              catalogRevRef.current += 1;
              setCatalogRev(catalogRevRef.current);
              setCatalog(remote);
              setCatalogDirty(false);
              editingTargetRef.current = null;
              savedUserConfigRef.current = null;
              setEditingTarget(null);
              setCanvasSessionKey((k) => k + 1);
              return true;
            }}
            onRestoreBuiltin={() => {
              if (catalogLoading) return;
              void loadDefaultCatalog().then((def) => {
                if (!isAdminModeRef.current) return;
                commitCatalog(() => def, { type: 'replaceAll' });
                editingTargetRef.current = null;
                savedUserConfigRef.current = null;
                setEditingTarget(null);
                setCanvasSessionKey((k) => k + 1);
              });
            }}
            getCatalogPatch={() => catalogPatchRef.current}
            onPublished={(publishedRev, mergedCatalog) => {
              if (mergedCatalog) {
                saveRecentPublishedCatalog(mergedCatalog);
              }
              if (catalogRevRef.current !== publishedRev) {
                return false;
              }
              if (mergedCatalog) {
                catalogRef.current = mergedCatalog;
                setCatalog(mergedCatalog);
              }
              catalogPatchRef.current = createEmptyCatalogPatch();
              clearCatalogDraft();
              setCatalogDraftWarning(null);
              setCatalogDirty(false);
              return true;
            }}
            onExitAdmin={handleExitAdmin}
          />
        </Suspense>
      )}

      {catalogDraftWarning && (
        <div
          role="alert"
          className="no-print bg-amber-50 border-b border-amber-200 px-4 py-2 text-xs text-amber-800 flex items-center justify-between shrink-0"
        >
          <span>{catalogDraftWarning}</span>
          <button
            type="button"
            onClick={() => setCatalogDraftWarning(null)}
            className="ml-4 text-amber-700 hover:text-amber-900 font-medium cursor-pointer"
          >
            關閉
          </button>
        </div>
      )}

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
        <div className={state.step === 1 ? 'flex-1 min-h-0 flex flex-col' : 'hidden no-print'}>
          <Step1
            state={state}
            updateState={updateState}
            templates={catalog.templates}
            templatesLoading={catalogLoading}
            isAdminMode={isAdminMode}
            onAdminNewTemplate={handleAdminNewTemplate}
            onAdminEditTemplate={handleAdminEditTemplate}
            onAdminDeleteTemplate={(id) => {
              if (catalogLoading) return;
              commitCatalog(
                (prev) => ({
                  ...prev,
                  templates: prev.templates.filter((t) => t.id !== id),
                }),
                { type: 'deleteTemplate', id },
              );
              setEditingTarget((prev) =>
                prev?.kind === 'template' && prev.id === id ? null : prev,
              );
            }}
            onAdminMoveTemplate={(id, dir) => {
              if (catalogLoading) return;
              commitCatalog(
                (prev) => ({
                  ...prev,
                  templates: moveItem(prev.templates, id, dir),
                }),
                (next) => ({
                  type: 'reorderTemplates',
                  ids: next.templates.map((t) => t.id),
                }),
              );
            }}
            onClearEditingTarget={() => {
              editingTargetRef.current = null;
              savedUserConfigRef.current = null;
              setEditingTarget(null);
            }}
            proceedHandlerRef={step1ProceedRef}
          />
        </div>
        {state.step === 2 && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
                載入設計編輯器…
              </div>
            }
          >
            <Step2
              key={canvasSessionKey}
              state={state}
              updateState={updateState}
              customFonts={customFonts}
              onAddCustomFont={(font) =>
                setCustomFonts((prev) =>
                  prev.some((f) => f.value === font.value) ? prev : [...prev, font],
                )
              }
              shapeDecos={catalog.shapeDecos}
              adminPreviewData={
                editingTarget?.kind === 'template'
                  ? syncPreviewDataForConfig(state.badgeConfig, editingTarget.previewData)
                  : null
              }
              editingTargetLabel={editingTargetLabel}
              isAdminMode={isAdminMode}
              onAdminPackDeco={handleAdminPackDeco}
              onAdminEditDeco={handleAdminEditDeco}
              onAdminDeleteDeco={(id) => {
                if (catalogLoading) return;
                commitCatalog(
                  (prev) => ({
                    ...prev,
                    shapeDecos: prev.shapeDecos.filter((d) => d.id !== id),
                  }),
                  { type: 'deleteDeco', id },
                );
                setEditingTarget((prev) => (prev?.kind === 'deco' && prev.id === id ? null : prev));
              }}
              onAdminMoveDeco={(id, dir) => {
                if (catalogLoading) return;
                commitCatalog(
                  (prev) => ({
                    ...prev,
                    shapeDecos: moveDecoWithinSize(prev.shapeDecos, id, dir),
                  }),
                  (next) => ({
                    type: 'reorderDecos',
                    ids: next.shapeDecos.map((d) => d.id),
                  }),
                );
              }}
            />
          </Suspense>
        )}
        {state.step === 3 && (
          <Suspense
            fallback={
              <div className="flex-1 flex items-center justify-center text-sm text-slate-400">
                載入排版輸出…
              </div>
            }
          >
            <Step3 state={state} updateState={updateState} />
          </Suspense>
        )}
      </main>
    </div>
  );
}
