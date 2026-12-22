import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  Shield,
  Save,
  CloudUpload,
  Download,
  RotateCcw,
  LogOut,
  Plus,
  X,
  SlidersHorizontal,
  Settings,
  ExternalLink,
} from 'lucide-react';
import type { BadgeConfig, CatalogData } from '../types.ts';
import {
  CATALOG_PUBLISH_URL,
  getCatalogPublishEndpoint,
  publishCatalogToGas,
  setCatalogPublishEndpoint,
  syncPreviewDataForConfig,
} from '../utils/catalog.ts';

export type AdminEditTarget =
  | {
      kind: 'template';
      id: string | null; // null = 新增模板
      label: string;
      previewData: Record<string, string>;
    }
  | {
      kind: 'deco';
      id: string;
      label: string;
    }
  | null;

interface Props {
  step: 1 | 2 | 3;
  badgeConfig: BadgeConfig;
  catalog: CatalogData;
  catalogRev: number;
  catalogLoading?: boolean;
  dirty: boolean;
  editingTarget: AdminEditTarget;
  onChangeEditingTarget: (next: AdminEditTarget) => void;
  onRenamePreviewField: (oldKey: string, newKey: string) => void;
  onSaveEditingTarget: () => boolean;
  onStartSaveCurrentAsTemplate: () => void;
  onRestoreRemote: () => Promise<void>;
  onRestoreBuiltin: () => void;
  onPublished: (publishedRev: number) => boolean;
  onExitAdmin: () => void;
}

function PreviewFieldItem({
  fieldKey,
  value,
  onRename,
  onChangeValue,
}: {
  fieldKey: string;
  value: string;
  onRename: (oldKey: string, newKey: string) => void;
  onChangeValue: (val: string) => void;
}) {
  const [titleDraft, setTitleDraft] = useState(fieldKey);
  const skipBlurRef = useRef(false);

  useEffect(() => {
    setTitleDraft(fieldKey);
  }, [fieldKey]);

  const commit = () => {
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === fieldKey) {
      setTitleDraft(fieldKey);
      return;
    }
    onRename(fieldKey, trimmed);
  };

  return (
    <div className="inline-flex items-center rounded-md border border-slate-300 bg-white overflow-hidden focus-within:ring-2 focus-within:ring-indigo-400 focus-within:border-indigo-400">
      <input
        type="text"
        aria-label={`欄位標題 ${fieldKey}`}
        title="修改欄位標題（會同步更新畫布上對應的資料方塊）"
        value={titleDraft}
        onChange={(e) => setTitleDraft(e.target.value)}
        onBlur={() => {
          if (skipBlurRef.current) {
            skipBlurRef.current = false;
            return;
          }
          commit();
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            skipBlurRef.current = true;
            commit();
            e.currentTarget.blur();
          } else if (e.key === 'Escape') {
            skipBlurRef.current = true;
            setTitleDraft(fieldKey);
            e.currentTarget.blur();
          }
        }}
        className="w-20 h-7 px-2 text-xs font-medium bg-slate-50 text-slate-700 border-r border-slate-200 focus:outline-none focus:bg-indigo-50/50"
      />
      <input
        type="text"
        aria-label={`${fieldKey} 示範值`}
        value={value}
        onChange={(e) => onChangeValue(e.target.value)}
        className="w-28 h-7 px-2 text-xs bg-white text-slate-800 focus:outline-none"
      />
    </div>
  );
}

export default function AdminBar({
  step,
  badgeConfig,
  catalog,
  catalogRev,
  catalogLoading = false,
  dirty,
  editingTarget,
  onChangeEditingTarget,
  onRenamePreviewField,
  onSaveEditingTarget,
  onStartSaveCurrentAsTemplate,
  onRestoreRemote,
  onRestoreBuiltin,
  onPublished,
  onExitAdmin,
}: Props) {
  const [previewOpen, setPreviewOpen] = useState(false);
  const [endpointOpen, setEndpointOpen] = useState(false);
  const [endpointInput, setEndpointInput] = useState(getCatalogPublishEndpoint);
  const [publishing, setPublishing] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [notice, setNotice] = useState<{
    type: 'ok' | 'err';
    text: string;
    link?: string;
  } | null>(null);

  const syncedPreviewData = useMemo(() => {
    if (editingTarget?.kind !== 'template') return {};
    return syncPreviewDataForConfig(badgeConfig, editingTarget.previewData);
  }, [badgeConfig, editingTarget]);

  const previewKeys = Object.keys(syncedPreviewData);
  const shapeCount = useMemo(
    () => badgeConfig.elements.filter((el) => el.type === 'shape').length,
    [badgeConfig.elements],
  );

  const handlePublish = async () => {
    const endpoint = getCatalogPublishEndpoint();
    if (!endpoint) {
      setEndpointOpen(true);
      setNotice({
        type: 'err',
        text: '尚未設定 GAS 發布網址，請先貼上部署好的 GAS Web App 網址（或點「下載 JSON」手動更新）。',
      });
      return;
    }
    const revAtStart = catalogRev;
    setPublishing(true);
    setNotice(null);
    try {
      const res = await publishCatalogToGas(endpoint, catalog);
      const cleared = onPublished(revAtStart);
      setNotice({
        type: 'ok',
        text: cleared
          ? '已發布至 GitHub（Pages 約 30–60 秒自動生效）'
          : '先前版本已發布至 GitHub，但發布期間有新修改尚未發布，請再按一次「儲存發布」。',
        link: res.commitUrl,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : '發布失敗',
      });
    } finally {
      setPublishing(false);
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([`${JSON.stringify(catalog, null, 2)}\n`], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'catalog.json';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    setNotice({ type: 'ok', text: '已下載 catalog.json（覆蓋 public/catalog.json 並 push 即可上線）' });
  };

  return (
    <div className="no-print bg-amber-50 border-b border-amber-200 text-amber-950 shrink-0 relative z-30">
      <div className="px-3 sm:px-5 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
        {/* 左側：管理模式識別與當前編輯中對象 */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-200/80 text-amber-900 font-semibold shrink-0">
            <Shield size={12} />
            <span>管理模式</span>
          </span>
          {dirty && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 font-medium text-[11px] shrink-0">
              尚未發布
            </span>
          )}

          {editingTarget?.kind === 'template' && (
            <div className="flex flex-wrap items-center gap-1.5 bg-white/90 border border-amber-300 rounded-lg px-2 py-1">
              <span className="text-[11px] text-amber-800 font-medium shrink-0">
                {editingTarget.id ? '編輯模板' : '新增模板'}
              </span>
              <input
                type="text"
                aria-label="模板名稱"
                value={editingTarget.label}
                onChange={(e) =>
                  onChangeEditingTarget({ ...editingTarget, label: e.target.value })
                }
                placeholder="輸入模板名稱"
                className="w-32 sm:w-40 h-6 px-2 text-xs border border-amber-300 rounded bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
              <button
                type="button"
                onClick={() => setPreviewOpen((v) => !v)}
                className={`inline-flex items-center gap-1 px-2 h-6 rounded text-[11px] font-medium border cursor-pointer transition-colors ${
                  previewOpen
                    ? 'bg-amber-600 text-white border-amber-600'
                    : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
                }`}
              >
                <SlidersHorizontal size={11} />
                <span>示範資料 ({previewKeys.length})</span>
              </button>
              <button
                type="button"
                disabled={catalogLoading}
                onClick={() => {
                  if (onSaveEditingTarget()) {
                    setPreviewOpen(false);
                    setNotice({ type: 'ok', text: `已儲存模板「${editingTarget.label.trim() || '未命名模板'}」至草稿` });
                  }
                }}
                className="inline-flex items-center gap-1 px-2.5 h-6 rounded bg-indigo-600 hover:bg-indigo-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold cursor-pointer"
              >
                <Save size={11} />
                <span>儲存模板</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewOpen(false);
                  onChangeEditingTarget(null);
                }}
                className="inline-flex items-center gap-0.5 px-1.5 h-6 rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X size={12} />
                <span>取消</span>
              </button>
            </div>
          )}

          {editingTarget?.kind === 'deco' && (
            <div className="flex flex-wrap items-center gap-1.5 bg-white/90 border border-amber-300 rounded-lg px-2 py-1">
              <span className="text-[11px] text-amber-800 font-medium shrink-0">編輯形狀裝飾</span>
              <input
                type="text"
                aria-label="裝飾名稱"
                value={editingTarget.label}
                onChange={(e) =>
                  onChangeEditingTarget({ ...editingTarget, label: e.target.value })
                }
                placeholder="輸入裝飾名稱"
                className="w-28 sm:w-36 h-6 px-2 text-xs border border-amber-300 rounded bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
              />
              <button
                type="button"
                disabled={shapeCount === 0 || catalogLoading}
                onClick={() => {
                  if (onSaveEditingTarget()) {
                    setNotice({ type: 'ok', text: `已更新形狀裝飾「${editingTarget.label.trim() || '自訂裝飾'}」` });
                  }
                }}
                className={`inline-flex items-center gap-1 px-2.5 h-6 rounded font-semibold ${
                  shapeCount === 0 || catalogLoading
                    ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                    : 'bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer'
                }`}
              >
                <Save size={11} />
                <span>更新裝飾（打包 {shapeCount} 個形狀）</span>
              </button>
              <button
                type="button"
                onClick={() => onChangeEditingTarget(null)}
                className="inline-flex items-center gap-0.5 px-1.5 h-6 rounded text-slate-600 hover:bg-slate-100 cursor-pointer"
              >
                <X size={12} />
                <span>取消</span>
              </button>
            </div>
          )}

          {editingTarget === null && step === 2 && (
            <button
              type="button"
              disabled={catalogLoading}
              onClick={onStartSaveCurrentAsTemplate}
              className="inline-flex items-center gap-1 px-2.5 h-7 rounded-md bg-white border border-amber-300 hover:bg-amber-100 disabled:opacity-60 disabled:cursor-not-allowed text-amber-900 font-medium cursor-pointer"
            >
              <Plus size={12} />
              <span>另存為新模板</span>
            </button>
          )}
        </div>

        {/* 右側：發布、下載、還原、退出 */}
        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
          <button
            type="button"
            disabled={publishing || restoring || catalogLoading}
            onClick={() => void handlePublish()}
            className="inline-flex items-center gap-1 px-2.5 h-7 rounded-md bg-amber-600 hover:bg-amber-700 disabled:opacity-60 disabled:cursor-not-allowed text-white font-semibold cursor-pointer shadow-xs"
          >
            <CloudUpload size={13} />
            <span>{publishing ? '發布中…' : '儲存發布'}</span>
          </button>

          {!CATALOG_PUBLISH_URL && (
            <button
              type="button"
              onClick={() => setEndpointOpen((v) => !v)}
              title="設定 GAS 發布網址"
              aria-label="設定 GAS 發布網址"
              className={`inline-flex items-center gap-1 px-2 h-7 rounded-md border cursor-pointer ${
                endpointOpen
                  ? 'bg-amber-200 border-amber-400 text-amber-950'
                  : 'bg-white border-amber-300 text-amber-900 hover:bg-amber-100'
              }`}
            >
              <Settings size={12} />
              <span className="hidden sm:inline">GAS 網址</span>
            </button>
          )}

          <button
            type="button"
            disabled={catalogLoading}
            onClick={handleDownloadJson}
            title="下載 catalog.json 備份"
            className="inline-flex items-center gap-1 px-2 h-7 rounded-md bg-white border border-amber-300 hover:bg-amber-100 disabled:opacity-60 disabled:cursor-not-allowed text-amber-900 cursor-pointer"
          >
            <Download size={12} />
            <span className="hidden sm:inline">匯出</span>
          </button>

          <button
            type="button"
            disabled={restoring || publishing || catalogLoading}
            onClick={async () => {
              if (restoring || catalogLoading) return;
              if (!window.confirm('確定要放棄本機未發布的草稿，並重新載入線上正式版目錄嗎？')) return;
              setRestoring(true);
              setNotice(null);
              try {
                await onRestoreRemote();
                setNotice({ type: 'ok', text: '已還原為線上正式版目錄' });
              } catch (err) {
                setNotice({
                  type: 'err',
                  text: err instanceof Error ? err.message : '還原線上正式版目錄失敗，已保留目前草稿',
                });
              } finally {
                setRestoring(false);
              }
            }}
            title="放棄草稿並載入線上正式版"
            className="inline-flex items-center gap-1 px-2 h-7 rounded-md bg-white border border-amber-300 hover:bg-amber-100 disabled:opacity-60 disabled:cursor-not-allowed text-amber-900 cursor-pointer"
          >
            <RotateCcw size={12} />
            <span className="hidden md:inline">{restoring ? '還原中…' : '還原線上版'}</span>
          </button>

          <button
            type="button"
            disabled={restoring || publishing || catalogLoading}
            onClick={() => {
              if (catalogLoading) return;
              if (!window.confirm('確定要重設為內建的 6 款模板與 6 款形狀裝飾嗎？（需再按「儲存發布」才會同步至線上）')) return;
              onRestoreBuiltin();
              setNotice({ type: 'ok', text: '已重設為內建預設目錄（尚未發布）' });
            }}
            className="inline-flex items-center px-2 h-7 rounded-md bg-white border border-amber-300 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-300 disabled:opacity-60 disabled:cursor-not-allowed text-amber-900 cursor-pointer"
          >
            重設預設
          </button>

          <button
            type="button"
            onClick={onExitAdmin}
            className="inline-flex items-center gap-1 px-2 h-7 rounded-md text-amber-800 hover:bg-amber-200/70 cursor-pointer"
          >
            <LogOut size={12} />
            <span>退出</span>
          </button>
        </div>
      </div>

      {/* 模板示範資料編輯抽屜 */}
      {previewOpen && editingTarget?.kind === 'template' && (
        <div className="px-3 sm:px-5 py-2.5 bg-white border-t border-amber-200 flex flex-wrap items-center gap-3 text-xs">
          <span className="font-semibold text-slate-700 shrink-0">縮圖與預覽示範資料：</span>
          {previewKeys.length === 0 ? (
            <span className="text-slate-500">
              畫布上目前沒有資料方塊（新增資料方塊後即可於此設定各欄位示範文字）。
            </span>
          ) : (
            <div className="flex flex-wrap items-center gap-2.5">
              {previewKeys.map((key) => (
                <PreviewFieldItem
                  key={key}
                  fieldKey={key}
                  value={syncedPreviewData[key] ?? ''}
                  onRename={onRenamePreviewField}
                  onChangeValue={(val) =>
                    onChangeEditingTarget({
                      ...editingTarget,
                      previewData: {
                        ...syncedPreviewData,
                        [key]: val,
                      },
                    })
                  }
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* GAS 發布網址設定列（當 CATALOG_PUBLISH_URL 尚未寫進程式碼時使用） */}
      {endpointOpen && (
        <div className="px-3 sm:px-5 py-2 bg-white border-t border-amber-200 flex flex-wrap items-center gap-2 text-xs">
          <label htmlFor="gas-endpoint-input" className="font-medium text-slate-700 shrink-0">
            GAS Web App 網址：
          </label>
          <input
            id="gas-endpoint-input"
            type="url"
            value={endpointInput}
            onChange={(e) => setEndpointInput(e.target.value)}
            placeholder="https://script.google.com/macros/s/.../exec"
            className="flex-1 min-w-[240px] h-7 px-2.5 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-amber-400 font-mono"
          />
          <button
            type="button"
            onClick={() => {
              setCatalogPublishEndpoint(endpointInput);
              setEndpointOpen(false);
              setNotice({ type: 'ok', text: '已記住 GAS 發布網址於本機瀏覽器，現在可點「儲存發布」。' });
            }}
            className="px-3 h-7 rounded-md bg-amber-600 hover:bg-amber-700 text-white font-semibold cursor-pointer"
          >
            套用
          </button>
          <button
            type="button"
            onClick={() => setEndpointOpen(false)}
            className="px-2 h-7 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
          >
            關閉
          </button>
        </div>
      )}

      {/* 操作通知 */}
      {notice && (
        <div
          role={notice.type === 'err' ? 'alert' : 'status'}
          className={`px-3 sm:px-5 py-1.5 border-t text-xs flex items-center justify-between gap-2 ${
            notice.type === 'err'
              ? 'bg-red-50 border-red-200 text-red-700'
              : 'bg-emerald-50 border-emerald-200 text-emerald-800'
          }`}
        >
          <span className="flex items-center gap-2">
            <span>{notice.text}</span>
            {notice.link && (
              <a
                href={notice.link}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-0.5 underline font-medium"
              >
                <span>查看 Commit</span>
                <ExternalLink size={11} />
              </a>
            )}
          </span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="font-medium opacity-75 hover:opacity-100 cursor-pointer"
          >
            關閉
          </button>
        </div>
      )}
    </div>
  );
}
