import { useEffect, useState } from 'react';
import { CONDITION_OPS, opNeedsValue } from '../core/conditions';
import type { Combine, Condition, ConditionOp } from '../core/types';

export interface DraftCondition {
  column: number;
  op: ConditionOp;
  value: string;
  caseSensitive: boolean;
}

interface Props {
  idPrefix: string;
  headers: string[];
  disabled?: boolean;
  applyLabel: string;
  tone: 'keep' | 'cut';
  onApply: (conditions: Condition[], combine: Combine) => void;
  initialOp?: ConditionOp;
}

const blank = (op: ConditionOp = 'contains'): DraftCondition => ({ column: 0, op, value: '', caseSensitive: false });

export function columnLabel(headers: string[], i: number) {
  const h = headers[i] ?? '';
  return `${i + 1} · ${h.trim() === '' ? '(unnamed)' : h}`;
}

export function ConditionBuilder({ idPrefix, headers, disabled, applyLabel, tone, onApply, initialOp }: Props) {
  const [rows, setRows] = useState<DraftCondition[]>([blank(initialOp)]);
  const [combine, setCombine] = useState<Combine>('and');
  const [local, setLocal] = useState<string | null>(null);

  // Keep column indexes valid when the table shape changes.
  useEffect(() => {
    setRows((rs) => rs.map((r) => (r.column >= headers.length ? { ...r, column: 0 } : r)));
  }, [headers.length]);

  const update = (i: number, patch: Partial<DraftCondition>) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, ...patch } : r)));

  const apply = () => {
    for (const r of rows) {
      if (opNeedsValue(r.op) && r.value === '' && !['equals', 'notEquals'].includes(r.op)) {
        setLocal('Fill in a value for every condition.');
        return;
      }
    }
    setLocal(null);
    onApply(
      rows.map((r) => ({
        column: r.column,
        columnName: headers[r.column] || `#${r.column + 1}`,
        op: r.op,
        value: opNeedsValue(r.op) ? r.value : undefined,
        caseSensitive: r.caseSensitive || undefined,
      })),
      combine,
    );
  };

  return (
    <div className={`cond cond--${tone}`}>
      {rows.map((r, i) => (
        <div className="cond-row" key={i} data-testid={`${idPrefix}-cond-${i}`}>
          {i > 0 && (
            <button type="button" className="cond-join" onClick={() => setCombine(combine === 'and' ? 'or' : 'and')} title="Toggle AND / OR">
              {combine.toUpperCase()}
            </button>
          )}
          <select aria-label="Column" value={r.column} onChange={(e) => update(i, { column: Number(e.target.value) })} disabled={disabled}>
            {headers.map((_, c) => (
              <option key={c} value={c}>
                {columnLabel(headers, c)}
              </option>
            ))}
          </select>
          <select aria-label="Operator" value={r.op} onChange={(e) => update(i, { op: e.target.value as ConditionOp })} disabled={disabled}>
            {CONDITION_OPS.map((o) => (
              <option key={o.op} value={o.op}>
                {o.label}
              </option>
            ))}
          </select>
          {opNeedsValue(r.op) && (
            <input
              aria-label="Value"
              className="cond-value"
              value={r.value}
              placeholder={r.op === 'regex' ? 'pattern, e.g. ^\\d{5}$' : ['gt', 'gte', 'lt', 'lte'].includes(r.op) ? 'number' : 'text'}
              onChange={(e) => update(i, { value: e.target.value })}
              onKeyDown={(e) => e.key === 'Enter' && apply()}
              disabled={disabled}
            />
          )}
          {opNeedsValue(r.op) && !['gt', 'gte', 'lt', 'lte'].includes(r.op) && (
            <label className="chip-toggle" title="Case-sensitive">
              <input type="checkbox" checked={r.caseSensitive} onChange={(e) => update(i, { caseSensitive: e.target.checked })} disabled={disabled} />
              Aa
            </label>
          )}
          {rows.length > 1 && (
            <button type="button" className="icon-btn" aria-label="Remove condition" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))}>
              ×
            </button>
          )}
        </div>
      ))}
      <div className="cond-actions">
        <button type="button" className="btn-ghost" onClick={() => setRows((rs) => [...rs, blank(initialOp)])} disabled={disabled}>
          + condition
        </button>
        {rows.length > 1 && (
          <span className="cond-combine">
            match
            <button type="button" className={combine === 'and' ? 'seg is-on' : 'seg'} onClick={() => setCombine('and')}>
              all
            </button>
            <button type="button" className={combine === 'or' ? 'seg is-on' : 'seg'} onClick={() => setCombine('or')}>
              any
            </button>
          </span>
        )}
        <button
          type="button"
          className={tone === 'cut' ? 'btn btn-cut' : 'btn'}
          onClick={apply}
          disabled={disabled || headers.length === 0}
          data-testid={`${idPrefix}-apply`}
        >
          {applyLabel}
        </button>
      </div>
      {local && <p className="field-error">{local}</p>}
    </div>
  );
}
