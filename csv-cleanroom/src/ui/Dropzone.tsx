import { useRef, useState } from 'react';
import contactsUrl from '../../examples/contacts-messy.csv?url';
import gbkUrl from '../../examples/gbk-chinese.csv?url';
import salesUrl from '../../examples/sales-semicolon.csv?url';
import utf16Url from '../../examples/utf16le-bom.txt?url';

export const SAMPLES = [
  { name: 'contacts-messy.csv', url: contactsUrl, note: 'duplicates, blank rows, messy headers' },
  { name: 'sales-semicolon.csv', url: salesUrl, note: 'semicolon, decimal commas' },
  { name: 'gbk-chinese.csv', url: gbkUrl, note: 'GBK-encoded Chinese' },
  { name: 'utf16le-bom.txt', url: utf16Url, note: 'UTF-16 LE, tab-separated' },
];

interface Props {
  onFile: (f: File) => void;
  compact?: boolean;
  disabled?: boolean;
}

export function FilePicker({ onFile, compact, disabled }: Props) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  return (
    <div
      className={`drop${over ? ' is-over' : ''}${compact ? ' drop--compact' : ''}`}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const f = e.dataTransfer.files?.[0];
        if (f && !disabled) onFile(f);
      }}
      data-testid="dropzone"
    >
      <input
        ref={input}
        type="file"
        accept=".csv,.tsv,.txt,.tab,.psv,text/csv,text/plain,text/tab-separated-values"
        hidden
        data-testid="file-input"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onFile(f);
          e.target.value = '';
        }}
      />
      {compact ? (
        <button type="button" className="btn-ghost" onClick={() => input.current?.click()} disabled={disabled}>
          Open another file…
        </button>
      ) : (
        <>
          <svg className="drop-glyph" viewBox="0 0 48 48" aria-hidden>
            <rect x="6" y="6" width="36" height="36" fill="none" stroke="currentColor" strokeWidth="2" />
            <path d="M6 18h36M6 30h36M18 6v36M30 6v36" stroke="currentColor" strokeWidth="1" opacity=".5" />
            <path d="M24 13v14m-6-6 6 6 6-6" stroke="var(--accent)" strokeWidth="2.5" fill="none" />
          </svg>
          <p className="drop-title">Drop a CSV here</p>
          <p className="drop-sub">.csv · .tsv · .txt — comma, semicolon, tab or pipe · UTF-8, UTF-16, GBK, Windows-1252</p>
          <button type="button" className="btn" onClick={() => input.current?.click()} disabled={disabled}>
            Choose file…
          </button>
        </>
      )}
    </div>
  );
}

export function Landing({ onFile, onSample, disabled }: { onFile: (f: File) => void; onSample: (name: string, url: string) => void; disabled?: boolean }) {
  return (
    <section className="landing">
      <div className="landing-copy">
        <p className="eyebrow">Local CSV workbench · v1.0</p>
        <h1>
          Clean messy spreadsheets
          <br />
          <span>without uploading a byte.</span>
        </h1>
        <ul className="landing-points">
          <li>Detects delimiter and encoding (UTF-8/16, GBK, Windows-1252)</li>
          <li>Dedupe, drop blank rows &amp; columns, fix headers, trim cells</li>
          <li>Filter, sort and rule-based row deletion with undo</li>
          <li>Hundreds of thousands of rows, processed in a Web Worker</li>
        </ul>
        <p className="privacy-note">
          <strong>Private by construction:</strong> there is no server. Your file is read by your browser and never leaves this tab.
        </p>
      </div>
      <div className="landing-drop">
        <FilePicker onFile={onFile} disabled={disabled} />
        <div className="samples">
          <span className="label">Or try a sample</span>
          {SAMPLES.map((s) => (
            <button key={s.name} type="button" className="sample" onClick={() => onSample(s.name, s.url)} disabled={disabled}>
              <code>{s.name}</code>
              <small>{s.note}</small>
            </button>
          ))}
        </div>
      </div>
    </section>
  );
}
