import { deflateSync } from 'node:zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = (CRC_TABLE[(c ^ b) & 0xff] ?? 0) ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** A small RGB PNG drawn by `pixel` (test images without an image library). */
export function png(
  width: number,
  height: number,
  pixel: (x: number, y: number) => [number, number, number],
): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) {
    const row = y * (width * 3 + 1);
    raw[row] = 0; // filter: none
    for (let x = 0; x < width; x++) {
      const [r, g, b] = pixel(x, y);
      raw[row + 1 + x * 3] = r;
      raw[row + 2 + x * 3] = g;
      raw[row + 3 + x * 3] = b;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** A garment-like test image: a colored block on white, `shape` decides where. */
export function garmentImage(color: [number, number, number], shape: 'top' | 'long' = 'top') {
  return png(600, 800, (x, y) => {
    const inside =
      shape === 'top'
        ? x > 120 && x < 480 && y > 100 && y < 500
        : x > 200 && x < 400 && y > 80 && y < 760;
    return inside ? color : [255, 255, 255];
  });
}

/** An image no other run has: a few blocks of random colors on white (unique vector). */
export function uniqueImage(): Buffer {
  const blocks = Array.from({ length: 6 }, () => ({
    x: Math.floor(Math.random() * 420),
    y: Math.floor(Math.random() * 620),
    w: 80 + Math.floor(Math.random() * 100),
    h: 80 + Math.floor(Math.random() * 100),
    c: [0, 0, 0].map(() => Math.floor(Math.random() * 256)) as [number, number, number],
  }));
  return png(600, 800, (x, y) => {
    for (const b of blocks) {
      if (x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h) return b.c;
    }
    return [255, 255, 255];
  });
}
