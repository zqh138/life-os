import { useSyncExternalStore } from 'react';
import { write } from '../../../api';
import type { LifeTreeMeta } from '../lib/types';

/**
 * 树附属信息（种子 / 根系校准）落库桥：编辑后防抖 500ms 保存到 SQLite。
 * 枝/叶/花/果的编辑不走这里——它们直接写 projects/actions 真表。
 * 所有变更都来自用户手动操作（AI 催芽也只在用户点"变成叶子"后才写），
 * 符合「AI 绝不自动写入」的铁律。
 *
 * API 服务偶尔不可用（机器睡眠唤醒、node --watch 重启窗口）时，保存会自动重试：
 * 指数退避最多 4 次，并在网络恢复 / 页面重新可见时立即补一次，
 * 不再把「下次编辑才重试」的丢数据风险留给用户。
 */

export type SaveStatus = 'idle' | 'saving' | 'saved' | 'error';

let status: SaveStatus = 'idle';
const statusListeners = new Set<() => void>();
let timer: ReturnType<typeof setTimeout> | null = null;
let latest: LifeTreeMeta | null = null;
let savedHintTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let retries = 0;
const MAX_RETRIES = 4;

function setStatus(next: SaveStatus) {
  status = next;
  for (const l of statusListeners) l();
}

function clearRetry() {
  retries = 0;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

/** 失败后指数退避自动重试：2s → 4s → 8s → 15s */
function scheduleRetry() {
  if (retries >= MAX_RETRIES || !latest) return;
  if (retryTimer) clearTimeout(retryTimer);
  const delay = Math.min(2000 * 2 ** retries, 15000);
  retries += 1;
  retryTimer = setTimeout(() => {
    void flush();
  }, delay);
}

async function flush() {
  if (!latest) return;
  const doc = latest;
  setStatus('saving');
  try {
    await write({ kind: 'life_tree.save', data: doc });
    clearRetry();
    setStatus('saved');
    if (savedHintTimer) clearTimeout(savedHintTimer);
    savedHintTimer = setTimeout(() => setStatus('idle'), 2000);
  } catch (e) {
    console.error('人生大树种子/根系保存失败，将自动重试', e);
    setStatus('error');
    scheduleRetry();
  }
}

/** 种子或根系滑块变更后防抖落库 */
export function scheduleMetaSave(meta: LifeTreeMeta) {
  latest = meta;
  clearRetry();
  if (timer) clearTimeout(timer);
  if (savedHintTimer) clearTimeout(savedHintTimer);
  setStatus('saving');
  timer = setTimeout(() => {
    void flush();
  }, 500);
}

/** 外部事件（网络恢复 / 页面重新可见）触发的立即补存 */
function retryNow() {
  if (status !== 'error' || !latest) return;
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  void flush();
}

if (typeof window !== 'undefined') {
  window.addEventListener('online', retryNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') retryNow();
  });
}

export function useTreeSaveStatus(): SaveStatus {
  return useSyncExternalStore(
    (onChange) => {
      statusListeners.add(onChange);
      return () => {
        statusListeners.delete(onChange);
      };
    },
    () => status,
    () => status,
  );
}
