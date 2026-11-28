import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { createPool } from './lib/engine';
import { CancelledError, ProcessingError } from './lib/errors';
import { computeSavings } from './lib/format';
import { outputFilename } from './lib/filename';
import type { ErrorCode, ProcessResult, Settings, Stage } from './lib/types';
import type { WorkerPool } from './lib/workerPool';

export interface ItemResult extends Omit<ProcessResult, 'data'> {
  blob: Blob;
  url: string;
  size: number;
  filename: string;
}

export interface QueueItem {
  id: string;
  file: File;
  name: string;
  size: number;
  originalUrl: string;
  status: 'queued' | 'processing' | 'done' | 'error';
  stage: Stage;
  result: ItemResult | null;
  error: { code: ErrorCode; message: string } | null;
  /** explicit user choice; null = follow the global "keep original if larger" setting */
  choice: 'original' | 'output' | null;
  version: number;
}

type Action =
  | { type: 'add'; items: QueueItem[] }
  | { type: 'requeue'; versions: Record<string, number> }
  | { type: 'stage'; id: string; version: number; stage: Stage }
  | { type: 'done'; id: string; version: number; result: ItemResult }
  | { type: 'error'; id: string; version: number; code: ErrorCode; message: string }
  | { type: 'choice'; id: string; choice: QueueItem['choice'] }
  | { type: 'remove'; id: string }
  | { type: 'clear' };

function reducer(state: QueueItem[], action: Action): QueueItem[] {
  switch (action.type) {
    case 'add':
      return [...state, ...action.items];
    case 'requeue':
      return state.map((it) =>
        it.id in action.versions
          ? { ...it, status: 'queued', stage: 'queued', error: null, version: action.versions[it.id] }
          : it,
      );
    case 'stage':
      return state.map((it) =>
        it.id === action.id && it.version === action.version
          ? { ...it, status: 'processing', stage: action.stage }
          : it,
      );
    case 'done':
      return state.map((it) =>
        it.id === action.id && it.version === action.version
          ? { ...it, status: 'done', stage: 'done', result: action.result, error: null }
          : it,
      );
    case 'error':
      return state.map((it) =>
        it.id === action.id && it.version === action.version
          ? { ...it, status: 'error', stage: 'done', result: null, error: { code: action.code, message: action.message } }
          : it,
      );
    case 'choice':
      return state.map((it) => (it.id === action.id ? { ...it, choice: action.choice } : it));
    case 'remove':
      return state.filter((it) => it.id !== action.id);
    case 'clear':
      return [];
  }
}

let idCounter = 0;
const newId = () => `f${Date.now().toString(36)}${(idCounter++).toString(36)}`;

/** Should this item deliver the original file instead of the re-encoded one? */
export function usesOriginal(item: QueueItem, settings: Settings): boolean {
  if (!item.result) return false;
  if (item.choice) return item.choice === 'original';
  return settings.keepOriginalIfLarger && item.result.size > item.size;
}

export function deliverable(item: QueueItem, settings: Settings): { name: string; blob: Blob } | null {
  if (item.status !== 'done' || !item.result) return null;
  return usesOriginal(item, settings)
    ? { name: item.name, blob: item.file }
    : { name: item.result.filename, blob: item.result.blob };
}

export function useQueue(settings: Settings) {
  const [items, dispatch] = useReducer(reducer, []);
  const poolRef = useRef<WorkerPool | null>(null);
  const jobs = useRef(new Map<string, number>()); // item id -> pool job id
  const versions = useRef(new Map<string, number>()); // item id -> latest version
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;

  const pool = useCallback(() => (poolRef.current ??= createPool()), []);

  useEffect(
    () => () => {
      poolRef.current?.destroy();
      poolRef.current = null;
      for (const it of itemsRef.current) {
        URL.revokeObjectURL(it.originalUrl);
        if (it.result) URL.revokeObjectURL(it.result.url);
      }
    },
    [],
  );

  const run = useCallback(
    (item: QueueItem, version: number) => {
      const prev = jobs.current.get(item.id);
      if (prev !== undefined) pool().cancel(prev);
      const s = settingsRef.current;
      const { jobId, promise } = pool().submit(
        item.file,
        item.name,
        { format: s.format, quality: s.quality, resize: s.resize },
        (stage) => dispatch({ type: 'stage', id: item.id, version, stage }),
      );
      jobs.current.set(item.id, jobId);
      promise.then(
        (r: ProcessResult) => {
          if (jobs.current.get(item.id) === jobId) jobs.current.delete(item.id);
          if (versions.current.get(item.id) !== version) return; // stale or removed
          const blob = new Blob([r.data], { type: r.mime });
          const { data: _data, ...meta } = r;
          void _data;
          // Free the previous output URL for this item, if any.
          const old = itemsRef.current.find((x) => x.id === item.id)?.result;
          if (old) URL.revokeObjectURL(old.url);
          dispatch({
            type: 'done',
            id: item.id,
            version,
            result: {
              ...meta,
              blob,
              size: blob.size,
              url: URL.createObjectURL(blob),
              filename: outputFilename(item.name, r.format),
            },
          });
        },
        (e: Error) => {
          if (e instanceof CancelledError) return;
          if (jobs.current.get(item.id) === jobId) jobs.current.delete(item.id);
          const code = e instanceof ProcessingError ? e.code : 'encode';
          dispatch({ type: 'error', id: item.id, version, code, message: e.message });
        },
      );
    },
    [pool],
  );

  const addFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      const fresh: QueueItem[] = files.map((file) => ({
        id: newId(),
        file,
        name: file.name || 'image',
        size: file.size,
        originalUrl: URL.createObjectURL(file),
        status: 'queued',
        stage: 'queued',
        result: null,
        error: null,
        choice: null,
        version: 0,
      }));
      fresh.forEach((it) => versions.current.set(it.id, 0));
      dispatch({ type: 'add', items: fresh });
      fresh.forEach((it) => run(it, 0));
    },
    [run],
  );

  const reprocess = useCallback(
    (ids?: string[]) => {
      const targets = itemsRef.current.filter((it) => !ids || ids.includes(it.id));
      if (targets.length === 0) return;
      const next: Record<string, number> = {};
      for (const it of targets) {
        const v = (versions.current.get(it.id) ?? 0) + 1;
        versions.current.set(it.id, v);
        next[it.id] = v;
      }
      dispatch({ type: 'requeue', versions: next });
      targets.forEach((it) => run(it, next[it.id]));
    },
    [run],
  );

  const remove = useCallback(
    (id: string) => {
      const it = itemsRef.current.find((x) => x.id === id);
      const job = jobs.current.get(id);
      if (job !== undefined) poolRef.current?.cancel(job);
      jobs.current.delete(id);
      versions.current.delete(id);
      if (it) {
        URL.revokeObjectURL(it.originalUrl);
        if (it.result) URL.revokeObjectURL(it.result.url);
      }
      dispatch({ type: 'remove', id });
    },
    [],
  );

  const clear = useCallback(() => {
    for (const it of itemsRef.current) {
      const job = jobs.current.get(it.id);
      if (job !== undefined) poolRef.current?.cancel(job);
      URL.revokeObjectURL(it.originalUrl);
      if (it.result) URL.revokeObjectURL(it.result.url);
    }
    jobs.current.clear();
    versions.current.clear();
    dispatch({ type: 'clear' });
  }, []);

  const setChoice = useCallback((id: string, choice: QueueItem['choice']) => {
    dispatch({ type: 'choice', id, choice });
  }, []);

  const summary = useMemo(() => {
    let original = 0;
    let output = 0;
    let done = 0;
    let failed = 0;
    let busy = 0;
    for (const it of items) {
      if (it.status === 'done' && it.result) {
        done++;
        original += it.size;
        output += usesOriginal(it, settings) ? it.size : it.result.size;
      } else if (it.status === 'error') failed++;
      else busy++;
    }
    return { original, output, done, failed, busy, total: items.length, savings: computeSavings(original, output) };
  }, [items, settings]);

  return { items, addFiles, reprocess, remove, clear, setChoice, summary };
}
