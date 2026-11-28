import type { TargetFormat } from '../lib/filename';
import type { Settings } from '../lib/types';
import type { ResizeOptions } from '../lib/resize';

interface Props {
  settings: Settings;
  onChange: (next: Settings) => void;
  /** Input formats currently in the queue, to explain when quality does not apply */
  hasLossyOutput: boolean;
}

const FORMATS: { value: TargetFormat; label: string; hint: string }[] = [
  { value: 'original', label: 'Keep', hint: 'Same format as each input' },
  { value: 'jpeg', label: 'JPEG', hint: 'MozJPEG — best for photos' },
  { value: 'webp', label: 'WebP', hint: 'Smallest for most images' },
  { value: 'png', label: 'PNG', hint: 'Lossless — OxiPNG optimised' },
];

const QUALITY_PRESETS = [
  { label: 'Light', value: 88 },
  { label: 'Balanced', value: 75 },
  { label: 'Strong', value: 55 },
];

function numberOrNull(v: string): number | null {
  const n = Number.parseInt(v, 10);
  return Number.isFinite(n) && n > 0 ? n : null;
}

export function Controls({ settings, onChange, hasLossyOutput }: Props) {
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value });
  const r = settings.resize;
  const setResize = (next: ResizeOptions) => set('resize', next);
  const pngOnly = settings.format === 'png';

  return (
    <section className="controls" id="settings-panel" aria-label="Compression settings">
      <div className="control">
        <div className="control-head">
          <span className="control-label">Output format</span>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Output format">
          {FORMATS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="radio"
              aria-checked={settings.format === f.value}
              className={settings.format === f.value ? 'on' : ''}
              title={f.hint}
              data-testid={`format-${f.value}`}
              onClick={() => set('format', f.value)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <p className="control-hint">{FORMATS.find((f) => f.value === settings.format)?.hint}</p>
      </div>

      <div className={`control ${pngOnly ? 'is-disabled' : ''}`}>
        <div className="control-head">
          <label className="control-label" htmlFor="quality">
            Quality
          </label>
          <output className="readout" htmlFor="quality" data-testid="quality-value">
            {settings.quality}
          </output>
        </div>
        <input
          id="quality"
          type="range"
          min={1}
          max={100}
          step={1}
          value={settings.quality}
          disabled={pngOnly}
          data-testid="quality"
          style={{ ['--fill' as string]: `${settings.quality}%` }}
          onChange={(e) => set('quality', Number(e.target.value))}
        />
        <div className="presets">
          {QUALITY_PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              disabled={pngOnly}
              className={settings.quality === p.value ? 'on' : ''}
              onClick={() => set('quality', p.value)}
            >
              {p.label} <span>{p.value}</span>
            </button>
          ))}
        </div>
        <p className="control-hint">
          {pngOnly
            ? 'PNG is lossless, so quality does not apply. Files are optimised losslessly with OxiPNG.'
            : hasLossyOutput
              ? 'Applies to JPEG and WebP output. PNG output is always lossless.'
              : 'Lower quality = smaller files. 70–80 is visually lossless for most photos.'}
        </p>
      </div>

      <div className="control">
        <div className="control-head">
          <span className="control-label">Resize</span>
        </div>
        <div className="segmented" role="radiogroup" aria-label="Resize mode">
          {(
            [
              ['none', 'Original'],
              ['fit', 'Max size'],
              ['percent', 'Scale %'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              role="radio"
              aria-checked={r.mode === mode}
              className={r.mode === mode ? 'on' : ''}
              data-testid={`resize-${mode}`}
              onClick={() =>
                setResize(
                  mode === 'none'
                    ? { mode }
                    : mode === 'fit'
                      ? { mode, maxWidth: 1920, maxHeight: 1920 }
                      : { mode, percent: 50 },
                )
              }
            >
              {label}
            </button>
          ))}
        </div>
        {r.mode === 'fit' && (
          <div className="dims">
            <label>
              <span>Max W</span>
              <input
                type="number"
                min={1}
                inputMode="numeric"
                placeholder="any"
                data-testid="max-width"
                value={r.maxWidth ?? ''}
                onChange={(e) => setResize({ ...r, maxWidth: numberOrNull(e.target.value) })}
              />
            </label>
            <span className="times">×</span>
            <label>
              <span>Max H</span>
              <input
                type="number"
                min={1}
                inputMode="numeric"
                placeholder="any"
                data-testid="max-height"
                value={r.maxHeight ?? ''}
                onChange={(e) => setResize({ ...r, maxHeight: numberOrNull(e.target.value) })}
              />
            </label>
            <span className="unit">px</span>
          </div>
        )}
        {r.mode === 'percent' && (
          <div className="percent">
            <input
              type="range"
              min={5}
              max={100}
              step={5}
              value={r.percent}
              data-testid="resize-percent-value"
              aria-label="Scale percentage"
              style={{ ['--fill' as string]: `${((r.percent - 5) / 95) * 100}%` }}
              onChange={(e) => setResize({ mode: 'percent', percent: Number(e.target.value) })}
            />
            <output className="readout">{r.percent}%</output>
          </div>
        )}
        <p className="control-hint">Aspect ratio is always kept. Images are never enlarged.</p>
      </div>

      <div className="control">
        <label className="switch">
          <input
            type="checkbox"
            checked={settings.keepOriginalIfLarger}
            data-testid="keep-original-toggle"
            onChange={(e) => set('keepOriginalIfLarger', e.target.checked)}
          />
          <span className="track" aria-hidden="true" />
          <span>Keep the original when the output is bigger</span>
        </label>
        <p className="control-hint">Kept originals are untouched, so they still contain their metadata.</p>
      </div>
    </section>
  );
}
