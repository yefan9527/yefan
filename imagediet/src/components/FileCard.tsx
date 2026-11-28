import { computeSavings, formatBytes, formatDimensions, formatSavingsPercent } from '../lib/format';
import { FORMAT_LABEL } from '../lib/filename';
import { hasPrivateMetadata } from '../lib/metadata';
import { STAGE_PROGRESS, type Settings } from '../lib/types';
import { usesOriginal, type QueueItem } from '../useQueue';
import { IconCompare, IconDownload, IconClose, IconRetry, IconShield } from './Icons';

interface Props {
  item: QueueItem;
  index: number;
  settings: Settings;
  onCompare: () => void;
  onDownload: () => void;
  onRemove: () => void;
  onRetry: () => void;
  onChoice: (choice: QueueItem['choice']) => void;
}

const STAGE_LABEL: Record<string, string> = {
  queued: 'Queued',
  reading: 'Reading',
  decoding: 'Decoding',
  resizing: 'Resizing',
  encoding: 'Encoding',
  done: 'Done',
};

export function FileCard({ item, index, settings, onCompare, onDownload, onRemove, onRetry, onChoice }: Props) {
  const r = item.result;
  const keepOriginal = usesOriginal(item, settings);
  const savings = r ? computeSavings(item.size, r.size) : null;
  const finalSize = r ? (keepOriginal ? item.size : r.size) : 0;
  const frame = String(index + 1).padStart(2, '0');
  const busy = item.status === 'queued' || item.status === 'processing';
  const progress = STAGE_PROGRESS[item.stage] ?? 0;
  const strippedMeta = r && hasPrivateMetadata(r.inputMetadata) && !hasPrivateMetadata(r.outputMetadata) && !keepOriginal;

  return (
    <article
      className={`card is-${item.status} ${savings?.larger ? 'is-larger' : ''}`}
      data-testid="file-card"
      data-status={item.status}
      data-name={item.name}
      aria-busy={busy}
    >
      <div className="frame-edge" aria-hidden="true">
        <span>{frame}</span>
        <span>{r ? FORMAT_LABEL[r.format] : item.status === 'error' ? 'ERR' : '···'}</span>
      </div>

      <button
        type="button"
        className="thumb"
        onClick={r ? onCompare : undefined}
        disabled={!r}
        aria-label={r ? `Compare before and after for ${item.name}` : item.name}
      >
        {item.status !== 'error' && (
          <img src={r && !keepOriginal ? r.url : item.originalUrl} alt="" loading="lazy" decoding="async" />
        )}
        {item.status === 'error' && <span className="thumb-error">✕</span>}
        {busy && (
          <span className="develop" aria-hidden="true">
            <span style={{ transform: `scaleY(${1 - progress})` }} />
          </span>
        )}
        {r && (
          <span className="thumb-hint">
            <IconCompare width={16} height={16} /> Compare
          </span>
        )}
      </button>

      <div className="card-body">
        <div className="card-title">
          <h3 title={item.name}>{item.name}</h3>
          <button type="button" className="icon-btn ghost" onClick={onRemove} aria-label={`Remove ${item.name}`}>
            <IconClose />
          </button>
        </div>

        {busy && (
          <div className="progress-row">
            <div
              className="progress"
              role="progressbar"
              aria-label={`Processing ${item.name}`}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
            >
              <span style={{ width: `${Math.max(4, progress * 100)}%` }} />
            </div>
            <span className="stage" data-testid="stage">
              {STAGE_LABEL[item.stage]} · {formatBytes(item.size)}
            </span>
          </div>
        )}

        {item.status === 'error' && item.error && (
          <div className="error" role="alert" data-testid="file-error">
            <p>{item.error.message}</p>
            <button type="button" className="text-btn" onClick={onRetry}>
              <IconRetry width={14} height={14} /> Retry
            </button>
          </div>
        )}

        {r && savings && (
          <>
            <div className="scale" aria-label="Size before and after">
              <div className="scale-row">
                <span className="scale-label">Before</span>
                <span className="bar before">
                  <span style={{ width: '100%' }} />
                </span>
                <span className="mono" data-testid="size-original">
                  {formatBytes(item.size)}
                </span>
              </div>
              <div className="scale-row">
                <span className="scale-label">After</span>
                <span className={`bar after ${savings.larger && !keepOriginal ? 'grew' : ''}`}>
                  <span style={{ width: `${Math.min(100, (finalSize / Math.max(item.size, finalSize)) * 100)}%` }} />
                </span>
                <span className="mono" data-testid="size-output">
                  {formatBytes(finalSize)}
                </span>
              </div>
            </div>

            <div className="card-meta">
              <span
                className={`delta ${keepOriginal ? 'kept' : savings.larger ? 'up' : 'down'}`}
                data-testid="savings"
              >
                {keepOriginal ? 'Original kept' : formatSavingsPercent(savings.percent)}
              </span>
              <span className="mono dim">
                {r.inputWidth !== r.width || r.inputHeight !== r.height
                  ? `${formatDimensions(r.inputWidth, r.inputHeight)} → ${formatDimensions(r.width, r.height)}`
                  : formatDimensions(r.width, r.height)}
              </span>
              {strippedMeta && (
                <span
                  className="badge"
                  data-testid="metadata-stripped"
                  title={`Removed: ${[
                    r.inputMetadata.exif && 'EXIF',
                    r.inputMetadata.gps && 'GPS location',
                    r.inputMetadata.xmp && 'XMP',
                    r.inputMetadata.comments && 'comments',
                  ]
                    .filter(Boolean)
                    .join(', ')}`}
                >
                  <IconShield width={13} height={13} /> {r.inputMetadata.gps ? 'GPS + EXIF removed' : 'Metadata removed'}
                </span>
              )}
            </div>

            {savings.larger && (
              <div className="larger-note" data-testid="larger-warning">
                <span>
                  {keepOriginal
                    ? 'Re-encoding made this file bigger, so the original is used.'
                    : `Output is ${formatBytes(-savings.deltaBytes)} bigger than the original.`}
                </span>
                {keepOriginal ? (
                  <button type="button" className="text-btn" onClick={() => onChoice('output')} data-testid="use-output">
                    Use output
                  </button>
                ) : (
                  <button type="button" className="text-btn" onClick={() => onChoice('original')} data-testid="keep-original">
                    Keep original
                  </button>
                )}
              </div>
            )}

            <div className="card-actions">
              <button type="button" className="btn ghost" onClick={onCompare} data-testid="compare">
                <IconCompare /> Compare
              </button>
              <button type="button" className="btn" onClick={onDownload} data-testid="download">
                <IconDownload /> {FORMAT_LABEL[keepOriginal ? r.inputFormat : r.format]}
              </button>
            </div>
          </>
        )}
      </div>
    </article>
  );
}
