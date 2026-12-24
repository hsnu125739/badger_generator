import { useEffect, useRef } from 'react';
import type { BadgeConfig, PrintConfig } from '../types.ts';

type CommitBadgeFn = (
  updater: (prev: BadgeConfig) => BadgeConfig,
  printConfigPatch?: Partial<PrintConfig>,
  replaceLast?: boolean,
) => void;

/**
 * 集中管理滑桿／連續微調的復原步驟合併：
 * - 單次指標拖曳內的多筆變更只佔 1 筆 Undo 記錄
 * - 短時間內連續鍵盤／數值微調依 coalesceKey 自動合併
 * - 外部 Undo/Redo 或非本 hook 產生的快照變動時自動重置合併狀態
 */
export function useCoalescedCommit(
  badgeConfig: BadgeConfig,
  onCommitBadgeConfig: CommitBadgeFn,
) {
  const lastEditRef = useRef<{ key: string; at: number } | null>(null);
  const activeDragRef = useRef<{ key: string; pushed: boolean } | null>(null);
  const pendingOwnSnapshotsRef = useRef<Set<BadgeConfig>>(new Set());

  const startScrub = (key: string) => {
    activeDragRef.current = { key, pushed: false };
  };

  const endScrub = (key?: string) => {
    if (!key || activeDragRef.current?.key === key) {
      activeDragRef.current = null;
    }
    if (!key || lastEditRef.current?.key === key) {
      lastEditRef.current = null;
    }
  };

  const isScrubbing = (key: string) => activeDragRef.current?.key === key;

  const clearCoalesce = () => {
    lastEditRef.current = null;
  };

  useEffect(() => {
    const clearAll = () => endScrub();
    window.addEventListener('pointerup', clearAll);
    window.addEventListener('pointercancel', clearAll);
    window.addEventListener('blur', clearAll);
    return () => {
      window.removeEventListener('pointerup', clearAll);
      window.removeEventListener('pointercancel', clearAll);
      window.removeEventListener('blur', clearAll);
    };
  }, []);

  useEffect(() => {
    const pending = pendingOwnSnapshotsRef.current;
    if (pending.has(badgeConfig)) {
      for (const snap of pending) {
        pending.delete(snap);
        if (snap === badgeConfig) break;
      }
      return;
    }
    pending.clear();
    activeDragRef.current = null;
    lastEditRef.current = null;
  }, [badgeConfig]);

  const commitCoalesced = (
    updater: (prev: BadgeConfig) => BadgeConfig,
    coalesceKey?: string,
    options?: { windowMs?: number; dragOnly?: boolean },
  ) => {
    const now = Date.now();
    const drag = activeDragRef.current;
    const inActiveDrag = coalesceKey !== undefined && drag !== null && drag.key === coalesceKey;
    const last = lastEditRef.current;
    const windowMs = options?.windowMs ?? 500;
    const dragOnly = options?.dragOnly === true;
    const canCoalesce = inActiveDrag
      ? drag.pushed
      : coalesceKey !== undefined &&
        !dragOnly &&
        last !== null &&
        last.key === coalesceKey &&
        now - last.at < windowMs;

    let nextSnapshot: BadgeConfig | null = null;
    onCommitBadgeConfig(
      (prev) => {
        const next = updater(prev);
        if (next === prev) return prev;
        nextSnapshot = next;
        pendingOwnSnapshotsRef.current.add(next);
        return next;
      },
      undefined,
      canCoalesce,
    );

    if (nextSnapshot) {
      if (inActiveDrag) drag.pushed = true;
      lastEditRef.current =
        coalesceKey && (inActiveDrag || !dragOnly) ? { key: coalesceKey, at: now } : null;
    } else if (!inActiveDrag) {
      lastEditRef.current = null;
    }
  };

  return {
    startScrub,
    endScrub,
    isScrubbing,
    clearCoalesce,
    commitCoalesced,
  };
}
