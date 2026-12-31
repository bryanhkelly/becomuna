/** A file listed in a zip. Its bytes are read only when asked for. */
export interface ZipEntry {
  name: string;
  size: number;
  read: () => Promise<Blob>;
}

const entryMaximum = 2_000;
const endRecordSize = 22;
const commentMaximum = 65_535;

const crcTable = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  return value;
});

async function view(blob: Blob, start: number, end: number) {
  return new DataView(await blob.slice(start, end).arrayBuffer());
}

function damaged(): never {
  throw new Error('The zip file is damaged. Make it again.');
}

/** Read one entry, trusting neither its stated size nor its checksum. */
async function readEntry(
  zip: Blob,
  entry: {
    offset: number;
    method: number;
    packed: number;
    size: number;
    crc: number;
  },
) {
  const header = await view(zip, entry.offset, entry.offset + 30);
  if (header.byteLength < 30 || header.getUint32(0, true) !== 0x04034b50) {
    return damaged();
  }
  const start =
    entry.offset + 30 + header.getUint16(26, true) + header.getUint16(28, true);
  const stored = zip.slice(start, start + entry.packed);
  const stream: ReadableStream<Uint8Array> =
    entry.method === 0
      ? stored.stream()
      : stored.stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  let crc = 0xffffffff;
  for (;;) {
    const { done, value } = await reader.read().catch(damaged);
    if (done) break;
    size += value.byteLength;
    if (size > entry.size) {
      void reader.cancel().catch(() => undefined);
      return damaged();
    }
    for (const byte of value) {
      crc = crcTable[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
    }
    if (entry.method !== 0) chunks.push(new Uint8Array(value));
  }
  if (size !== entry.size || (crc ^ 0xffffffff) >>> 0 !== entry.crc) {
    return damaged();
  }
  return entry.method === 0 ? stored : new Blob(chunks);
}

/** The files in a zip, listed from its directory. Folders are left out. */
export async function listZip(zip: Blob): Promise<ZipEntry[]> {
  const tailStart = Math.max(0, zip.size - endRecordSize - commentMaximum);
  const tail = await view(zip, tailStart, zip.size);
  let end = tail.byteLength - endRecordSize;
  while (end >= 0 && tail.getUint32(end, true) !== 0x06054b50) end -= 1;
  if (end < 0) throw new Error('This is not a zip file.');
  const count = tail.getUint16(end + 10, true);
  const directorySize = tail.getUint32(end + 12, true);
  const directoryStart = tail.getUint32(end + 16, true);
  if (count === 0xffff || directoryStart === 0xffffffff) {
    throw new Error('The zip file is too large. Keep it under 4 GB.');
  }
  if (count > entryMaximum) {
    throw new Error(`A zip file can hold at most ${entryMaximum} files.`);
  }
  if (directoryStart + directorySize > tailStart + end) return damaged();
  const directory = await view(
    zip,
    directoryStart,
    directoryStart + directorySize,
  );
  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  let at = 0;
  for (let index = 0; index < count; index += 1) {
    if (
      at + 46 > directory.byteLength ||
      directory.getUint32(at, true) !== 0x02014b50
    ) {
      return damaged();
    }
    const nameLength = directory.getUint16(at + 28, true);
    const next =
      at +
      46 +
      nameLength +
      directory.getUint16(at + 30, true) +
      directory.getUint16(at + 32, true);
    if (next > directory.byteLength) return damaged();
    const name = new TextDecoder()
      .decode(new Uint8Array(directory.buffer, at + 46, nameLength))
      .replaceAll('\\', '/');
    const entry = {
      method: directory.getUint16(at + 10, true),
      crc: directory.getUint32(at + 16, true),
      packed: directory.getUint32(at + 20, true),
      size: directory.getUint32(at + 24, true),
      offset: directory.getUint32(at + 42, true),
    };
    const encrypted = (directory.getUint16(at + 8, true) & 1) === 1;
    at = next;
    if (name.endsWith('/')) continue;
    if (encrypted) {
      throw new Error('The zip file has a password. Make it without one.');
    }
    if (entry.method !== 0 && entry.method !== 8) {
      throw new Error(
        `${name} is packed in a way that cannot be read. Make an ordinary zip file.`,
      );
    }
    if ([entry.packed, entry.size, entry.offset].includes(0xffffffff)) {
      throw new Error('The zip file is too large. Keep it under 4 GB.');
    }
    if (names.has(name)) throw new Error(`The zip file holds ${name} twice.`);
    names.add(name);
    entries.push({
      name,
      size: entry.size,
      read: () => readEntry(zip, entry),
    });
  }
  return entries;
}
