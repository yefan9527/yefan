/**
 * The image pipeline: validate → decode → resize → re-encode.
 * Runs inside a Web Worker (OffscreenCanvas) and, as a fallback, on the main
 * thread. Re-encoding from raw pixels is what strips EXIF/GPS/XMP metadata:
 * the encoders only ever see RGBA pixels.
 */
import { formatFromFilename, mimeFor, resolveOutputFormat, FORMAT_LABEL } from '../lib/filename';
import { isSupportedFormat, readDimensions, sniffFormat } from '../lib/imageHeader';
import { checkFileSize, checkInputDimensions, checkOutputDimensions } from '../lib/guard';
import { computeTargetSize, downscaleSteps } from '../lib/resize';
import { scanMetadata } from '../lib/metadata';
import { ProcessingError } from '../lib/errors';
import type { JobSettings, ProcessResult, Stage } from '../lib/types';
import { encodeImage } from './codecs';

type AnyCanvas = OffscreenCanvas | HTMLCanvasElement;
type AnyContext = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

function makeCanvas(width: number, height: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(width, height);
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  return c;
}

function context2d(canvas: AnyCanvas): AnyContext {
  const ctx = canvas.getContext('2d', { willReadFrequently: true }) as AnyContext | null;
  if (!ctx) {
    throw new ProcessingError(
      'too-large',
      `Could not allocate a ${canvas.width}×${canvas.height} canvas. The image is too large for this device.`,
    );
  }
  return ctx;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

export async function processImage(
  file: Blob,
  name: string,
  settings: JobSettings,
  onStage: (stage: Stage) => void = () => {},
): Promise<ProcessResult> {
  const t0 = now();

  // 1. Read + validate without decoding
  onStage('reading');
  const sizeError = checkFileSize(file.size);
  if (sizeError) throw new ProcessingError(file.size === 0 ? 'corrupt' : 'too-large', sizeError);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const sniffed = sniffFormat(bytes);
  if (!isSupportedFormat(sniffed)) {
    if (sniffed) {
      throw new ProcessingError(
        'unsupported',
        `${sniffed.toUpperCase()} files are not supported. Use JPEG, PNG or WebP.`,
      );
    }
    const claimed = formatFromFilename(name);
    throw claimed
      ? new ProcessingError('corrupt', `The file is named like a ${FORMAT_LABEL[claimed]} but does not contain a valid image.`)
      : new ProcessingError('unsupported', 'Not a supported image. Use JPEG, PNG or WebP.');
  }
  const inputFormat = sniffed;
  const header = readDimensions(bytes, inputFormat);
  if (!header) {
    throw new ProcessingError('corrupt', `The ${FORMAT_LABEL[inputFormat]} header is damaged or truncated.`);
  }
  const tooBig = checkInputDimensions(header);
  if (tooBig) throw new ProcessingError('too-large', tooBig);
  const inputMetadata = scanMetadata(bytes);
  const outputFormat = resolveOutputFormat(settings.format, inputFormat);

  // 2. Decode (EXIF orientation is applied, then discarded with the metadata)
  onStage('decoding');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(new Blob([bytes], { type: mimeFor(inputFormat) }), {
      imageOrientation: 'from-image',
    });
  } catch {
    throw new ProcessingError('decode', 'The browser could not decode this image. It may be corrupt or truncated.');
  }

  let imageData: ImageData;
  let target: { width: number; height: number };
  try {
    if (!(bitmap.width > 0 && bitmap.height > 0)) {
      throw new ProcessingError('decode', 'Decoded image has no pixels.');
    }
    // 3. Resize (never upscales)
    onStage('resizing');
    target = computeTargetSize(bitmap.width, bitmap.height, settings.resize);
    const outError = checkOutputDimensions(target, outputFormat);
    if (outError) throw new ProcessingError('too-large', outError);

    const steps = downscaleSteps({ width: bitmap.width, height: bitmap.height }, target);
    let source: CanvasImageSource = bitmap;
    let canvas: AnyCanvas | null = null;
    let ctx: AnyContext | null = null;
    steps.forEach((step, i) => {
      const isLast = i === steps.length - 1;
      const next = makeCanvas(step.width, step.height);
      const nextCtx = context2d(next);
      nextCtx.imageSmoothingEnabled = true;
      nextCtx.imageSmoothingQuality = 'high';
      if (isLast && outputFormat === 'jpeg') {
        // JPEG has no alpha: flatten transparent areas onto white, not black.
        nextCtx.fillStyle = '#ffffff';
        nextCtx.fillRect(0, 0, step.width, step.height);
      }
      nextCtx.drawImage(source, 0, 0, step.width, step.height);
      // Release the previous intermediate canvas early.
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      canvas = next;
      ctx = nextCtx;
      source = next;
    });
    imageData = (ctx as unknown as AnyContext).getImageData(0, 0, target.width, target.height);
    const finalCanvas = canvas as unknown as AnyCanvas;
    finalCanvas.width = 0;
    finalCanvas.height = 0;
  } catch (e) {
    if (e instanceof ProcessingError) throw e;
    throw new ProcessingError('too-large', `Not enough memory to process this image (${(e as Error).message}).`);
  } finally {
    bitmap.close();
  }

  // 4. Encode
  onStage('encoding');
  let data: ArrayBuffer;
  try {
    data = await encodeImage(imageData, outputFormat, settings.quality);
  } catch (e) {
    throw new ProcessingError('encode', `Encoding to ${FORMAT_LABEL[outputFormat]} failed: ${(e as Error).message ?? e}`);
  }
  if (!data || data.byteLength === 0) {
    throw new ProcessingError('encode', `Encoding to ${FORMAT_LABEL[outputFormat]} produced an empty file.`);
  }

  return {
    data,
    format: outputFormat,
    mime: mimeFor(outputFormat),
    inputFormat,
    inputWidth: header.width,
    inputHeight: header.height,
    width: target.width,
    height: target.height,
    inputMetadata,
    outputMetadata: scanMetadata(new Uint8Array(data)),
    ms: Math.round(now() - t0),
  };
}
