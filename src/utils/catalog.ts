import type {
  BadgeConfig,
  BadgeElement,
  CatalogData,
  CatalogShapeDeco,
  CatalogTemplate,
} from '../types.ts';
import { createId, normalizeZOrder, parseTemplateJson } from './badge.ts';
import { DEFAULT_THEME_COLOR } from './bgPatterns.ts';
import {
  SHAPE_DECO_PRESETS,
  STARTER_PREVIEW_DATA,
  STARTER_TEMPLATES,
  buildShapeDecoElements,
  buildStarterTemplate,
} from './presets.ts';

/**
 * 部署 gas/catalog.gs 後，將 GAS 網頁應用程式 URL 填入此處即可於 ?edit=true 免設定一鍵發布至 GitHub。
 * 若尚未填入，管理模式仍可於介面上暫貼網址測試或下載 catalog.json。
 */
export const CATALOG_PUBLISH_URL =
  'https://script.google.com/macros/s/AKfycbxbHR-x6H_oDo1Aqz1X4vpsm8Sy04ui3Tc_btFHFM2fcdEJ6U6_ChBZjyXti-RqWTvB/exec';

export const CATALOG_RAW_URL =
  'https://raw.githubusercontent.com/hsnu125739/badger_generator/main/public/catalog.json';

const CATALOG_DRAFT_KEY = 'badge-generator-catalog-draft-v1';
const CATALOG_ENDPOINT_KEY = 'badge-generator-catalog-endpoint-v1';

const DEFAULT_DEMO_VALUES: Record<string, string> = {
  姓名: '王小明',
  單位: '產品研發部',
  職稱: '資深工程師',
  編號: '001',
};

const FIELD_PATTERNS: { key: string; patterns: string[] }[] = [
  { key: '姓名', patterns: ['姓名', '名字', 'name'] },
  { key: '單位', patterns: ['單位', '部門', '公司', '學校', '系', 'org', 'company', 'dept'] },
  { key: '職稱', patterns: ['職稱', '頭銜', '身分', '組別', 'title', 'role'] },
  { key: '編號', patterns: ['編號', '座號', '桌號', 'id', 'no', 'code'] },
];

/** 依內建 presets 產生預設目錄（作為離線／首次載入／還原預設的單一來源） */
export function buildDefaultCatalog(): CatalogData {
  const templates: CatalogTemplate[] = STARTER_TEMPLATES.map((meta) => ({
    id: meta.id,
    label: meta.label,
    badgeConfig: buildStarterTemplate(meta.id, [], DEFAULT_THEME_COLOR),
    previewData: { ...STARTER_PREVIEW_DATA[meta.id] },
  }));

  const shapeDecos: CatalogShapeDeco[] = SHAPE_DECO_PRESETS.map((deco) => ({
    id: deco.id,
    label: deco.label,
    baseWidth: 90,
    baseHeight: 54,
    elements: normalizeZOrder(
      buildShapeDecoElements(deco.id, 90, 54, DEFAULT_THEME_COLOR).map(({ decoId: _d, ...rest }) => rest),
    ),
  }));

  return { version: 1, templates, shapeDecos };
}

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

function isSafeFieldKey(key: string): boolean {
  const trimmed = key.trim();
  return trimmed.length > 0 && !UNSAFE_KEYS.has(trimmed);
}

/** 依畫布中的資料欄位補齊示範資料（保留既有設定值，補上缺少欄位的預設字） */
export function syncPreviewDataForConfig(
  badgeConfig: BadgeConfig,
  existing: Record<string, string> = {},
): Record<string, string> {
  const next: Record<string, string> = {};
  for (const el of badgeConfig.elements) {
    if (el.type !== 'data' || !isSafeFieldKey(el.content)) continue;
    if (Object.prototype.hasOwnProperty.call(next, el.content)) continue;
    if (Object.prototype.hasOwnProperty.call(existing, el.content)) {
      next[el.content] = existing[el.content];
    } else {
      next[el.content] = Object.prototype.hasOwnProperty.call(DEFAULT_DEMO_VALUES, el.content)
        ? DEFAULT_DEMO_VALUES[el.content]
        : el.content;
    }
  }
  return next;
}

/** 同步更名畫布中指定資料欄位與示範資料鍵名（若新名稱已存在則保留既有示範值） */
export function renameDataField(
  badgeConfig: BadgeConfig,
  existingPreview: Record<string, string>,
  oldKey: string,
  rawNewKey: string,
): { badgeConfig: BadgeConfig; previewData: Record<string, string> } | null {
  const newKey = rawNewKey.trim();
  if (!isSafeFieldKey(newKey) || newKey === oldKey) return null;

  const synced = syncPreviewDataForConfig(badgeConfig, existingPreview);
  const nextElements = badgeConfig.elements.map((el) =>
    el.type === 'data' && el.content === oldKey ? { ...el, content: newKey } : el,
  );
  const nextPreview: Record<string, string> = {};
  for (const [k, v] of Object.entries(synced)) {
    if (!isSafeFieldKey(k)) continue;
    if (k === oldKey) {
      if (!Object.prototype.hasOwnProperty.call(synced, newKey)) {
        nextPreview[newKey] = v;
      }
    } else {
      nextPreview[k] = v;
    }
  }
  return {
    badgeConfig: { ...badgeConfig, elements: nextElements },
    previewData: nextPreview,
  };
}

/** 在載入／匯入邊界驗證整份目錄 JSON */
export function parseCatalogJson(raw: unknown): CatalogData {
  if (typeof raw !== 'object' || raw === null) {
    throw new Error('目錄格式錯誤：內容必須為 JSON 物件');
  }
  const obj = raw as Record<string, unknown>;
  if (!Array.isArray(obj.templates) || !Array.isArray(obj.shapeDecos)) {
    throw new Error('目錄格式錯誤：缺少 templates 或 shapeDecos 陣列');
  }

  const templates: CatalogTemplate[] = obj.templates.map((item, idx) => {
    if (typeof item !== 'object' || item === null) {
      throw new Error(`目錄格式錯誤：第 ${idx + 1} 個模板無效`);
    }
    const t = item as Record<string, unknown>;
    const parsedCfg = parseTemplateJson({ version: 1, badgeConfig: t.badgeConfig }).badgeConfig;
    const rawPreview =
      typeof t.previewData === 'object' && t.previewData !== null
        ? (t.previewData as Record<string, unknown>)
        : {};
    const previewData: Record<string, string> = {};
    for (const [k, v] of Object.entries(rawPreview)) {
      if (typeof v === 'string' && isSafeFieldKey(k)) previewData[k] = v;
    }
    return {
      id: typeof t.id === 'string' && t.id.trim() ? t.id.trim() : createId(),
      label: typeof t.label === 'string' && t.label.trim() ? t.label.trim() : `模板 ${idx + 1}`,
      badgeConfig: parsedCfg,
      previewData,
    };
  });

  const shapeDecos: CatalogShapeDeco[] = obj.shapeDecos.map((item, idx) => {
    if (typeof item !== 'object' || item === null) {
      throw new Error(`目錄格式錯誤：第 ${idx + 1} 個形狀裝飾無效`);
    }
    const d = item as Record<string, unknown>;
    const baseWidth =
      typeof d.baseWidth === 'number' && Number.isFinite(d.baseWidth) && d.baseWidth > 0
        ? d.baseWidth
        : 90;
    const baseHeight =
      typeof d.baseHeight === 'number' && Number.isFinite(d.baseHeight) && d.baseHeight > 0
        ? d.baseHeight
        : 54;
    const parsedCfg = parseTemplateJson({
      version: 1,
      badgeConfig: {
        width: baseWidth,
        height: baseHeight,
        elements: Array.isArray(d.elements) ? d.elements : [],
      },
    }).badgeConfig;
    const shapes = parsedCfg.elements
      .filter((el) => el.type === 'shape')
      .map(({ decoId: _decoId, ...rest }) => rest);
    if (shapes.length === 0) {
      throw new Error(`目錄格式錯誤：第 ${idx + 1} 個形狀裝飾沒有任何形狀元素`);
    }
    return {
      id: typeof d.id === 'string' && d.id.trim() ? d.id.trim() : createId(),
      label: typeof d.label === 'string' && d.label.trim() ? d.label.trim() : `裝飾 ${idx + 1}`,
      baseWidth,
      baseHeight,
      elements: normalizeZOrder(shapes),
    };
  });

  return { version: 1, templates, shapeDecos };
}

/** 套用模板至編輯器，並將其中 data 欄位智慧對應至使用者匯入欄位（同欄位名對到同一欄） */
export function applyTemplateWithColumns(
  template: CatalogTemplate,
  columns: string[],
): BadgeConfig {
  const fieldMap = new Map<string, string>();
  if (columns.length > 0) {
    const used = new Set<string>();
    const matchesPattern = (col: string, p: string) => {
      const lower = col.toLowerCase();
      const target = p.toLowerCase();
      return /^[a-z]+$/.test(target)
        ? new RegExp(`(^|[^a-z])${target}([^a-z]|$)`).test(lower)
        : lower.includes(target);
    };

    const uniqueFields: string[] = [];
    for (const el of template.badgeConfig.elements) {
      if (el.type === 'data' && el.content && !uniqueFields.includes(el.content)) {
        uniqueFields.push(el.content);
      }
    }

    // 第一輪：優先精準同名欄位
    for (const field of uniqueFields) {
      if (columns.includes(field) && !used.has(field)) {
        fieldMap.set(field, field);
        used.add(field);
      }
    }
    // 第二輪：依常見中英文關鍵字匹配（僅在有命中時指派，避免搶走後續欄位）
    for (const field of uniqueFields) {
      if (fieldMap.has(field)) continue;
      const spec = FIELD_PATTERNS.find(
        (fp) => fp.key === field || fp.patterns.some((p) => matchesPattern(field, p)),
      );
      const matched = spec
        ? columns.find((col) => !used.has(col) && spec.patterns.some((p) => matchesPattern(col, p)))
        : undefined;
      if (matched) {
        fieldMap.set(field, matched);
        used.add(matched);
      }
    }
    // 第三輪：尚未對應的模板欄位再依順序補位
    for (const field of uniqueFields) {
      if (fieldMap.has(field)) continue;
      const picked = columns.find((col) => !used.has(col));
      if (picked) {
        fieldMap.set(field, picked);
        used.add(picked);
      }
    }
  }

  return {
    ...template.badgeConfig,
    ...(template.badgeConfig.bgPattern ? { bgPattern: { ...template.badgeConfig.bgPattern } } : {}),
    elements: normalizeZOrder(
      template.badgeConfig.elements.map((el) => ({
        ...el,
        id: createId(),
        content: el.type === 'data' ? (fieldMap.get(el.content) ?? el.content) : el.content,
      })),
    ),
  };
}

/** 將畫布上所有 shape 元素打包為單一形狀裝飾（依 zIndex 由底到頂排序） */
export function packCanvasShapesAsDeco(
  id: string,
  label: string,
  badgeConfig: BadgeConfig,
): CatalogShapeDeco {
  const shapes = badgeConfig.elements
    .filter((el) => el.type === 'shape')
    .map((el, index) => ({ el, index }))
    .sort((a, b) => (a.el.zIndex ?? 0) - (b.el.zIndex ?? 0) || a.index - b.index)
    .map(({ el }, idx) => {
      const { decoId: _decoId, ...rest } = el;
      return { ...rest, zIndex: idx + 1 };
    });
  if (shapes.length === 0) {
    throw new Error('畫布上目前沒有任何形狀物件，請先新增形狀再打包');
  }
  return {
    id,
    label: label.trim() || '自訂裝飾',
    baseWidth: badgeConfig.width,
    baseHeight: badgeConfig.height,
    elements: shapes,
  };
}

/** 將名牌寬高格式化為精確尺寸分類鍵（如 90×54、85.6×54） */
export function formatBadgeSizeKey(width: number, height: number): string {
  const fmt = (v: number) => String(Math.round(v * 10) / 10);
  return `${fmt(width)}×${fmt(height)}`;
}

/** 判斷形狀裝飾是否與指定名牌尺寸精確相符（容忍 0.05mm 浮點誤差） */
export function isDecoMatchingSize(
  deco: Pick<CatalogShapeDeco, 'baseWidth' | 'baseHeight'>,
  width: number,
  height: number,
): boolean {
  return Math.abs(deco.baseWidth - width) < 0.05 && Math.abs(deco.baseHeight - height) < 0.05;
}

/** 在同尺寸分類內與相鄰項目交換順序（不影響其他尺寸項目） */
export function moveDecoWithinSize(
  items: CatalogShapeDeco[],
  id: string,
  dir: -1 | 1,
): CatalogShapeDeco[] {
  const idx = items.findIndex((item) => item.id === id);
  if (idx === -1) return items;
  const target = items[idx];
  let swapIdx = -1;
  for (let i = idx + dir; i >= 0 && i < items.length; i += dir) {
    if (isDecoMatchingSize(items[i], target.baseWidth, target.baseHeight)) {
      swapIdx = i;
      break;
    }
  }
  if (swapIdx === -1) return items;
  const copy = [...items];
  [copy[idx], copy[swapIdx]] = [copy[swapIdx], copy[idx]];
  return copy;
}

/** 依目標名牌尺寸等比例建立形狀裝飾元素（維持 zIndex 由底到頂順序，附帶 decoId 供面板多選切換） */
export function instantiateShapeDeco(
  deco: CatalogShapeDeco,
  targetWidthMm: number,
  targetHeightMm: number,
): BadgeElement[] {
  const sx = targetWidthMm / Math.max(1, deco.baseWidth);
  const sy = targetHeightMm / Math.max(1, deco.baseHeight);
  const round1 = (v: number) => Math.round(v * 10) / 10;
  return deco.elements
    .map((el, index) => ({ el, index }))
    .sort((a, b) => (a.el.zIndex ?? 0) - (b.el.zIndex ?? 0) || a.index - b.index)
    .map(({ el }, idx) => ({
      ...el,
      id: createId(),
      decoId: deco.id,
      zIndex: idx + 1,
      x: round1(el.x * sx),
      y: round1(el.y * sy),
      width: Math.max(4, round1(el.width * sx)),
      height: Math.max(4, round1(el.height * sy)),
    }));
}

export interface CatalogDraftLoadResult {
  data: CatalogData | null;
  baseSha: string | null;
  corrupted: boolean;
}

export interface PublishCatalogResult {
  commitUrl?: string;
  sha?: string | null;
  commitSha?: string;
  conflict?: boolean;
  remoteSha?: string | null;
  error?: string;
}

export function saveCatalogDraft(catalog: CatalogData, baseSha?: string | null): void {
  const payload = baseSha !== undefined ? { ...catalog, baseSha } : catalog;
  localStorage.setItem(CATALOG_DRAFT_KEY, JSON.stringify(payload));
}

export function clearCatalogDraft(): void {
  localStorage.removeItem(CATALOG_DRAFT_KEY);
}

export function loadCatalogDraft(): CatalogDraftLoadResult {
  let raw: string | null;
  try {
    raw = localStorage.getItem(CATALOG_DRAFT_KEY);
  } catch {
    return { data: null, baseSha: null, corrupted: false };
  }
  if (!raw) return { data: null, baseSha: null, corrupted: false };
  try {
    const parsed: unknown = JSON.parse(raw);
    const data = parseCatalogJson(parsed);
    const baseSha =
      typeof parsed === 'object' &&
      parsed !== null &&
      typeof (parsed as Record<string, unknown>).baseSha === 'string'
        ? ((parsed as Record<string, unknown>).baseSha as string)
        : null;
    return { data, baseSha, corrupted: false };
  } catch {
    return { data: null, baseSha: null, corrupted: true };
  }
}

export function getCatalogPublishEndpoint(): string {
  if (CATALOG_PUBLISH_URL.trim()) return CATALOG_PUBLISH_URL.trim();
  try {
    return localStorage.getItem(CATALOG_ENDPOINT_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function setCatalogPublishEndpoint(url: string): void {
  const trimmed = url.trim();
  if (trimmed) localStorage.setItem(CATALOG_ENDPOINT_KEY, trimmed);
  else localStorage.removeItem(CATALOG_ENDPOINT_KEY);
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = globalThis.setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    globalThis.clearTimeout(timer);
  }
}

/** 管理模式優先透過 GAS doGet 讀取即時 GitHub 內容與 blob sha（避開 Fastly CDN 快取延遲） */
export async function fetchAdminCatalogWithSha(
  throwOnError = false,
): Promise<{ catalog: CatalogData; sha: string | null }> {
  const endpoint = getCatalogPublishEndpoint();
  let lastError = '無法載入線上正式版目錄，請確認網路連線後再試（已保留目前草稿）';

  if (endpoint) {
    try {
      const sep = endpoint.includes('?') ? '&' : '?';
      const res = await fetchWithTimeout(
        `${endpoint}${sep}t=${Date.now()}`,
        { method: 'GET', cache: 'no-store' },
        15000,
      );
      if (res.ok) {
        const parsed = (await res.json()) as {
          ok?: boolean;
          error?: string;
          sha?: string | null;
          catalog?: unknown;
        };
        if (parsed.ok && 'catalog' in parsed) {
          if (parsed.catalog === null) {
            return { catalog: buildDefaultCatalog(), sha: null };
          }
          return {
            catalog: parseCatalogJson(parsed.catalog),
            sha: typeof parsed.sha === 'string' ? parsed.sha : null,
          };
        }
        // 相容尚未重新部署新版 doGet 的既有 GAS 端點（僅回傳 { ok: true, target, tokenConfigured }）
        if (parsed.ok && !('catalog' in parsed)) {
          const fallback = await fetchRemoteCatalog(true, throwOnError);
          return { catalog: fallback, sha: null };
        }
        if (parsed.error) lastError = parsed.error;
      } else {
        lastError = `讀取線上目錄失敗（HTTP ${res.status}）`;
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        lastError = '讀取線上目錄逾時（15 秒），請稍後再試（已保留目前草稿）';
      } else if (err instanceof Error && err.message) {
        lastError = err.message;
      }
    }
  }

  if (throwOnError) {
    throw new Error(lastError);
  }
  const fallback = await fetchRemoteCatalog(false, false);
  return { catalog: fallback, sha: null };
}

/** 從遠端載入正式目錄（管理模式優先讀 GitHub Raw 避免等待 Pages 重建，一般訪客讀同源 ./catalog.json） */
export async function fetchRemoteCatalog(
  preferRaw = false,
  throwOnError = false,
): Promise<CatalogData> {
  const urls = preferRaw
    ? [`${CATALOG_RAW_URL}?t=${Date.now()}`, `./catalog.json?t=${Date.now()}`]
    : [`./catalog.json`];

  for (const url of urls) {
    try {
      const res = await fetch(url, { cache: preferRaw ? 'no-store' : 'no-cache' });
      if (!res.ok) continue;
      const json: unknown = await res.json();
      return parseCatalogJson(json);
    } catch {
      // 嘗試下一個來源或回退內建預設
    }
  }
  if (throwOnError) {
    throw new Error('無法載入線上正式版目錄，請確認網路連線後再試（已保留目前草稿）');
  }
  return buildDefaultCatalog();
}

/** 透過 GAS 代理發布 catalog.json 至 GitHub（使用 text/plain 避開 CORS preflight，支援 baseSha 樂觀鎖） */
export async function publishCatalogToGas(
  endpoint: string,
  catalog: CatalogData,
  baseSha?: string | null,
): Promise<PublishCatalogResult> {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    throw new Error('尚未設定 GAS 發布網址');
  }
  const body =
    baseSha !== undefined ? JSON.stringify({ ...catalog, baseSha }) : JSON.stringify(catalog);
  let res: Response;
  try {
    res = await fetchWithTimeout(
      trimmed,
      {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body,
      },
      25000,
    );
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('發布請求逾時（25 秒），請稍後點「還原線上版」確認是否已寫入成功。');
    }
    throw err;
  }
  const text = await res.text();
  let parsed: {
    ok?: boolean;
    error?: string;
    commitUrl?: string;
    sha?: string | null;
    commitSha?: string;
    conflict?: boolean;
    remoteSha?: string | null;
  };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new Error(`GAS 回應格式異常（HTTP ${res.status}）`);
  }
  if (parsed.conflict) {
    return {
      conflict: true,
      remoteSha: typeof parsed.remoteSha === 'string' ? parsed.remoteSha : null,
      error:
        parsed.error ||
        '線上目錄已被其他人更新，請先點「還原線上版」載入最新版本後再重新套用修改',
    };
  }
  if (!res.ok || !parsed.ok) {
    throw new Error(parsed.error || `發布失敗（HTTP ${res.status}）`);
  }
  return {
    commitUrl: parsed.commitUrl,
    sha: typeof parsed.sha === 'string' ? parsed.sha : null,
    commitSha: parsed.commitSha,
  };
}
