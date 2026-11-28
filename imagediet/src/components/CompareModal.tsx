import { useEffect, useRef, useState } from 'react';
import { computeSavings, formatBytes, formatDimensions, formatSavingsPercent } from '../lib/format';
import { FORMAT_LABEL } from '../lib/filename';
import type { QueueItem } from '../useQueue';
import { IconClose, IconDownload } from './Icons';

interface Props {
  item: QueueItem;
  onClose: () => void;
  onDownload: () => void;
  hasPrev: boolean;
  hasNext: boolean;
  onPrev: () => void;
  onNext: () => void;
}

type Mode = 'slider' | 'side';
type Zoom = 'fit' | 'actual';

export function CompareModal({ item, onClose, onDownload, hasPrev, hasNext, onPrev, onNext }: Props) {
  const [mode, setMode] = useState<Mode>('slider');
  const [zoom, setZoom] = useState<Zoom>('fit');
  const [pos, setPos] = useState(50);
  const dialogRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const r = item.result;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.target instanceof HTMLInputElement) return;
      if (e.key === 'ArrowLeft' && hasPrev) onPrev();
      if (e.key === 'ArrowRight' && hasNext) onNext();
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    dialogRef.current?.focus();
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [onClose, onPrev, onNext, hasPrev, hasNext]);

  if (!r) return null;
  const savings = computeSavings(item.size, r.size);
  const aspect = `${r.width} / ${r.height}`;

  // Drag anywhere on the image to move the divider (pointer events work for mouse + touch).
  const moveTo = (clientX: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    setPos(Math.min(100, Math.max(0, ((clientX - rect.left) / rect.width) * 100)));
  };

  const before = (
    <figure className="pane">
      <img src={item.originalUrl} alt={`Original ${item.name}`} draggable={false} />
    </figure>
  );
  const after = (
    <figure className="pane">
      <img src={r.url} alt={`Compressed ${r.filename}`} draggable={false} />
    </figure>
  );

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Compare ${item.name}`}
        tabIndex={-1}
        ref={dialogRef}
        data-testid="compare-modal"
      >
        <header className="modal-head">
          <div className="modal-title">
            <h2 title={item.name}>{item.name}</h2>
            <span className={`delta ${savings.larger ? 'up' : 'down'}`}>{formatSavingsPercent(savings.percent)}</span>
          </div>
          <div className="modal-tools">
            <div className="segmented small" role="radiogroup" aria-label="Comparison mode">
              <button type="button" role="radio" aria-checked={mode === 'slider'} className={mode === 'slider' ? 'on' : ''} onClick={() => setMode('slider')} data-testid="mode-slider">
                Slider
              </button>
              <button type="button" role="radio" aria-checked={mode === 'side'} className={mode === 'side' ? 'on' : ''} onClick={() => setMode('side')} data-testid="mode-side">
                Side by side
              </button>
            </div>
            <div className="segmented small" role="radiogroup" aria-label="Zoom">
              <button type="button" role="radio" aria-checked={zoom === 'fit'} className={zoom === 'fit' ? 'on' : ''} onClick={() => setZoom('fit')}>
                Fit
              </button>
              <button type="button" role="radio" aria-checked={zoom === 'actual'} className={zoom === 'actual' ? 'on' : ''} onClick={() => setZoom('actual')}>
                1:1
              </button>
            </div>
            <button type="button" className="icon-btn" onClick={onClose} aria-label="Close comparison" data-testid="compare-close">
              <IconClose />
            </button>
          </div>
        </header>

        <div className={`viewport zoom-${zoom} mode-${mode}`} style={{ ['--ar' as string]: String(r.width / r.height) }}>
          {mode === 'slider' ? (
            <div
              className="stage"
              ref={stageRef}
              style={{ aspectRatio: aspect, width: zoom === 'actual' ? `${r.width}px` : undefined }}
              onPointerDown={(e) => {
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                moveTo(e.clientX);
              }}
              onPointerMove={(e) => e.buttons && moveTo(e.clientX)}
            >
              {before}
              <div className="after-clip" style={{ clipPath: `inset(0 0 0 ${pos}%)` }}>
                {after}
              </div>
              <div className="divider" style={{ left: `${pos}%` }} aria-hidden="true">
                <span />
              </div>
              <span className="tag left">Before</span>
              <span className="tag right">After</span>
              <input
                className="divider-input"
                type="range"
                min={0}
                max={100}
                step={0.5}
                value={pos}
                aria-label="Comparison divider position"
                data-testid="compare-slider"
                onChange={(e) => setPos(Number(e.target.value))}
              />
            </div>
          ) : (
            <div className="side">
              <div className="side-col">
                <div className="stage" style={{ aspectRatio: aspect, width: zoom === 'actual' ? `${r.width}px` : undefined }}>
                  {before}
                  <span className="tag left">Before</span>
                </div>
              </div>
              <div className="side-col">
                <div className="stage" style={{ aspectRatio: aspect, width: zoom === 'actual' ? `${r.width}px` : undefined }}>
                  {after}
                  <span className="tag left">After</span>
                </div>
              </div>
            </div>
          )}
        </div>

        <footer className="modal-foot">
          <dl className="spec">
            <div>
              <dt>Before</dt>
              <dd>
                {FORMAT_LABEL[r.inputFormat]} · {formatDimensions(r.inputWidth, r.inputHeight)} · <b>{formatBytes(item.size)}</b>
              </dd>
            </div>
            <div>
              <dt>After</dt>
              <dd>
                {FORMAT_LABEL[r.format]} · {formatDimensions(r.width, r.height)} · <b>{formatBytes(r.size)}</b>
              </dd>
            </div>
            <div>
              <dt>Time</dt>
              <dd>{r.ms} ms</dd>
            </div>
          </dl>
          <div className="modal-nav">
            <button type="button" className="btn ghost" disabled={!hasPrev} onClick={onPrev} aria-label="Previous image">
              ←
            </button>
            <button type="button" className="btn ghost" disabled={!hasNext} onClick={onNext} aria-label="Next image">
              →
            </button>
            <button type="button" className="btn" onClick={onDownload}>
              <IconDownload /> Download
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}
