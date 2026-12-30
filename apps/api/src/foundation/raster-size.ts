/** Reads a picture's size from its own header. The declared type is not
 * trusted; anything unrecognized is undefined. */
export type RasterSize = { type: string; width: number; height: number };

export function pngSize(data: Buffer) {
  return data.length > 24 &&
    data.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
    data.toString('latin1', 12, 16) === 'IHDR'
    ? {
        type: 'image/png' as const,
        width: data.readUInt32BE(16),
        height: data.readUInt32BE(20),
      }
    : undefined;
}

export function jpegSize(data: Buffer) {
  if (data.length < 4 || data.readUInt16BE(0) !== 0xffd8) return undefined;
  let at = 2;
  while (at + 9 <= data.length && data[at] === 0xff) {
    const marker = data[at + 1] ?? 0;
    // Frame headers are C0 to CF, except the three tables among them.
    if (
      marker >= 0xc0 &&
      marker <= 0xcf &&
      ![0xc4, 0xc8, 0xcc].includes(marker)
    )
      return {
        type: 'image/jpeg' as const,
        height: data.readUInt16BE(at + 5),
        width: data.readUInt16BE(at + 7),
      };
    at += 2 + data.readUInt16BE(at + 2);
  }
  return undefined;
}

function gifSize(data: Buffer) {
  return data.length >= 10 && /^GIF8[79]a$/.test(data.toString('latin1', 0, 6))
    ? {
        type: 'image/gif',
        width: data.readUInt16LE(6),
        height: data.readUInt16LE(8),
      }
    : undefined;
}

function webpSize(data: Buffer) {
  if (
    data.length < 30 ||
    data.toString('latin1', 0, 4) !== 'RIFF' ||
    data.toString('latin1', 8, 12) !== 'WEBP'
  )
    return undefined;
  const type = 'image/webp';
  switch (data.toString('latin1', 12, 16)) {
    case 'VP8 ':
      return {
        type,
        width: data.readUInt16LE(26) & 0x3fff,
        height: data.readUInt16LE(28) & 0x3fff,
      };
    case 'VP8L': {
      const bits = data.readUInt32LE(21);
      return {
        type,
        width: (bits & 0x3fff) + 1,
        height: ((bits >>> 14) & 0x3fff) + 1,
      };
    }
    case 'VP8X':
      return {
        type,
        width: data.readUIntLE(24, 3) + 1,
        height: data.readUIntLE(27, 3) + 1,
      };
    default:
      return undefined;
  }
}

function avifSize(data: Buffer) {
  if (
    data.length < 16 ||
    data.toString('latin1', 4, 8) !== 'ftyp' ||
    !/avi[fs]/.test(
      data.toString('latin1', 8, Math.min(data.readUInt32BE(0), 256)),
    )
  )
    return undefined;
  // The picture's own extent is the largest; tiles and thumbnails are smaller.
  const header = data.subarray(0, 64 * 1024);
  let width = 0;
  let height = 0;
  for (
    let at = header.indexOf('ispe');
    at >= 0 && at + 16 <= header.length;
    at = header.indexOf('ispe', at + 4)
  ) {
    const found = [
      header.readUInt32BE(at + 8),
      header.readUInt32BE(at + 12),
    ] as const;
    if (found[0] * found[1] > width * height) [width, height] = found;
  }
  return width ? { type: 'image/avif', width, height } : undefined;
}

export function rasterSize(bytes: Uint8Array): RasterSize | undefined {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return (
    pngSize(data) ??
    jpegSize(data) ??
    gifSize(data) ??
    webpSize(data) ??
    avifSize(data)
  );
}
