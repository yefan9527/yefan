import { useEffect, useState, type ReactNode } from 'react';
import { delimiterLabel } from '../core/delimiter';
import { SUPPORTED_ENCODINGS, type EncodingId } from '../core/encoding';
import type { CleanHeadersOptions, Combine, Condition, Delimiter, SortMode, Step } from '../core/types';
import type { Summary } from '../worker/protocol';
import { columnLabel, ConditionBuilder } from './ConditionBuilder';
import { fmtBytes } from './format';

export function Panel({
  title,
  tag,
  children,
  defaultOpen = true,
  testId,
}: {
  title: string;
  tag?: string;
  children: ReactNode;
  defaultOpen?: boolean;
  testId?: string;
}) {
  return (
    <details className="panel" open={defaultOpen} data-testid={testId}>
      <summary>
        <span className="panel-title">{title}</span>
        {tag && <span className="panel-tag">{tag}</span>}
      </summary>
      <div className="panel-body">{children}</div>
    </details>
  );
}

// ------------------------------------------------------------------ import

export interface LoadSettings {
  encoding: EncodingId | 'auto';
  delimiter: Delimiter | 'auto';
  hasHeader: boolean;
}

export function ImportPanel({
  summary,
  settings,
  disabled,
  onReparse,
}: {
  summary: Summary;
  settings: LoadSettings;
  disabled?: boolean;
  onReparse: (s: LoadSettings) => void;
}) {
  const [s, setS] = useState(settings);
  useEffect(() => setS(settings), [settings]);
  const f = summary.file;
  const changed = s.encoding !== settings.encoding || s.delimiter !== settings.delimiter || s.hasHeader !== settings.hasHeader;
  return (
    <Panel title="Source" tag={fmtBytes(f.bytes)} testId="panel-source">
      <dl className="kv">
        <dt>Encoding</dt>
        <dd data-testid="detected-encoding">
          {f.encoding}
          <small>{f.encodingOverridden ? ' (manual)' : ` · ${f.encodingGuess.confidence}`}</small>
        </dd>
        <dt>Delimiter</dt>
        <dd data-testid="detected-delimiter">
          {delimiterLabel(f.delimiter)}
          <small>{f.delimiterDetected ? ' · auto' : ' (manual)'}</small>
        </dd>
        <dt>Timing</dt>
        <dd>
          read {f.timings.readMs} ms · decode {f.timings.decodeMs} ms · parse {f.timings.parseMs} ms
        </dd>
      </dl>
      {!f.encodingOverridden && <p className="hint">{f.encodingGuess.reason}.</p>}
      {f.replacementChars > 0 && (
        <p className="warn" data-testid="warn-replacement">
          {f.replacementChars.toLocaleString()} invalid byte sequence(s) were replaced with “�”. Try another encoding below.
        </p>
      )}
      {f.issueCount > 0 && (
        <p className="warn">
          Parser reported {f.issueCount} issue(s), e.g. row {f.issues[0].row}: {f.issues[0].message}
        </p>
      )}
      {f.raggedRows > 0 && <p className="hint">{f.raggedRows.toLocaleString()} row(s) had a different number of fields than the header and were padded.</p>}
      <div className="field-grid">
        <label>
          Encoding
          <select
            value={s.encoding}
            onChange={(e) => setS({ ...s, encoding: e.target.value as LoadSettings['encoding'] })}
            data-testid="select-encoding"
            disabled={disabled}
          >
            <option value="auto">Auto-detect</option>
            {SUPPORTED_ENCODINGS.map((e) => (
              <option key={e.id} value={e.id}>
                {e.label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Delimiter
          <select
            value={s.delimiter}
            onChange={(e) => setS({ ...s, delimiter: e.target.value as LoadSettings['delimiter'] })}
            data-testid="select-delimiter"
            disabled={disabled}
          >
            <option value="auto">Auto-detect</option>
            {([',', ';', '\t', '|'] as const).map((d) => (
              <option key={d} value={d}>
                {delimiterLabel(d)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="check">
        <input type="checkbox" checked={s.hasHeader} onChange={(e) => setS({ ...s, hasHeader: e.target.checked })} disabled={disabled} />
        First row is the header
      </label>
      <button type="button" className="btn-ghost" disabled={disabled || !changed} onClick={() => onReparse(s)} data-testid="reparse">
        Re-read file with these settings
      </button>
      {changed && <p className="hint">Re-reading clears the step list.</p>}
    </Panel>
  );
}

// ------------------------------------------------------------------ quick clean

export function CleanPanel({ disabled, onStep }: { disabled?: boolean; onStep: (s: Step) => void }) {
  const [h, setH] = useState<CleanHeadersOptions>({ trim: true, collapseWhitespace: true, snakeCase: false, dedupe: true, fillEmpty: true });
  const [collapse, setCollapse] = useState(false);
  const [onlyUnnamed, setOnlyUnnamed] = useState(false);
  const opt = (k: keyof CleanHeadersOptions, label: string) => (
    <label className="check">
      <input type="checkbox" checked={h[k]} onChange={(e) => setH({ ...h, [k]: e.target.checked })} disabled={disabled} />
      {label}
    </label>
  );
  return (
    <Panel title="Clean" tag="structure" testId="panel-clean">
      <div className="action-row">
        <button type="button" className="btn" disabled={disabled} onClick={() => onStep({ kind: 'removeBlankRows' })} data-testid="btn-blank-rows">
          Remove blank rows
        </button>
        <button
          type="button"
          className="btn"
          disabled={disabled}
          onClick={() => onStep({ kind: 'removeBlankColumns', onlyUnnamed })}
          data-testid="btn-blank-cols"
        >
          Remove blank columns
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={onlyUnnamed} onChange={(e) => setOnlyUnnamed(e.target.checked)} disabled={disabled} />
        Only columns that also have no header name
      </label>
      <hr />
      <div className="action-row">
        <button
          type="button"
          className="btn"
          disabled={disabled}
          onClick={() => onStep({ kind: 'trimCells', collapseWhitespace: collapse || undefined })}
          data-testid="btn-trim"
        >
          Trim cell whitespace
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={collapse} onChange={(e) => setCollapse(e.target.checked)} disabled={disabled} />
        Also collapse inner runs of spaces / line breaks
      </label>
      <hr />
      <div className="opt-grid">
        {opt('trim', 'Trim')}
        {opt('collapseWhitespace', 'Collapse spaces')}
        {opt('snakeCase', 'snake_case')}
        {opt('dedupe', 'Dedupe names')}
        {opt('fillEmpty', 'Name empty headers')}
      </div>
      <button type="button" className="btn" disabled={disabled} onClick={() => onStep({ kind: 'cleanHeaders', options: h })} data-testid="btn-headers">
        Clean header names
      </button>
    </Panel>
  );
}

// ------------------------------------------------------------------ dedupe

export function DedupePanel({ headers, disabled, onStep }: { headers: string[]; disabled?: boolean; onStep: (s: Step) => void }) {
  const [keys, setKeys] = useState<number[]>([]);
  const [trim, setTrim] = useState(true);
  const [ci, setCi] = useState(false);
  useEffect(() => setKeys([]), [headers]);
  const toggle = (c: number) => setKeys((k) => (k.includes(c) ? k.filter((x) => x !== c) : [...k, c].sort((a, b) => a - b)));
  return (
    <Panel title="Duplicates" tag={keys.length ? `${keys.length} key col` : 'whole row'} testId="panel-dedupe">
      <p className="hint">Keeps the first occurrence. Pick key columns to compare only those; leave none selected to compare entire rows.</p>
      <div className="key-list" role="group" aria-label="Key columns">
        {headers.map((_, c) => (
          <label key={c} className={`key-chip${keys.includes(c) ? ' is-on' : ''}`}>
            <input type="checkbox" checked={keys.includes(c)} onChange={() => toggle(c)} disabled={disabled} />
            {columnLabel(headers, c)}
          </label>
        ))}
      </div>
      <label className="check">
        <input type="checkbox" checked={trim} onChange={(e) => setTrim(e.target.checked)} disabled={disabled} />
        Ignore leading/trailing spaces
      </label>
      <label className="check">
        <input type="checkbox" checked={ci} onChange={(e) => setCi(e.target.checked)} disabled={disabled} data-testid="dedupe-ci" />
        Case-insensitive
      </label>
      <button
        type="button"
        className="btn btn-cut"
        disabled={disabled}
        data-testid="btn-dedupe"
        onClick={() =>
          onStep({
            kind: 'dedupe',
            options: {
              keyColumns: keys.length ? keys : undefined,
              keyColumnNames: keys.length ? keys.map((k) => headers[k] || `#${k + 1}`) : undefined,
              trim,
              caseInsensitive: ci,
            },
          })
        }
      >
        Remove duplicates
      </button>
    </Panel>
  );
}

// ------------------------------------------------------------------ sort

export function SortPanel({
  headers,
  disabled,
  onSort,
}: {
  headers: string[];
  disabled?: boolean;
  onSort: (column: number, direction: 'asc' | 'desc', mode: SortMode) => void;
}) {
  const [col, setCol] = useState(0);
  const [dir, setDir] = useState<'asc' | 'desc'>('asc');
  const [mode, setMode] = useState<SortMode>('auto');
  useEffect(() => setCol((c) => (c < headers.length ? c : 0)), [headers.length]);
  return (
    <Panel title="Sort" tag="click headers too" defaultOpen={false} testId="panel-sort">
      <div className="field-grid">
        <label>
          Column
          <select value={col} onChange={(e) => setCol(Number(e.target.value))} disabled={disabled}>
            {headers.map((_, c) => (
              <option key={c} value={c}>
                {columnLabel(headers, c)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Compare as
          <select value={mode} onChange={(e) => setMode(e.target.value as SortMode)} disabled={disabled}>
            <option value="auto">Numbers, then text</option>
            <option value="text">Text only (natural)</option>
          </select>
        </label>
      </div>
      <div className="action-row">
        <span className="seg-group">
          <button type="button" className={dir === 'asc' ? 'seg is-on' : 'seg'} onClick={() => setDir('asc')}>
            ▲ Asc
          </button>
          <button type="button" className={dir === 'desc' ? 'seg is-on' : 'seg'} onClick={() => setDir('desc')}>
            ▼ Desc
          </button>
        </span>
        <button type="button" className="btn" disabled={disabled || !headers.length} onClick={() => onSort(col, dir, mode)} data-testid="btn-sort">
          Sort
        </button>
      </div>
      <p className="hint">Stable sort. Empty cells always go last. “1,250.00”, “$3” and “12%” count as numbers.</p>
    </Panel>
  );
}

// ------------------------------------------------------------------ filter & delete rules

export function FilterPanel({ headers, disabled, onApply }: { headers: string[]; disabled?: boolean; onApply: (c: Condition[], combine: Combine) => void }) {
  return (
    <Panel title="Filter" tag="keep matching" defaultOpen={false} testId="panel-filter">
      <ConditionBuilder idPrefix="filter" headers={headers} disabled={disabled} applyLabel="Keep matching rows" tone="keep" onApply={onApply} />
      <p className="hint">Text tests ignore surrounding spaces and case (toggle Aa). Number tests skip non-numeric cells.</p>
    </Panel>
  );
}

export function DeleteRulesPanel({
  headers,
  disabled,
  onApply,
}: {
  headers: string[];
  disabled?: boolean;
  onApply: (c: Condition[], combine: Combine) => void;
}) {
  return (
    <Panel title="Delete rules" tag="drop matching" defaultOpen={false} testId="panel-delete">
      <ConditionBuilder
        idPrefix="delete"
        headers={headers}
        disabled={disabled}
        applyLabel="Delete matching rows"
        tone="cut"
        onApply={onApply}
        initialOp="contains"
      />
      <p className="hint">Every applied rule becomes a step in the log, so rules stack and each one can be undone.</p>
    </Panel>
  );
}

// ------------------------------------------------------------------ export

export interface ExportSettings {
  delimiter: string;
  bom: boolean;
  newline: '\r\n' | '\n';
  quoteAll: boolean;
  fileName: string;
}

export function ExportPanel({
  settings,
  onChange,
  disabled,
  onExport,
  rowCount,
}: {
  settings: ExportSettings;
  onChange: (s: ExportSettings) => void;
  disabled?: boolean;
  onExport: () => void;
  rowCount: number;
}) {
  const s = settings;
  return (
    <Panel title="Export" tag="UTF-8" testId="panel-export">
      <div className="field-grid">
        <label>
          Delimiter
          <select value={s.delimiter} onChange={(e) => onChange({ ...s, delimiter: e.target.value })} data-testid="export-delimiter">
            {[',', ';', '\t', '|'].map((d) => (
              <option key={d} value={d}>
                {delimiterLabel(d)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Line endings
          <select value={s.newline} onChange={(e) => onChange({ ...s, newline: e.target.value as ExportSettings['newline'] })}>
            <option value={'\r\n'}>CRLF (Windows / RFC 4180)</option>
            <option value={'\n'}>LF (Unix)</option>
          </select>
        </label>
      </div>
      <label>
        File name
        <input value={s.fileName} onChange={(e) => onChange({ ...s, fileName: e.target.value })} data-testid="export-filename" />
      </label>
      <label className="check">
        <input type="checkbox" checked={s.bom} onChange={(e) => onChange({ ...s, bom: e.target.checked })} data-testid="export-bom" />
        Add UTF-8 BOM (Excel opens accents &amp; CJK correctly)
      </label>
      <label className="check">
        <input type="checkbox" checked={s.quoteAll} onChange={(e) => onChange({ ...s, quoteAll: e.target.checked })} />
        Quote every field
      </label>
      <button type="button" className="btn btn-primary" disabled={disabled} onClick={onExport} data-testid="btn-export">
        Download cleaned CSV · {rowCount.toLocaleString('en-US')} rows
      </button>
    </Panel>
  );
}
