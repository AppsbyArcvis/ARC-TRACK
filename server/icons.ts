import zlib from "node:zlib";

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function pointInPoly(px: number, py: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = yi > py !== yj > py && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

const MAUVE_POLY: [number, number][] = [
  [24, 186],
  [216, 106],
  [216, 160],
  [12, 250],
];
const GOLD_POLY: [number, number][] = [
  [264, 290],
  [456, 184],
  [456, 230],
  [264, 340],
];
const CLAY_POLY: [number, number][] = [
  [216, 104],
  [266, 86],
  [266, 350],
  [216, 384],
];

const iconCache = new Map<number, Buffer>();

/** Generates a crisp valid RGBA PNG app icon of the ARC-TRACK brand mark (Arcvis palette) at any square pixel size (192, 512). */
export function generateAppIconPng(size: number): Buffer {
  const cached = iconCache.get(size);
  if (cached) return cached;

  const raw = Buffer.alloc((1 + size * 4) * size);
  const pad = size * 0.14;
  const inner = size - pad * 2;
  const radius = size * 0.22;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (1 + size * 4);
    raw[rowStart] = 0;

    const t = y / size;
    const bgR = Math.round(54 * (1 - t) + 36 * t);
    const bgG = Math.round(31 * (1 - t) + 19 * t);
    const bgB = Math.round(47 * (1 - t) + 31 * t);

    const ly = ((y - pad) / inner) * 480 + 350 / 2 - 240 + 60;

    for (let x = 0; x < size; x++) {
      const px = rowStart + 1 + x * 4;
      const lx = ((x - pad) / inner) * 480;

      const cx = Math.max(radius, Math.min(size - radius, x));
      const cy = Math.max(radius, Math.min(size - radius, y));
      const cornerDist = Math.hypot(x - cx, y - cy);
      if (cornerDist > radius + 0.5) {
        raw[px] = 0;
        raw[px + 1] = 0;
        raw[px + 2] = 0;
        raw[px + 3] = 0;
        continue;
      }

      let r = bgR;
      let g = bgG;
      let b = bgB;

      if (distToSegment(lx, ly, 70, 226, 216, 322) < 5.5) {
        r = 181;
        g = 168;
        b = 174;
      }

      if (pointInPoly(lx, ly, MAUVE_POLY)) {
        r = 0x82;
        g = 0x79;
        b = 0x85;
      } else if (pointInPoly(lx, ly, GOLD_POLY)) {
        r = 0xe0;
        g = 0xaa;
        b = 0x62;
      } else if (pointInPoly(lx, ly, CLAY_POLY)) {
        r = 0xb8;
        g = 0x71;
        b = 0x53;
      }

      const alpha = cornerDist > radius - 0.5 ? Math.round(Math.max(0, Math.min(1, radius + 0.5 - cornerDist)) * 255) : 255;
      raw[px] = r;
      raw[px + 1] = g;
      raw[px + 2] = b;
      raw[px + 3] = alpha;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressed = zlib.deflateSync(raw, { level: 6 });
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", compressed),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);

  iconCache.set(size, png);
  return png;
}
