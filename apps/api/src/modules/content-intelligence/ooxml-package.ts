import { crc32, inflateRawSync } from 'node:zlib';

/** Bounded, in-memory reader for untrusted Office Open XML packages.
 * Nothing is written to disk, no path is resolved outside the package and no
 * external relationship is followed. Anything ambiguous is rejected.
 */
const LIMITS = {
  entries: 2_000,
  entryBytes: 64 * 1024 * 1024,
  totalBytes: 256 * 1024 * 1024,
} as const;

function fail(reason: string): never {
  throw new Error('Unsupported Office document: ' + reason);
}

type Entry = {
  method: number;
  crc: number;
  compressed: number;
  size: number;
  offset: number;
};

export type OoxmlPackage = {
  has: (name: string) => boolean;
  read: (name: string) => Buffer;
  /** Lowercase part names; part names are case-insensitive. */
  names: readonly string[];
};

function findEndRecord(source: Buffer) {
  // The end record is last, followed only by a comment of declared length.
  const floor = Math.max(0, source.length - 22 - 0xffff);
  for (let at = source.length - 22; at >= floor; at--) {
    if (
      source.readUInt32LE(at) === 0x06054b50 &&
      at + 22 + source.readUInt16LE(at + 20) === source.length
    ) {
      return at;
    }
  }
  return fail('not a package');
}

export function openOoxmlPackage(bytes: Uint8Array): OoxmlPackage {
  const source = Buffer.from(bytes);
  if (source.length < 22 || source.length > 100 * 1024 * 1024) fail('size');
  const end = findEndRecord(source);
  const count = source.readUInt16LE(end + 10);
  const start = source.readUInt32LE(end + 16);
  if (
    source.readUInt16LE(end + 4) !== 0 ||
    source.readUInt16LE(end + 8) !== count ||
    count === 0xffff ||
    start === 0xffffffff
  ) {
    fail('multi-part or ZIP64 archive');
  }
  if (count > LIMITS.entries) fail('entry count');
  const entries = new Map<string, Entry>();
  let cursor = start;
  let total = 0;
  for (let index = 0; index < count; index++) {
    if (cursor + 46 > end || source.readUInt32LE(cursor) !== 0x02014b50) {
      fail('central directory');
    }
    const flags = source.readUInt16LE(cursor + 8);
    const entry = {
      method: source.readUInt16LE(cursor + 10),
      crc: source.readUInt32LE(cursor + 16),
      compressed: source.readUInt32LE(cursor + 20),
      size: source.readUInt32LE(cursor + 24),
      offset: source.readUInt32LE(cursor + 42),
    };
    const nameEnd = cursor + 46 + source.readUInt16LE(cursor + 28);
    const next =
      nameEnd +
      source.readUInt16LE(cursor + 30) +
      source.readUInt16LE(cursor + 32);
    if (next > end) fail('central directory');
    const name = source.toString('utf8', cursor + 46, nameEnd);
    cursor = next;
    if (flags & 0x1) fail('encrypted');
    if (entry.method !== 0 && entry.method !== 8) fail('compression method');
    total += entry.size;
    if (entry.size > LIMITS.entryBytes || total > LIMITS.totalBytes) {
      fail('expanded size');
    }
    if (
      !name ||
      name.includes('\\') ||
      name.includes('\u0000') ||
      name.startsWith('/') ||
      name.split('/').includes('..')
    ) {
      fail('entry name');
    }
    if (name.endsWith('/')) continue;
    // Two spellings of one part name would be ambiguous.
    const key = name.toLowerCase();
    if (entries.has(key)) fail('duplicate entry');
    entries.set(key, entry);
  }
  return {
    has: (name) => entries.has(name.toLowerCase()),
    names: [...entries.keys()],
    read: (name) => {
      const entry = entries.get(name.toLowerCase()) ?? fail('missing part');
      const at = entry.offset;
      if (at + 30 > start || source.readUInt32LE(at) !== 0x04034b50) {
        fail('local header');
      }
      const data =
        at + 30 + source.readUInt16LE(at + 26) + source.readUInt16LE(at + 28);
      if (data + entry.compressed > start) fail('entry bounds');
      const packed = source.subarray(data, data + entry.compressed);
      let content: Buffer;
      try {
        content =
          entry.method === 0
            ? Buffer.from(packed)
            : inflateRawSync(packed, {
                maxOutputLength: Math.max(entry.size, 1),
              });
      } catch {
        return fail('corrupt entry');
      }
      if (content.length !== entry.size || crc32(content) !== entry.crc) {
        fail('corrupt entry');
      }
      return content;
    },
  };
}
