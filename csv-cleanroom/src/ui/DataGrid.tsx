import { useVirtualizer } from '@tanstack/react-virtual';
import { useEffect, useMemo, useRef, useState } from 'react';

const ROW_H = 26;
const HEAD_H = 40;
const MIN_W = 72;
const MAX_W = 300;
const CHAR_W = 7.4;
/**
 * Browsers cap element height (~33.5M px in Chromium, ~17.9M px in Firefox), so the
 * virtualized preview shows at most this many rows at once and pages beyond that.
 * Processing and export always cover every row.
 */
export const PREVIEW_WINDOW = 500_000;

export interface SortState {
  column: number;
  direction: 'asc' | 'desc';
}

interface Props {
  headers: string[];
  rowCount: number;
  version: number;
  tick: number;
  getRow: (i: number) => string[] | undefined;
  ensureRange: (start: number, end: number) => void;
  sort: SortState | null;
  onHeaderClick?: (column: number) => void;
  disabled?: boolean;
}

const WIDE = /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60\uffe0-\uffe6]/g;
/** Approximate display width in monospace cells (CJK / full-width characters count double). */
function visualLength(s: string) {
  const wide = s.match(WIDE);
  return s.length + (wide ? wide.length : 0);
}

function renderCell(v: string) {
  if (v === '') return <span className="cell-empty">·</span>;
  const shown = v.length > 400 ? v.slice(0, 400) + '…' : v;
  const text = shown.replace(/\r?\n/g, '↵');
  const padded = v !== v.trim();
  return padded ? (
    <span className="cell-ws" title="Leading or trailing whitespace">
      {text}
    </span>
  ) : (
    text
  );
}

export function DataGrid({
  headers,
  rowCount: totalRows,
  version,
  tick,
  getRow: getAbsRow,
  ensureRange: ensureAbsRange,
  sort,
  onHeaderClick,
  disabled,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [page, setPage] = useState(0);
  const pages = Math.max(1, Math.ceil(totalRows / PREVIEW_WINDOW));
  const curPage = Math.min(page, pages - 1);
  const offset = curPage * PREVIEW_WINDOW;
  const rowCount = Math.min(PREVIEW_WINDOW, totalRows - offset);
  const getRow = (i: number) => getAbsRow(offset + i);
  const rowNumW = Math.max(52, String(totalRows).length * 8 + 22);

  // Column widths from the header and the first loaded block of rows.
  const firstLoaded = getRow(0) !== undefined;
  const widths = useMemo(() => {
    const sample: string[][] = [];
    for (let i = 0; i < Math.min(rowCount, 200); i++) {
      const r = getRow(i);
      if (r) sample.push(r);
    }
    return headers.map((h, c) => {
      let len = Math.max(visualLength(h) + 4, 6);
      for (const r of sample) len = Math.max(len, Math.min(60, visualLength(r[c] ?? '')));
      return Math.round(Math.min(MAX_W, Math.max(MIN_W, len * CHAR_W + 18)));
    });
    // widths are recomputed per table version / first block, not on every row fetch
  }, [headers, version, firstLoaded]);

  const rowV = useVirtualizer({
    count: rowCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_H,
    overscan: 12,
    scrollPaddingStart: HEAD_H,
  });
  const colV = useVirtualizer({
    horizontal: true,
    count: headers.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (i) => widths[i] ?? 120,
    overscan: 3,
  });

  useEffect(() => {
    colV.measure();
  }, [widths, colV]);

  // Reset scroll position when a new file is loaded.
  const headerKey = headers.join('\u0001');
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [headerKey]);

  const vRows = rowV.getVirtualItems();
  const vCols = colV.getVirtualItems();
  const firstRow = vRows[0]?.index ?? 0;
  const lastRow = vRows[vRows.length - 1]?.index ?? 0;
  useEffect(() => {
    ensureAbsRange(offset + firstRow, offset + lastRow);
  }, [firstRow, lastRow, ensureAbsRange, version, offset]);

  const goPage = (p: number) => {
    setPage(p);
    scrollRef.current?.scrollTo({ top: 0 });
  };

  const totalW = rowNumW + colV.getTotalSize();
  const totalH = HEAD_H + rowV.getTotalSize();

  return (
    <>
      {pages > 1 && (
        <div className="grid-pager" data-testid="grid-pager">
          <button type="button" className="icon-btn" onClick={() => goPage(curPage - 1)} disabled={curPage === 0} aria-label="Previous rows">
            ‹
          </button>
          <span>
            rows {(offset + 1).toLocaleString('en-US')}–{(offset + rowCount).toLocaleString('en-US')} of {totalRows.toLocaleString('en-US')}
          </span>
          <button type="button" className="icon-btn" onClick={() => goPage(curPage + 1)} disabled={curPage >= pages - 1} aria-label="Next rows">
            ›
          </button>
        </div>
      )}
      <div className="grid-scroll" ref={scrollRef} data-testid="grid" role="grid" aria-rowcount={totalRows + 1} aria-colcount={headers.length} data-tick={tick}>
        <div className="grid-inner" style={{ width: totalW, height: totalH }}>
          <div className="grid-head" style={{ width: totalW, height: HEAD_H }} role="row">
            <div className="grid-corner" style={{ width: rowNumW, height: HEAD_H }}>
              #
            </div>
            {vCols.map((vc) => {
              const c = vc.index;
              const name = headers[c];
              const active = sort?.column === c;
              return (
                <button
                  type="button"
                  key={vc.key}
                  role="columnheader"
                  className={`grid-hcell${active ? ' is-sorted' : ''}`}
                  style={{ left: rowNumW + vc.start, width: vc.size, height: HEAD_H }}
                  onClick={() => onHeaderClick?.(c)}
                  disabled={disabled}
                  title={`${name || '(unnamed)'} — click to sort`}
                  aria-sort={active ? (sort!.direction === 'asc' ? 'ascending' : 'descending') : 'none'}
                >
                  <span className="hcell-idx">{c + 1}</span>
                  <span className={`hcell-name${name.trim() === '' ? ' is-blank' : ''}`}>{name.trim() === '' ? '(unnamed)' : name}</span>
                  <span className="hcell-sort" aria-hidden>
                    {active ? (sort!.direction === 'asc' ? '▲' : '▼') : '↕'}
                  </span>
                </button>
              );
            })}
          </div>
          {vRows.map((vr) => {
            const row = getRow(vr.index);
            return (
              <div
                key={vr.key}
                className={`grid-row${vr.index % 2 ? ' is-odd' : ''}`}
                role="row"
                aria-rowindex={offset + vr.index + 2}
                style={{ transform: `translateY(${HEAD_H + vr.start}px)`, height: ROW_H, width: totalW }}
              >
                <div className="grid-rownum" style={{ width: rowNumW }}>
                  {offset + vr.index + 1}
                </div>
                {vCols.map((vc) => (
                  <div key={vc.key} className="grid-cell" role="gridcell" style={{ left: rowNumW + vc.start, width: vc.size }}>
                    {row ? renderCell(row[vc.index] ?? '') : <span className="cell-loading" />}
                  </div>
                ))}
              </div>
            );
          })}
          {rowCount === 0 && headers.length > 0 && (
            <div className="grid-empty" style={{ top: HEAD_H + 24 }}>
              No rows left. Undo the last step or reset.
            </div>
          )}
        </div>
      </div>
    </>
  );
}
