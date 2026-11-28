import { useCallback, useRef, useState } from 'react';
import type { CleanroomClient } from '../worker/client';

const BLOCK = 200;

/**
 * Fetches rows from the worker in blocks of 200, only for the part of the table
 * that is visible. The full table never lives on the UI thread.
 */
export function useRowCache(client: CleanroomClient, version: number, rowCount: number) {
  const blocks = useRef(new Map<number, string[][]>());
  const pending = useRef(new Set<number>());
  const versionRef = useRef(version);
  const [tick, setTick] = useState(0);

  // Invalidate synchronously during render: child effects (the grid asking for rows)
  // run before this component's effects, so an effect-based reset would drop their requests.
  if (versionRef.current !== version) {
    versionRef.current = version;
    blocks.current = new Map();
    pending.current = new Set();
  }

  const ensureRange = useCallback(
    (start: number, end: number) => {
      if (rowCount === 0) return;
      const first = Math.max(0, Math.floor(start / BLOCK));
      const last = Math.min(Math.floor((rowCount - 1) / BLOCK), Math.floor(Math.max(start, end) / BLOCK));
      for (let b = first; b <= last; b++) {
        if (blocks.current.has(b) || pending.current.has(b)) continue;
        pending.current.add(b);
        const v = versionRef.current;
        client
          .rows(b * BLOCK, BLOCK)
          .then((rows) => {
            if (v !== versionRef.current) return; // stale response
            blocks.current.set(b, rows);
            pending.current.delete(b);
            // keep memory bounded on the UI side
            if (blocks.current.size > 60) {
              const oldest = blocks.current.keys().next().value;
              if (oldest !== undefined && oldest !== b) blocks.current.delete(oldest);
            }
            setTick((t) => t + 1);
          })
          .catch(() => pending.current.delete(b));
      }
    },
    [client, rowCount],
  );

  const getRow = useCallback((i: number): string[] | undefined => blocks.current.get(Math.floor(i / BLOCK))?.[i % BLOCK], []);

  return { getRow, ensureRange, tick };
}
