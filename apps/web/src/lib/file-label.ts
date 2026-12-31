const kinds: Readonly<Record<string, string>> = {
  'application/pdf': 'PDF',
  'application/msword': 'Word document',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':
    'Word document',
  'application/vnd.ms-excel': 'spreadsheet',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':
    'spreadsheet',
  'application/vnd.ms-powerpoint': 'presentation',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':
    'presentation',
  'application/zip': 'ZIP file',
  'text/csv': 'spreadsheet',
  'text/plain': 'text file',
};

/** One way to say a size, so a file reads the same everywhere. */
export function sizeLabel(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  const kilobytes = bytes / 1024;
  return kilobytes < 1024
    ? `${Math.round(kilobytes)} KB`
    : `${(kilobytes / 1024).toFixed(1)} MB`;
}

/** What a stored file is, in words. */
export function fileLabel(contentType: string, size?: number): string {
  const kind =
    kinds[contentType] ??
    (contentType.startsWith('image/')
      ? 'picture'
      : contentType.startsWith('audio/')
        ? 'audio'
        : contentType.startsWith('video/')
          ? 'video'
          : 'file');
  return size === undefined ? kind : `${kind}, ${sizeLabel(size)}`;
}

/**
 * "essay.pdf (PDF, 2 KB)". A file sent before names were kept has none, so
 * its place says which one it is.
 */
export const fileName = (
  file: { fileName: string | null; contentType: string; size?: number },
  otherwise: string,
) =>
  `${file.fileName ?? otherwise} (${fileLabel(file.contentType, file.size)})`;
