import type { Summary } from '../worker/protocol';
import { fmtInt } from './format';

function Delta({ label, before, after, testId }: { label: string; before: number; after: number; testId: string }) {
  const diff = after - before;
  return (
    <div className="stat stat--delta" data-testid={testId}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">
        {diff !== 0 && <s className="stat-before">{fmtInt(before)}</s>}
        <b className="stat-after">{fmtInt(after)}</b>
      </span>
      <span className={`stat-diff${diff < 0 ? ' is-neg' : diff > 0 ? ' is-pos' : ''}`}>
        {diff === 0 ? '±0' : diff > 0 ? `+${fmtInt(diff)}` : `−${fmtInt(-diff)}`}
      </span>
    </div>
  );
}

function Count({ label, value, testId }: { label: string; value: number; testId: string }) {
  return (
    <div className={`stat${value > 0 ? ' is-hit' : ''}`} data-testid={testId}>
      <span className="stat-label">{label}</span>
      <b className="stat-value">{fmtInt(value)}</b>
    </div>
  );
}

export function StatsBar({ summary }: { summary: Summary }) {
  const t = summary.totals;
  return (
    <div className="stats" aria-label="Before and after statistics">
      <Delta label="Rows" before={summary.original.rows} after={summary.rowCount} testId="stat-rows" />
      <Delta label="Columns" before={summary.original.cols} after={summary.headers.length} testId="stat-cols" />
      <Count label="Dupes removed" value={t.duplicatesRemoved} testId="stat-dupes" />
      <Count label="Blank rows" value={t.blankRowsRemoved} testId="stat-blank-rows" />
      <Count label="Blank cols" value={t.blankColumnsRemoved + t.columnsRemoved} testId="stat-blank-cols" />
      <Count label="Cells trimmed" value={t.cellsTrimmed} testId="stat-trimmed" />
      <Count label="Headers fixed" value={t.headersChanged} testId="stat-headers" />
      <Count label="Filtered / deleted" value={t.rowsFilteredOut + t.rowsDeleted} testId="stat-deleted" />
    </div>
  );
}
