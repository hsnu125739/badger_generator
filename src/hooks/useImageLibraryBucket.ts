import { useEffect, useState, type ChangeEvent } from 'react';
import type { ImageLibraryItem } from '../types.ts';
import {
  MAX_BACKGROUND_IMAGE_BYTES,
  MAX_LIBRARY_IMAGE_BYTES,
  deleteLibraryImageInGas,
  extractUploadableImage,
  fetchAdminImageLibrary,
  fetchImageLibrary,
  renameLibraryImageInGas,
  reorderLibraryImagesInGas,
  uploadLibraryImageToGas,
  type ImageLibraryBucket,
} from '../utils/imageLibrary.ts';

interface Options {
  bucket: ImageLibraryBucket;
  enabled: boolean;
  isAdminMode: boolean;
  readImage: (file: File) => Promise<{ dataUrl: string; width: number; height: number }>;
  onUploadSuccess?: (label: string) => void;
}

/** 常用圖片（images）與內建背景圖片（backgrounds）共用的按需載入與管理狀態機 */
export function useImageLibraryBucket({
  bucket,
  enabled,
  isAdminMode,
  readImage,
  onUploadSuccess,
}: Options) {
  const [items, setItems] = useState<ImageLibraryItem[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isBg = bucket === 'backgrounds';
  const kindLabel = isBg ? '內建背景圖片' : '常用圖片';
  const defaultNameFallback = isBg ? '內建背景' : '常用圖片';
  const maxBytes = isBg ? MAX_BACKGROUND_IMAGE_BYTES : MAX_LIBRARY_IMAGE_BYTES;

  useEffect(() => {
    if (!enabled || items !== null) return;
    let active = true;
    setLoading(true);
    setError(null);
    void fetchImageLibrary(isAdminMode)
      .then((lib) => {
        if (!active) return;
        setItems(lib[bucket]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [enabled, items, isAdminMode, bucket]);

  const uploadFromEvent = async (e: ChangeEvent<HTMLInputElement>) => {
    const input = e.target;
    const file = input.files?.[0];
    input.value = '';
    if (!file || busy) return;
    setError(null);
    try {
      const { dataUrl, width, height } = await readImage(file);
      const { ext, base64 } = extractUploadableImage(file, dataUrl, maxBytes);
      const defaultName = file.name.replace(/\.[^.]+$/, '').trim() || defaultNameFallback;
      const label = window.prompt(`請輸入這張${kindLabel}的顯示名稱：`, defaultName);
      if (label === null) return;
      const finalLabel = label.trim() || defaultName;
      setBusy(true);
      const { library } = await uploadLibraryImageToGas({
        label: finalLabel,
        ext,
        base64,
        width,
        height,
        dataUrl,
        bucket,
      });
      setItems(library[bucket]);
      onUploadSuccess?.(finalLabel);
    } catch (err) {
      setError(err instanceof Error ? err.message : `上傳${kindLabel}失敗`);
    } finally {
      setBusy(false);
    }
  };

  const sync = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const lib = await fetchAdminImageLibrary();
      setItems(lib[bucket]);
    } catch (err) {
      setError(err instanceof Error ? err.message : `同步${kindLabel}失敗`);
    } finally {
      setBusy(false);
    }
  };

  const rename = async (item: ImageLibraryItem) => {
    if (busy) return;
    const next = window.prompt(`修改${kindLabel}名稱：`, item.label);
    if (next === null) return;
    const trimmed = next.trim();
    if (!trimmed || trimmed === item.label) return;
    setBusy(true);
    setError(null);
    try {
      const lib = await renameLibraryImageInGas(item.id, trimmed, bucket);
      setItems(lib[bucket]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '更名失敗');
    } finally {
      setBusy(false);
    }
  };

  const move = async (id: string, dir: -1 | 1) => {
    if (busy || !items) return;
    const idx = items.findIndex((x) => x.id === id);
    const nextIdx = idx + dir;
    if (idx === -1 || nextIdx < 0 || nextIdx >= items.length) return;
    const reordered = [...items];
    const [moved] = reordered.splice(idx, 1);
    reordered.splice(nextIdx, 0, moved);
    setBusy(true);
    setError(null);
    try {
      const lib = await reorderLibraryImagesInGas(
        reordered.map((x) => x.id),
        bucket,
      );
      setItems(lib[bucket]);
    } catch (err) {
      setError(err instanceof Error ? err.message : '調整順序失敗');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (item: ImageLibraryItem) => {
    if (busy) return;
    const confirmMsg = isBg
      ? `確定要刪除內建背景圖片「${item.label}」嗎？（已套用於範本的背景仍會保留引用直到更換）`
      : `確定要從常用圖庫刪除「${item.label}」嗎？（已引用此圖片的現有模板可能會無法顯示該圖片）`;
    if (!window.confirm(confirmMsg)) return;
    setBusy(true);
    setError(null);
    try {
      const lib = await deleteLibraryImageInGas(item.id, bucket);
      setItems(lib[bucket]);
    } catch (err) {
      setError(err instanceof Error ? err.message : `刪除${kindLabel}失敗`);
    } finally {
      setBusy(false);
    }
  };

  return {
    items,
    loading,
    busy,
    error,
    uploadFromEvent,
    sync,
    rename,
    move,
    remove,
  };
}
