/**
 * Format / MIME / extension mapping and output file naming.
 */

export type ImageFormat = 'jpeg' | 'png' | 'webp';
export type TargetFormat = 'original' | ImageFormat;

export const SUPPORTED_FORMATS: readonly ImageFormat[] = ['jpeg', 'png', 'webp'];

const MIME: Record<ImageFormat, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
};

const EXT: Record<ImageFormat, string> = {
  jpeg: 'jpg',
  png: 'png',
  webp: 'webp',
};

export const FORMAT_LABEL: Record<ImageFormat, string> = {
  jpeg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
};

export function mimeFor(format: ImageFormat): string {
  return MIME[format];
}

export function extensionFor(format: ImageFormat): string {
  return EXT[format];
}

export function formatFromMime(mime: string | null | undefined): ImageFormat | null {
  if (!mime) return null;
  const m = mime.toLowerCase().split(';')[0].trim();
  if (m === 'image/jpeg' || m === 'image/jpg' || m === 'image/pjpeg') return 'jpeg';
  if (m === 'image/png' || m === 'image/apng') return 'png';
  if (m === 'image/webp') return 'webp';
  return null;
}

export function formatFromFilename(name: string): ImageFormat | null {
  const ext = name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  switch (ext) {
    case 'jpg':
    case 'jpeg':
    case 'jpe':
    case 'jfif':
      return 'jpeg';
    case 'png':
      return 'png';
    case 'webp':
      return 'webp';
    default:
      return null;
  }
}

export function resolveOutputFormat(target: TargetFormat, input: ImageFormat): ImageFormat {
  return target === 'original' ? input : target;
}

/** Strip directories and the last extension; never returns an empty string. */
export function baseName(name: string): string {
  const file = name.split(/[\\/]/).pop() ?? '';
  const dot = file.lastIndexOf('.');
  const stem = dot > 0 ? file.slice(0, dot) : file;
  // Drop characters that are invalid in file names on common OSes.
  // eslint-disable-next-line no-control-regex
  const clean = stem.replace(/[<>:"|?*\u0000-\u001f]/g, '_').trim();
  return clean || 'image';
}

export function outputFilename(name: string, format: ImageFormat): string {
  return `${baseName(name)}.${extensionFor(format)}`;
}

/**
 * Make every name unique (case-insensitive, like most file systems):
 * ["a.jpg", "a.jpg", "A.jpg"] -> ["a.jpg", "a (2).jpg", "A (3).jpg"]
 */
export function uniqueNames(names: readonly string[]): string[] {
  const used = new Set<string>();
  return names.map((name) => {
    const dot = name.lastIndexOf('.');
    const stem = dot > 0 ? name.slice(0, dot) : name;
    const ext = dot > 0 ? name.slice(dot) : '';
    let candidate = name;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      candidate = `${stem} (${n})${ext}`;
      n++;
    }
    used.add(candidate.toLowerCase());
    return candidate;
  });
}
