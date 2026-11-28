import type { Summary } from '../worker/protocol';
import type { StepStats } from '../core/types';
import { fmtInt, fmtMs, pad2 } from './format';

function effect(s: StepStats): string {
  const parts: string[] = [];
  if (s.duplicatesRemoved !== undefined) parts.push(`−${fmtInt(s.duplicatesRemoved)} duplicate rows`);
  if (s.blankRowsRemoved !== undefined) parts.push(`−${fmtInt(s.blankRowsRemoved)} blank rows`);
  if (s.blankColumnsRemoved !== undefined) parts.push(`−${fmtInt(s.blankColumnsRemoved)} blank columns`);
  if (s.columnsRemoved !== undefined) parts.push(`−${fmtInt(s.columnsRemoved)} columns`);
  if (s.cellsTrimmed !== undefined) parts.push(`${fmtInt(s.cellsTrimmed)} cells trimmed`);
  if (s.headersChanged !== undefined) parts.push(`${fmtInt(s.headersChanged)} headers renamed`);
  if (s.rowsFilteredOut !== undefined) parts.push(`−${fmtInt(s.rowsFilteredOut)} rows filtered out`);
  if (s.rowsDeleted !== undefined) parts.push(`−${fmtInt(s.rowsDeleted)} rows deleted`);
  if (!parts.length) parts.push(`${fmtInt(s.rowsAfter)} rows reordered`);
  return parts.join(' · ');
}

export function OpLog({ summary, disabled, onUndo, onReset }: { summary: Summary; disabled?: boolean; onUndo: () => void; onReset: () => void }) {
  const steps = summary.steps;
  return (
    <section className="oplog" aria-label="Operation log">
      <header className="oplog-head">
        <h2>Steps</h2>
        <div className="oplog-actions">
          <button
            type="button"
            className="btn-ghost"
            onClick={onUndo}
            disabled={disabled || !steps.length}
            data-testid="btn-undo"
            title="Undo last step (Ctrl+Z)"
          >
            ↶ Undo
          </button>
          <button type="button" className="btn-ghost" onClick={onReset} disabled={disabled || !steps.length} data-testid="btn-reset">
            Reset
          </button>
        </div>
      </header>
      <ol className="oplog-list" data-testid="oplog">
        <li className="oplog-item oplog-item--origin">
          <span className="oplog-num">00</span>
          <div>
            <p className="oplog-desc">Loaded {summary.file.name}</p>
            <p className="oplog-meta">
              {fmtInt(summary.original.rows)} rows × {summary.original.cols} cols · {summary.file.encoding}
            </p>
          </div>
        </li>
        {steps.map((s, i) => (
          <li className="oplog-item" key={i} data-testid="oplog-step">
            <span className="oplog-num">{pad2(i + 1)}</span>
            <div>
              <p className="oplog-desc">{s.description}</p>
              <p className="oplog-meta">
                {effect(s.stats)} → {fmtInt(s.stats.rowsAfter)} × {s.stats.colsAfter} · {fmtMs(s.stats.durationMs)}
              </p>
            </div>
          </li>
        ))}
        {!steps.length && <li className="oplog-empty">No steps yet. Every action you apply is recorded here and can be undone.</li>}
      </ol>
    </section>
  );
}
