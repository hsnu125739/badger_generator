import type {
  BadgeConfig,
  BadgeElement,
  CatalogData,
  CatalogShapeDeco,
  CatalogTemplate,
} from '../types.ts';
import { createId, normalizeZOrder, parseTemplateJson } from './badge.ts';
import { registerRecentImagePreview } from './imageLibrary.ts';

/**
 * 部署 gas/catalog.gs 後，將 GAS 網頁應用程式 URL 填入此處即可於 ?edit=true 免設定一鍵發布至 GitHub。
 * 若尚未填入，管理模式仍可於介面上暫貼網址測試或下載 catalog.json。
 */
export const CATALOG_PUBLISH_URL =
  'https://script.google.com/macros/s/AKfycbxbHR-x6H_oDo1Aqz1X4vpsm8Sy04ui3Tc_btFHFM2fcdEJ6U6_ChBZjyXti-RqWTvB/exec';

export const CATALOG_RAW_URL =
  'https://raw.githubusercontent.com/hsnu125739/badger_generator/main/public/catalog.json';

const CATALOG_DRAFT_KEY = 'badge-generator-catalog-draft-v1';
const CATALOG_RECENT_PUBLISH_KEY = 'badge-generator-catalog-recent-v1';
const CATALOG_ENDPOINT_KEY = 'badge-generator-catalog-endpoint-v1';
const RECENT_PUBLISH_TTL_MS = 5 * 60 * 1000; // 5 分鐘（涵蓋 GitHub Pages 1–3 分鐘重建視窗）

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

/** 按需動態載入內建預設目錄，讓首頁主程式包不必靜態打包 presets.ts */
export async function loadDefaultCatalog(): Promise<CatalogData> {
  const { buildDefaultCatalog } = await import('./presets.ts');
  return buildDefaultCatalog();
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

/** 在同尺寸分類內與相鄰模板交換順序（不影響其他尺寸模板） */
export function moveTemplateWithinSize(
  items: CatalogTemplate[],
  id: string,
  dir: -1 | 1,
): CatalogTemplate[] {
  const idx = items.findIndex((item) => item.id === id);
  if (idx === -1) return items;
  const targetKey = formatBadgeSizeKey(
    items[idx].badgeConfig.width,
    items[idx].badgeConfig.height,
  );
  let swapIdx = -1;
  for (let i = idx + dir; i >= 0 && i < items.length; i += dir) {
    if (formatBadgeSizeKey(items[i].badgeConfig.width, items[i].badgeConfig.height) === targetKey) {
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

export interface CatalogPatch {
  mode: 'patch' | 'replace';
  addTemplates: CatalogTemplate[];
  updateTemplates: CatalogTemplate[];
  deleteTemplateIds: string[];
  addDecos: CatalogShapeDeco[];
  updateDecos: CatalogShapeDeco[];
  deleteDecoIds: string[];
  templateOrder?: string[];
  decoOrder?: string[];
}

export type CatalogPatchOp =
  | { type: 'upsertTemplate'; item: CatalogTemplate; isNew: boolean }
  | { type: 'deleteTemplate'; id: string }
  | { type: 'reorderTemplates'; ids: string[] }
  | { type: 'upsertDeco'; item: CatalogShapeDeco; isNew: boolean }
  | { type: 'deleteDeco'; id: string }
  | { type: 'reorderDecos'; ids: string[] }
  | { type: 'replaceAll' };

export function createEmptyCatalogPatch(): CatalogPatch {
  return {
    mode: 'patch',
    addTemplates: [],
    updateTemplates: [],
    deleteTemplateIds: [],
    addDecos: [],
    updateDecos: [],
    deleteDecoIds: [],
  };
}

export function isCatalogPatchEmpty(patch: CatalogPatch): boolean {
  if (patch.mode === 'replace') return false;
  return (
    patch.addTemplates.length === 0 &&
    patch.updateTemplates.length === 0 &&
    patch.deleteTemplateIds.length === 0 &&
    patch.addDecos.length === 0 &&
    patch.updateDecos.length === 0 &&
    patch.deleteDecoIds.length === 0 &&
    patch.templateOrder === undefined &&
    patch.decoOrder === undefined
  );
}

function upsertById<T extends { id: string }>(list: T[], item: T): T[] {
  const idx = list.findIndex((x) => x.id === item.id);
  if (idx === -1) return [...list, item];
  const next = [...list];
  next[idx] = item;
  return next;
}

/** 將單一管理員的連續增／改／刪／排序操作化簡為精簡冪等 Patch */
export function reduceCatalogPatch(prev: CatalogPatch, op: CatalogPatchOp): CatalogPatch {
  if (op.type === 'replaceAll') {
    return { ...createEmptyCatalogPatch(), mode: 'replace' };
  }
  if (prev.mode === 'replace') {
    return prev;
  }

  switch (op.type) {
    case 'upsertTemplate': {
      const id = op.item.id;
      const wasAdded = prev.addTemplates.some((t) => t.id === id);
      const deleteTemplateIds = prev.deleteTemplateIds.filter((d) => d !== id);
      if (op.isNew || wasAdded) {
        return {
          ...prev,
          addTemplates: upsertById(prev.addTemplates, op.item),
          updateTemplates: prev.updateTemplates.filter((t) => t.id !== id),
          deleteTemplateIds,
        };
      }
      return {
        ...prev,
        updateTemplates: upsertById(prev.updateTemplates, op.item),
        deleteTemplateIds,
      };
    }
    case 'deleteTemplate': {
      const id = op.id;
      const wasAdded = prev.addTemplates.some((t) => t.id === id);
      const nextOrder = prev.templateOrder?.filter((x) => x !== id);
      if (wasAdded) {
        return {
          ...prev,
          addTemplates: prev.addTemplates.filter((t) => t.id !== id),
          updateTemplates: prev.updateTemplates.filter((t) => t.id !== id),
          ...(nextOrder !== undefined ? { templateOrder: nextOrder } : {}),
        };
      }
      const deleteTemplateIds = prev.deleteTemplateIds.includes(id)
        ? prev.deleteTemplateIds
        : [...prev.deleteTemplateIds, id];
      return {
        ...prev,
        updateTemplates: prev.updateTemplates.filter((t) => t.id !== id),
        deleteTemplateIds,
        ...(nextOrder !== undefined ? { templateOrder: nextOrder } : {}),
      };
    }
    case 'reorderTemplates':
      return { ...prev, templateOrder: [...op.ids] };
    case 'upsertDeco': {
      const id = op.item.id;
      const wasAdded = prev.addDecos.some((d) => d.id === id);
      const deleteDecoIds = prev.deleteDecoIds.filter((d) => d !== id);
      if (op.isNew || wasAdded) {
        return {
          ...prev,
          addDecos: upsertById(prev.addDecos, op.item),
          updateDecos: prev.updateDecos.filter((d) => d.id !== id),
          deleteDecoIds,
        };
      }
      return {
        ...prev,
        updateDecos: upsertById(prev.updateDecos, op.item),
        deleteDecoIds,
      };
    }
    case 'deleteDeco': {
      const id = op.id;
      const wasAdded = prev.addDecos.some((d) => d.id === id);
      const nextOrder = prev.decoOrder?.filter((x) => x !== id);
      if (wasAdded) {
        return {
          ...prev,
          addDecos: prev.addDecos.filter((d) => d.id !== id),
          updateDecos: prev.updateDecos.filter((d) => d.id !== id),
          ...(nextOrder !== undefined ? { decoOrder: nextOrder } : {}),
        };
      }
      const deleteDecoIds = prev.deleteDecoIds.includes(id)
        ? prev.deleteDecoIds
        : [...prev.deleteDecoIds, id];
      return {
        ...prev,
        updateDecos: prev.updateDecos.filter((d) => d.id !== id),
        deleteDecoIds,
        ...(nextOrder !== undefined ? { decoOrder: nextOrder } : {}),
      };
    }
    case 'reorderDecos':
      return { ...prev, decoOrder: [...op.ids] };
  }
}

function applyListPatch<T extends { id: string; label: string }>(
  remote: T[],
  addItems: T[],
  updateItems: T[],
  deleteIds: string[],
  order: string[] | undefined,
  recreatedLabels: string[],
): T[] {
  const deleteSet = new Set(deleteIds);
  let next = remote.filter((item) => !deleteSet.has(item.id));

  // 規則 1（保留編輯）：遠端已被刪除時重新建立並記錄名稱供提示
  for (const item of updateItems) {
    const idx = next.findIndex((x) => x.id === item.id);
    if (idx >= 0) {
      next[idx] = item;
    } else {
      next.push(item);
      recreatedLabels.push(item.label);
    }
  }

  for (const item of addItems) {
    const idx = next.findIndex((x) => x.id === item.id);
    if (idx >= 0) {
      next[idx] = item;
    } else {
      next.push(item);
    }
  }

  if (order && order.length > 0) {
    const byId = new Map(next.map((item) => [item.id, item]));
    const ordered: T[] = [];
    const seen = new Set<string>();
    for (const id of order) {
      const found = byId.get(id);
      if (found && !seen.has(id)) {
        ordered.push(found);
        seen.add(id);
      }
    }
    // 遠端新增而未出現在 order 中的項目自動附在後方，絕不丟失
    for (const item of next) {
      if (!seen.has(item.id)) {
        ordered.push(item);
      }
    }
    next = ordered;
  }

  return next;
}

/** 將增量 Patch 套用於遠端最新目錄（規則 1：保留編輯重建並記錄 recreatedLabels） */
export function applyCatalogPatch(
  remote: CatalogData,
  patch: CatalogPatch,
): { catalog: CatalogData; recreatedLabels: string[] } {
  const recreatedLabels: string[] = [];
  const templates = applyListPatch(
    remote.templates,
    patch.addTemplates,
    patch.updateTemplates,
    patch.deleteTemplateIds,
    patch.templateOrder,
    recreatedLabels,
  );
  const shapeDecos = applyListPatch(
    remote.shapeDecos,
    patch.addDecos,
    patch.updateDecos,
    patch.deleteDecoIds,
    patch.decoOrder,
    recreatedLabels,
  );
  return {
    catalog: { version: 1, templates, shapeDecos },
    recreatedLabels,
  };
}

function parseSavedPatch(raw: unknown): CatalogPatch | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const p = raw as Record<string, unknown>;
  const mode = p.mode === 'replace' ? 'replace' : p.mode === 'patch' ? 'patch' : null;
  if (!mode) return null;
  if (mode === 'replace') return { ...createEmptyCatalogPatch(), mode: 'replace' };
  const addParsed = parseCatalogJson({
    version: 1,
    templates: Array.isArray(p.addTemplates) ? p.addTemplates : [],
    shapeDecos: Array.isArray(p.addDecos) ? p.addDecos : [],
  });
  const updateParsed = parseCatalogJson({
    version: 1,
    templates: Array.isArray(p.updateTemplates) ? p.updateTemplates : [],
    shapeDecos: Array.isArray(p.updateDecos) ? p.updateDecos : [],
  });
  const strArr = (v: unknown) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length > 0) : [];
  return {
    mode: 'patch',
    addTemplates: addParsed.templates,
    updateTemplates: updateParsed.templates,
    deleteTemplateIds: strArr(p.deleteTemplateIds),
    addDecos: addParsed.shapeDecos,
    updateDecos: updateParsed.shapeDecos,
    deleteDecoIds: strArr(p.deleteDecoIds),
    ...(Array.isArray(p.templateOrder) ? { templateOrder: strArr(p.templateOrder) } : {}),
    ...(Array.isArray(p.decoOrder) ? { decoOrder: strArr(p.decoOrder) } : {}),
  };
}

export interface CatalogDraftLoadResult {
  data: CatalogData | null;
  patch: CatalogPatch | null;
  corrupted: boolean;
}

export interface PublishCatalogResult {
  commitUrl?: string;
  sha?: string | null;
  commitSha?: string;
  catalog?: CatalogData;
  recreatedLabels?: string[];
  error?: string;
}

export function saveCatalogDraft(catalog: CatalogData, patch?: CatalogPatch): void {
  const payload = patch ? { ...catalog, patch } : catalog;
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
    return { data: null, patch: null, corrupted: false };
  }
  if (!raw) return { data: null, patch: null, corrupted: false };
  try {
    const parsed: unknown = JSON.parse(raw);
    const data = parseCatalogJson(parsed);
    const rawPatch =
      typeof parsed === 'object' && parsed !== null
        ? (parsed as Record<string, unknown>).patch
        : undefined;
    // 向後相容舊版未含 patch 欄位的本地草稿：以 replace 模式安全發布
    const fallbackReplace: CatalogPatch = { ...createEmptyCatalogPatch(), mode: 'replace' };
    const patch: CatalogPatch =
      rawPatch !== undefined ? parseSavedPatch(rawPatch) ?? fallbackReplace : fallbackReplace;
    return { data, patch, corrupted: false };
  } catch {
    return { data: null, patch: null, corrupted: true };
  }
}

/** 儲存剛發布成功的最新合併目錄（5 分鐘有效，涵蓋 GitHub Pages 重建期間的同瀏覽器重整） */
export function saveRecentPublishedCatalog(catalog: CatalogData): void {
  try {
    localStorage.setItem(
      CATALOG_RECENT_PUBLISH_KEY,
      JSON.stringify({ savedAt: Date.now(), catalog }),
    );
  } catch {
    // 空間不足時略過快取，不影響發布流程
  }
}

export function clearRecentPublishedCatalog(): void {
  try {
    localStorage.removeItem(CATALOG_RECENT_PUBLISH_KEY);
  } catch {
    // 忽略儲存區存取錯誤
  }
}

export function loadRecentPublishedCatalog(): CatalogData | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(CATALOG_RECENT_PUBLISH_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { savedAt?: unknown; catalog?: unknown };
    if (
      typeof parsed.savedAt !== 'number' ||
      Date.now() - parsed.savedAt > RECENT_PUBLISH_TTL_MS
    ) {
      clearRecentPublishedCatalog();
      return null;
    }
    return parseCatalogJson(parsed.catalog);
  } catch {
    clearRecentPublishedCatalog();
    return null;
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
            return { catalog: await loadDefaultCatalog(), sha: null };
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

// 模組載入當下即與 index.html preload 銜接啟動同源 ./catalog.json 抓取，消除等 React 掛載的串行等待
let earlyStaticCatalogPromise: Promise<CatalogData | null> | null =
  typeof window !== 'undefined' && typeof fetch === 'function'
    ? fetch('./catalog.json', { cache: 'no-cache' })
        .then((res) => (res.ok ? res.json() : null))
        .then((json: unknown) => (json ? parseCatalogJson(json) : null))
        .catch(() => null)
    : null;

/** 從遠端載入正式目錄（一般與管理模式啟動皆優先讀同源 ./catalog.json，首次直接複用頂層預抓） */
export async function fetchRemoteCatalog(
  preferRaw = false,
  throwOnError = false,
): Promise<CatalogData> {
  if (!preferRaw && earlyStaticCatalogPromise) {
    const preloaded = earlyStaticCatalogPromise;
    earlyStaticCatalogPromise = null;
    const data = await preloaded;
    if (data) return data;
  }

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
  return loadDefaultCatalog();
}

/** 收集即將送出的模板中所有非 bgPattern 的 data:image/...，供發布後登記 5 分鐘預覽快取 */
function captureOutgoingTemplateDataImages(
  templates: CatalogTemplate[],
): Map<string, string> {
  const map = new Map<string, string>();
  for (const tpl of templates) {
    const cfg = tpl.badgeConfig;
    if (!cfg.bgPattern && typeof cfg.backgroundImage === 'string' && cfg.backgroundImage.startsWith('data:image/')) {
      map.set(`${tpl.id}::bg`, cfg.backgroundImage);
    }
    for (const el of cfg.elements) {
      if (el.type === 'image' && typeof el.imageUrl === 'string' && el.imageUrl.startsWith('data:image/')) {
        map.set(`${tpl.id}::el::${el.id}`, el.imageUrl);
      }
    }
  }
  return map;
}

function registerExtractedTemplatePreviews(
  outgoing: Map<string, string>,
  merged: CatalogData,
): void {
  if (outgoing.size === 0) return;
  for (const tpl of merged.templates) {
    const bgUrl = tpl.badgeConfig.backgroundImage;
    if (typeof bgUrl === 'string' && bgUrl.startsWith('./images/')) {
      const origBg = outgoing.get(`${tpl.id}::bg`);
      if (origBg) registerRecentImagePreview(bgUrl.slice('./images/'.length), origBg);
    }
    for (const el of tpl.badgeConfig.elements) {
      if (el.type === 'image' && typeof el.imageUrl === 'string' && el.imageUrl.startsWith('./images/')) {
        const origEl = outgoing.get(`${tpl.id}::el::${el.id}`);
        if (origEl) registerRecentImagePreview(el.imageUrl.slice('./images/'.length), origEl);
      }
    }
  }
}

/** 透過 GAS 代理發布 catalog.json 至 GitHub（預設以增量 Patch 合併避免覆蓋他人，重設預設時採 replace） */
export async function publishCatalogToGas(
  endpoint: string,
  catalog: CatalogData,
  patch?: CatalogPatch,
): Promise<PublishCatalogResult> {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    throw new Error('尚未設定 GAS 發布網址');
  }
  const outgoingTemplates =
    patch && patch.mode === 'patch'
      ? [...patch.addTemplates, ...patch.updateTemplates]
      : catalog.templates;
  const outgoingDataImages = captureOutgoingTemplateDataImages(outgoingTemplates);
  const body =
    patch && patch.mode === 'patch'
      ? JSON.stringify({ mode: 'patch', patch })
      : JSON.stringify({
          mode: 'replace',
          version: 1,
          templates: catalog.templates,
          shapeDecos: catalog.shapeDecos,
        });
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
    catalog?: unknown;
    recreatedLabels?: unknown;
  };
  try {
    parsed = JSON.parse(text) as typeof parsed;
  } catch {
    throw new Error(`GAS 回應格式異常（HTTP ${res.status}）`);
  }
  if (!res.ok || !parsed.ok) {
    throw new Error(parsed.error || `發布失敗（HTTP ${res.status}）`);
  }
  let mergedCatalog: CatalogData | undefined;
  if (parsed.catalog !== undefined) {
    try {
      mergedCatalog = parseCatalogJson(parsed.catalog);
      registerExtractedTemplatePreviews(outgoingDataImages, mergedCatalog);
    } catch {
      // 若回應目錄異常仍維持發布成功，僅不覆蓋前端狀態
    }
  }
  const recreatedLabels = Array.isArray(parsed.recreatedLabels)
    ? parsed.recreatedLabels.filter((x): x is string => typeof x === 'string' && x.length > 0)
    : [];
  return {
    commitUrl: parsed.commitUrl,
    sha: typeof parsed.sha === 'string' ? parsed.sha : null,
    commitSha: parsed.commitSha,
    ...(mergedCatalog ? { catalog: mergedCatalog } : {}),
    recreatedLabels,
  };
}
