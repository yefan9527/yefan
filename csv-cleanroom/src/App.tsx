import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Combine, Condition, SortMode, Step } from './core/types';
import { DataGrid, type SortState } from './ui/DataGrid';
import { FilePicker, Landing } from './ui/Dropzone';
import { fmtBytes, fmtInt } from './ui/format';
import { OpLog } from './ui/OpLog';
import {
  CleanPanel,
  DedupePanel,
  DeleteRulesPanel,
  ExportPanel,
  FilterPanel,
  ImportPanel,
  SortPanel,
  type ExportSettings,
  type LoadSettings,
} from './ui/Panels';
import { StatsBar } from './ui/StatsBar';
import { useRowCache } from './ui/useRowCache';
import { CleanroomClient } from './worker/client';
import type { Phase, Summary } from './worker/protocol';

const PHASE_LABEL: Record<Phase, string> = {
  read: 'Reading file',
  decode: 'Decoding text',
  parse: 'Parsing rows',
  apply: 'Applying step',
  export: 'Writing CSV',
};

interface Progress {
  phase: Phase;
  done: number;
  total: number;
}

const DEFAULT_LOAD: LoadSettings = { encoding: 'auto', delimiter: 'auto', hasHeader: true };

function cleanName(name: string) {
  const base = name.replace(/\.(csv|tsv|txt|tab|psv)$/i, '');
  return `${base}.clean.csv`;
}

export default function App() {
  const client = useMemo(() => new CleanroomClient(), []);
  const [file, setFile] = useState<File | null>(null);
  const [loadSettings, setLoadSettings] = useState<LoadSettings>(DEFAULT_LOAD);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [exportSettings, setExportSettings] = useState<ExportSettings>({
    delimiter: ',',
    bom: true,
    newline: '\r\n',
    quoteAll: false,
    fileName: 'cleaned.csv',
  });

  const run = useCallback(async <T,>(label: string, fn: (onProgress: (p: Phase, d: number, t: number) => void) => Promise<T>): Promise<T | undefined> => {
    setBusy(label);
    setError(null);
    setProgress(null);
    try {
      return await fn((phase, done, total) => setProgress({ phase, done, total }));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }, []);

  const load = useCallback(
    async (f: File, settings: LoadSettings) => {
      const s = await run(`Opening ${f.name}`, (onProgress) => client.load({ file: f, name: f.name, ...settings }, onProgress));
      if (s) {
        setFile(f);
        setLoadSettings(settings);
        setSummary(s);
        setExportSettings((x) => ({ ...x, fileName: cleanName(f.name) }));
        setNotice(
          `Loaded ${fmtInt(s.rowCount)} rows × ${s.headers.length} columns in ${s.file.timings.readMs + s.file.timings.decodeMs + s.file.timings.parseMs} ms`,
        );
      }
    },
    [client, run],
  );

  const openFile = useCallback((f: File) => load(f, DEFAULT_LOAD), [load]);

  const openSample = useCallback(
    async (name: string, url: string) => {
      setError(null);
      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Could not load sample (${res.status})`);
        const blob = await res.blob();
        await load(new File([blob], name, { type: 'text/csv' }), DEFAULT_LOAD);
      } catch (e) {
        setError((e as Error).message);
      }
    },
    [load],
  );

  const addStep = useCallback(
    async (step: Step) => {
      const s = await run('Applying step', (onProgress) => client.addStep(step, onProgress));
      if (s) {
        setSummary(s);
        const last = s.steps[s.steps.length - 1];
        setNotice(`${last.description} — done in ${last.stats.durationMs} ms`);
      }
    },
    [client, run],
  );

  const undo = useCallback(async () => {
    const s = await run('Undoing', () => client.undo());
    if (s) {
      setSummary(s);
      setNotice('Undid the last step');
    }
  }, [client, run]);

  const reset = useCallback(async () => {
    const s = await run('Resetting', () => client.reset());
    if (s) {
      setSummary(s);
      setNotice('Back to the original file');
    }
  }, [client, run]);

  const lastStep = summary?.steps[summary.steps.length - 1]?.step;
  const sortState: SortState | null = lastStep?.kind === 'sort' ? { column: lastStep.column, direction: lastStep.direction } : null;

  /** Sorting replaces an immediately preceding sort instead of stacking. */
  const sortBy = useCallback(
    async (column: number, direction: 'asc' | 'desc', mode: SortMode = 'auto') => {
      if (!summary) return;
      const step: Step = { kind: 'sort', column, columnName: summary.headers[column] || `#${column + 1}`, direction, mode };
      const s = await run('Sorting', async (onProgress) => {
        if (lastStep?.kind === 'sort') await client.undo();
        return client.addStep(step, onProgress);
      });
      if (s) {
        setSummary(s);
        setNotice(s.steps[s.steps.length - 1].description);
      }
    },
    [client, run, summary, lastStep],
  );

  const onHeaderClick = (c: number) => sortBy(c, sortState?.column === c && sortState.direction === 'asc' ? 'desc' : 'asc');

  const applyConditions = (kind: 'filter' | 'deleteRows') => (conditions: Condition[], combine: Combine) => addStep({ kind, conditions, combine });

  const doExport = useCallback(async () => {
    const r = await run('Exporting', (onProgress) =>
      client.exportCsv(
        { delimiter: exportSettings.delimiter, bom: exportSettings.bom, newline: exportSettings.newline, quoteAll: exportSettings.quoteAll },
        onProgress,
      ),
    );
    if (!r) return;
    const url = URL.createObjectURL(r.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportSettings.fileName.trim() || 'cleaned.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    setNotice(`Exported ${fmtInt(r.rows)} rows · ${fmtBytes(r.bytes)}`);
  }, [client, run, exportSettings]);

  // Ctrl/Cmd+Z = undo
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        if (summary?.steps.length && !busy) {
          e.preventDefault();
          void undo();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [summary, busy, undo]);

  const rows = useRowCache(client, summary?.version ?? 0, summary?.rowCount ?? 0);
  const disabled = busy !== null;
  const pct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.done / progress.total) * 100)) : null;

  return (
    <div className={`app${summary ? ' has-data' : ''}`} data-busy={busy ? '1' : undefined}>
      <header className="topbar">
        <a className="brand" href="./" aria-label="CSV Cleanroom home">
          <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden>
            <rect x="2.5" y="2.5" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <path d="M2.5 9h19M2.5 15.5h19M9 2.5v19" stroke="currentColor" strokeWidth="1" />
            <path d="M12.5 12.2l2.2 2.2 4.3-4.6" stroke="var(--accent-2)" strokeWidth="2" fill="none" />
          </svg>
          <span>
            CSV<em>/</em>Cleanroom
          </span>
        </a>
        {summary && file && (
          <div className="file-chip" data-testid="file-chip" title={file.name}>
            <b>{file.name}</b>
            <span>
              {fmtBytes(summary.file.bytes)} · {summary.file.encoding} · {summary.file.delimiter === '\t' ? 'TAB' : `“${summary.file.delimiter}”`}
            </span>
          </div>
        )}
        <div className="topbar-right">
          <span className="local-badge" title="No network requests are made with your data">
            <i aria-hidden /> 100% local
          </span>
          <a className="gh-link" href="https://github.com/yefan9527/yefan/tree/main/csv-cleanroom" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </div>
        <div
          className={`progress${busy ? ' is-active' : ''}`}
          role="progressbar"
          aria-label={busy ?? 'idle'}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct ?? undefined}
          data-testid="progress"
        >
          <div className={`progress-fill${pct === null ? ' is-indeterminate' : ''}`} style={pct === null ? undefined : { width: `${pct}%` }} />
        </div>
      </header>

      {(busy || error || notice) && (
        <div className={`statusline${error ? ' is-error' : ''}`} role={error ? 'alert' : 'status'} data-testid="statusline">
          {error ? (
            <>
              <b>Error:</b> {error}
              <button type="button" className="icon-btn" aria-label="Dismiss" onClick={() => setError(null)}>
                ×
              </button>
            </>
          ) : busy ? (
            <span data-testid="busy-label">
              {busy}
              {progress && ` — ${PHASE_LABEL[progress.phase]}`}
              {pct !== null && ` ${pct}%`}
              {progress && progress.phase !== 'apply' && progress.phase !== 'export' && ` (${fmtBytes(progress.done)} / ${fmtBytes(progress.total)})`}
            </span>
          ) : (
            <span>{notice}</span>
          )}
        </div>
      )}

      {!summary ? (
        <main className="landing-wrap">
          <Landing onFile={openFile} onSample={openSample} disabled={disabled} />
        </main>
      ) : (
        <main className="workbench">
          <aside className="tools" aria-label="Cleaning tools">
            <ImportPanel summary={summary} settings={loadSettings} disabled={disabled} onReparse={(s) => file && load(file, s)} />
            <CleanPanel disabled={disabled} onStep={addStep} />
            <DedupePanel headers={summary.headers} disabled={disabled} onStep={addStep} />
            <FilterPanel headers={summary.headers} disabled={disabled} onApply={applyConditions('filter')} />
            <DeleteRulesPanel headers={summary.headers} disabled={disabled} onApply={applyConditions('deleteRows')} />
            <SortPanel headers={summary.headers} disabled={disabled} onSort={sortBy} />
            <FilePicker onFile={openFile} compact disabled={disabled} />
          </aside>
          <section className="center">
            <StatsBar summary={summary} />
            <div className="grid-frame">
              <DataGrid
                headers={summary.headers}
                rowCount={summary.rowCount}
                version={summary.version}
                tick={rows.tick}
                getRow={rows.getRow}
                ensureRange={rows.ensureRange}
                sort={sortState}
                onHeaderClick={onHeaderClick}
                disabled={disabled}
              />
            </div>
            <p className="grid-foot">
              <span data-testid="row-count">
                {fmtInt(summary.rowCount)} rows × {summary.headers.length} columns
              </span>
              <span className="legend">
                <span className="cell-ws">␣ padded</span> <span className="cell-empty">·</span> empty <span>↵ line break</span>
              </span>
            </p>
          </section>
          <aside className="side">
            <ExportPanel settings={exportSettings} onChange={setExportSettings} disabled={disabled} onExport={doExport} rowCount={summary.rowCount} />
            <OpLog summary={summary} disabled={disabled} onUndo={undo} onReset={reset} />
          </aside>
        </main>
      )}
      <footer className="foot">
        CSV Cleanroom v1.0.0 · MIT · runs entirely in your browser — nothing is uploaded ·{' '}
        <a href="https://github.com/yefan9527/yefan" target="_blank" rel="noreferrer">
          yefan9527/yefan
        </a>
      </footer>
    </div>
  );
}
