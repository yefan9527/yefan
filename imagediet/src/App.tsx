import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Controls } from './components/Controls';
import { FileCard } from './components/FileCard';
import { CompareModal } from './components/CompareModal';
import { IconLock, IconPlus, IconZip, Logo } from './components/Icons';
import { DEFAULT_SETTINGS, type Settings } from './lib/types';
import { formatBytes, formatSavingsPercent } from './lib/format';
import { buildZip, zipFilename } from './lib/zip';
import { deliverable, useQueue } from './useQueue';
import { FORMAT_LABEL } from './lib/filename';
import { loadSettings, saveSettings } from './lib/storage';

const ACCEPT = 'image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp';

function triggerDownload(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Pasted screenshots usually arrive as "image.png"; give them a useful, unique name. */
function namePasted(file: File, n: number): File {
  const generic = !file.name || /^image\.(png|jpe?g|webp)$/i.test(file.name);
  if (!generic) return file;
  const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/webp' ? 'webp' : 'png';
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..+/, '').replace('T', '-');
  return new File([file], `pasted-${stamp}${n > 0 ? `-${n + 1}` : ''}.${ext}`, { type: file.type });
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(() => loadSettings() ?? DEFAULT_SETTINGS);
  const { items, addFiles, reprocess, remove, clear, setChoice, summary } = useQueue(settings);
  const [compareId, setCompareId] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [zipping, setZipping] = useState(false);
  // On small screens the settings panel collapses once images are added (CSS-only on desktop).
  const [settingsOpen, setSettingsOpen] = useState(true);
  const hadItems = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const dragDepth = useRef(0);

  // Re-run the whole queue when settings change (debounced so slider drags stay smooth).
  const firstRun = useRef(true);
  useEffect(() => {
    if (firstRun.current) {
      firstRun.current = false;
      return;
    }
    const t = setTimeout(() => reprocess(), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.format, settings.quality, JSON.stringify(settings.resize)]);

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  // Paste images from the clipboard anywhere on the page.
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      const files = Array.from(e.clipboardData?.files ?? []);
      if (files.length === 0) return;
      e.preventDefault();
      addFiles(files.map(namePasted));
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [addFiles]);

  // Window-wide drag & drop with an overlay.
  useEffect(() => {
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current++;
      setDragging(true);
    };
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      dragDepth.current = Math.max(0, dragDepth.current - 1);
      if (dragDepth.current === 0) setDragging(false);
    };
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      dragDepth.current = 0;
      setDragging(false);
      addFiles(Array.from(e.dataTransfer?.files ?? []));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
    };
  }, [addFiles]);

  const openPicker = () => inputRef.current?.click();

  const downloadOne = useCallback(
    (id: string) => {
      const item = items.find((i) => i.id === id);
      const d = item && deliverable(item, settings);
      if (d) triggerDownload(d.blob, d.name);
    },
    [items, settings],
  );

  const downloadZip = async () => {
    const ready = items.map((it) => deliverable(it, settings)).filter((d): d is NonNullable<typeof d> => !!d);
    if (ready.length === 0) return;
    setZipping(true);
    try {
      const entries = await Promise.all(
        ready.map(async (d) => ({ name: d.name, data: new Uint8Array(await d.blob.arrayBuffer()) })),
      );
      const zip = buildZip(entries);
      triggerDownload(new Blob([zip as BlobPart], { type: 'application/zip' }), zipFilename());
    } finally {
      setZipping(false);
    }
  };

  const hasLossyOutput = useMemo(
    () => settings.format !== 'png' && items.some((i) => i.result?.format === 'png'),
    [items, settings.format],
  );

  useEffect(() => {
    if (items.length > 0 && !hadItems.current) setSettingsOpen(false);
    hadItems.current = items.length > 0;
  }, [items.length]);

  const settingsSummary = [
    settings.format === 'original' ? 'Keep format' : FORMAT_LABEL[settings.format],
    settings.format === 'png' ? 'lossless' : `q${settings.quality}`,
    settings.resize.mode === 'none'
      ? 'original size'
      : settings.resize.mode === 'percent'
        ? `${settings.resize.percent}%`
        : `max ${settings.resize.maxWidth ?? '∞'}×${settings.resize.maxHeight ?? '∞'}`,
  ].join(' · ');

  const doneItems = items.filter((i) => i.status === 'done');
  const compareIndex = doneItems.findIndex((i) => i.id === compareId);
  const compareItem = compareIndex >= 0 ? doneItems[compareIndex] : null;
  const empty = items.length === 0;
  const allSettled = summary.busy === 0;

  return (
    <div className={`app ${empty ? 'is-empty' : ''}`}>
      <header className="topbar">
        <a className="brand" href="./" aria-label="ImageDiet home">
          <Logo />
          <span className="wordmark">
            Image<b>Diet</b>
          </span>
        </a>
        <p className="privacy-pill" data-testid="privacy-note">
          <IconLock width={14} height={14} />
          <span>
            <b>100% local.</b> Images never leave this tab — no uploads, no account.
          </span>
        </p>
      </header>

      <main className="layout">
        <aside className={`sidebar ${settingsOpen ? 'open' : 'collapsed'}`}>
          <div className="scale-display" aria-live="polite" data-testid="summary">
            <span className="scale-caption">{summary.done > 0 ? 'Total weight lost' : 'Ready to slim down'}</span>
            <span className={`scale-big ${summary.done === 0 ? 'idle' : summary.savings.larger ? 'up' : ''}`} data-testid="summary-percent">
              {summary.done > 0 ? formatSavingsPercent(summary.savings.percent) : '0%'}
            </span>
            <span className="scale-small mono">
              {summary.done > 0
                ? `${formatBytes(summary.original)} → ${formatBytes(summary.output)}`
                : 'JPEG · PNG · WebP'}
            </span>
          </div>
          <button
            type="button"
            className="settings-toggle"
            aria-expanded={settingsOpen}
            aria-controls="settings-panel"
            onClick={() => setSettingsOpen((o) => !o)}
          >
            <span className="control-label">Settings</span>
            <span className="settings-summary mono">{settingsSummary}</span>
            <span className="chev" aria-hidden="true">
              {settingsOpen ? '▴' : '▾'}
            </span>
          </button>
          <Controls settings={settings} onChange={setSettings} hasLossyOutput={hasLossyOutput} />
        </aside>

        <section className="workspace" aria-label="Images">
          <input
            ref={inputRef}
            type="file"
            accept={ACCEPT}
            multiple
            hidden
            data-testid="file-input"
            onChange={(e) => {
              addFiles(Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />

          {empty ? (
            <div
              className="dropzone"
              role="button"
              tabIndex={0}
              data-testid="dropzone"
              onClick={openPicker}
              onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), openPicker())}
            >
              <span className="crop tl" />
              <span className="crop tr" />
              <span className="crop bl" />
              <span className="crop br" />
              <div className="dropzone-inner">
                <p className="dz-kicker mono">Drop · Pick · Paste</p>
                <h1>
                  Shed kilobytes,
                  <br />
                  not pixels.
                </h1>
                <p className="dz-sub">
                  Drag images here, <u>choose files</u>, or press <kbd>Ctrl</kbd>/<kbd>⌘</kbd>+<kbd>V</kbd> to paste.
                  Compress, resize and convert JPEG, PNG and WebP — right in your browser.
                </p>
                <ul className="dz-facts">
                  <li>MozJPEG · libwebp · OxiPNG (WebAssembly)</li>
                  <li>EXIF &amp; GPS stripped</li>
                  <li>No uploads · no tracking</li>
                </ul>
              </div>
            </div>
          ) : (
            <>
              <div className="toolbar">
                <div className="toolbar-status mono" data-testid="queue-status">
                  {summary.total} {summary.total === 1 ? 'image' : 'images'}
                  {summary.busy > 0 && <span className="pulse"> · {summary.busy} working</span>}
                  {summary.failed > 0 && <span className="err"> · {summary.failed} failed</span>}
                  {allSettled && summary.done > 0 && <span className="ok"> · {summary.done} ready</span>}
                </div>
                <div className="toolbar-actions">
                  <button type="button" className="btn ghost" onClick={openPicker} data-testid="add-more">
                    <IconPlus /> Add
                  </button>
                  <button type="button" className="btn ghost" onClick={clear} data-testid="clear">
                    Clear
                  </button>
                  <button
                    type="button"
                    className="btn primary"
                    onClick={downloadZip}
                    disabled={summary.done === 0 || zipping}
                    data-testid="download-zip"
                  >
                    <IconZip /> {zipping ? 'Zipping…' : `Download ZIP (${summary.done})`}
                  </button>
                </div>
              </div>

              <div className="grid" data-testid="file-list">
                {items.map((item, i) => (
                  <FileCard
                    key={item.id}
                    item={item}
                    index={i}
                    settings={settings}
                    onCompare={() => setCompareId(item.id)}
                    onDownload={() => downloadOne(item.id)}
                    onRemove={() => remove(item.id)}
                    onRetry={() => reprocess([item.id])}
                    onChoice={(c) => setChoice(item.id, c)}
                  />
                ))}
                <button type="button" className="add-tile" onClick={openPicker}>
                  <IconPlus width={22} height={22} />
                  <span>Add images</span>
                  <small>or drop / paste anywhere</small>
                </button>
              </div>
            </>
          )}
        </section>
      </main>

      <footer className="footer">
        <span>
          ImageDiet 1.0 · MIT · <a href="https://github.com/yefan9527/yefan/tree/main/imagediet">Source on GitHub</a> ·{' '}
          <a href="./third-party-notices.txt">Licenses</a>
        </span>
        <span>Processing runs in Web Workers on your device. Nothing is uploaded or tracked.</span>
      </footer>

      {dragging && (
        <div className="drop-overlay" data-testid="drop-overlay">
          <div>
            <span className="crop tl" />
            <span className="crop tr" />
            <span className="crop bl" />
            <span className="crop br" />
            Drop to compress
          </div>
        </div>
      )}

      {compareItem && (
        <CompareModal
          item={compareItem}
          onClose={() => setCompareId(null)}
          onDownload={() => downloadOne(compareItem.id)}
          hasPrev={compareIndex > 0}
          hasNext={compareIndex < doneItems.length - 1}
          onPrev={() => setCompareId(doneItems[compareIndex - 1].id)}
          onNext={() => setCompareId(doneItems[compareIndex + 1].id)}
        />
      )}
    </div>
  );
}
