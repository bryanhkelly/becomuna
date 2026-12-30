import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rasterSize } from '../src/foundation/raster-size.js';

const chunk = (length: number, write: (data: Buffer) => void) => {
  const data = Buffer.alloc(length);
  write(data);
  return data;
};

void test('reads the size of every supported picture format from its header', () => {
  const png = chunk(33, (data) => {
    data.write('89504e470d0a1a0a0000000d49484452', 'hex');
    data.writeUInt32BE(640, 16);
    data.writeUInt32BE(480, 20);
  });
  assert.deepEqual(rasterSize(png), {
    type: 'image/png',
    width: 640,
    height: 480,
  });
  const jpeg = Buffer.from('ffd8ffe000040000ffc0000b0801e0028001011100', 'hex');
  assert.deepEqual(rasterSize(jpeg), {
    type: 'image/jpeg',
    width: 640,
    height: 480,
  });
  const gif = chunk(13, (data) => {
    data.write('GIF89a', 'latin1');
    data.writeUInt16LE(640, 6);
    data.writeUInt16LE(480, 8);
  });
  assert.equal(rasterSize(gif)?.width, 640);
  const webp = (kind: string, write: (data: Buffer) => void) =>
    chunk(40, (data) => {
      data.write('RIFF', 0, 'latin1');
      data.write('WEBP' + kind, 8, 'latin1');
      write(data);
    });
  for (const data of [
    webp('VP8 ', (at) => {
      at.writeUInt16LE(640, 26);
      at.writeUInt16LE(480, 28);
    }),
    webp('VP8L', (at) => at.writeUInt32LE(639 | (479 << 14), 21)),
    webp('VP8X', (at) => {
      at.writeUIntLE(639, 24, 3);
      at.writeUIntLE(479, 27, 3);
    }),
  ])
    assert.deepEqual(rasterSize(data), {
      type: 'image/webp',
      width: 640,
      height: 480,
    });
  const avif = chunk(80, (data) => {
    data.writeUInt32BE(20, 0);
    data.write('ftypavif', 4, 'latin1');
    for (const [at, width, height] of [
      [24, 64, 48],
      [48, 640, 480],
    ] as const) {
      data.write('ispe', at, 'latin1');
      data.writeUInt32BE(width, at + 8);
      data.writeUInt32BE(height, at + 12);
    }
  });
  assert.deepEqual(rasterSize(avif), {
    type: 'image/avif',
    width: 640,
    height: 480,
  });
});

void test('anything else has no size', () => {
  for (const data of [
    '',
    '<svg xmlns="http://www.w3.org/2000/svg"/>',
    'GIF89',
    'RIFFxxxxWEBPnope'.padEnd(40),
  ])
    assert.equal(rasterSize(Buffer.from(data)), undefined);
  assert.equal(rasterSize(Buffer.from('ffd8ffe0', 'hex')), undefined);
});
