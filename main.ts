// Cutest Kitten Picture Showdown — make.fun entry
// A deterministic, pure-Node (standard library only) program that draws a
// cute cartoon kitten picture programmatically and writes it as a real PNG
// to $MAKEFUN_OUTPUT_DIR/entry.png (default /output/entry.png).
// No network, no downloaded or stock photos, no external assets: every
// pixel is computed here at runtime.
//
// The idea: a tiny cream tabby kitten wearing a little paper crown peeks
// over a soft knitted blanket, paws on the edge, a ball of yarn beside it,
// big round eyes looking straight at the viewer.
//
// Run:  node main.ts        (Node 22.18+; runs its TypeScript as-is)
// The grader runs the same command; the image is 1024x1024, well under 1 MiB.

import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1024;
const H = 1024;
const SS = 2; // supersampling factor: draw at 2048x2048, downsample for smooth edges
const SW = W * SS;
const SH = H * SS;

// ---------------------------------------------------------------------------
// Tiny software rasterizer (float RGB buffer, 0..255 per channel)
// ---------------------------------------------------------------------------

type RGB = [number, number, number];

const buf = new Float32Array(SW * SH * 3);

function clamp255(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : v;
}

/** Blend a color over pixel (x, y) in supersampled coordinates. */
function put(x: number, y: number, c: RGB, alpha: number): void {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  if (xi < 0 || yi < 0 || xi >= SW || yi >= SH) return;
  const i = (yi * SW + xi) * 3;
  const a = alpha < 0 ? 0 : alpha > 1 ? 1 : alpha;
  const inv = 1 - a;
  buf[i] = buf[i] * inv + c[0] * a;
  buf[i + 1] = buf[i + 1] * inv + c[1] * a;
  buf[i + 2] = buf[i + 2] * inv + c[2] * a;
}

/** Fill an ellipse given in output coordinates; color/alpha may vary per pixel. */
function fillEllipse(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: RGB | ((x: number, y: number) => RGB),
  alpha: number | ((x: number, y: number) => number) = 1,
): void {
  const sx0 = Math.max(0, Math.floor((cx - rx) * SS));
  const sy0 = Math.max(0, Math.floor((cy - ry) * SS));
  const sx1 = Math.min(SW, Math.ceil((cx + rx) * SS));
  const sy1 = Math.min(SH, Math.ceil((cy + ry) * SS));
  for (let sy = sy0; sy < sy1; sy++) {
    const y = (sy + 0.5) / SS;
    const dy = (y - cy) / ry;
    for (let sx = sx0; sx < sx1; sx++) {
      const x = (sx + 0.5) / SS;
      const dx = (x - cx) / rx;
      if (dx * dx + dy * dy <= 1) {
        const c = typeof color === "function" ? color(x, y) : color;
        const a = typeof alpha === "function" ? alpha(x, y) : alpha;
        put(sx, sy, c, a);
      }
    }
  }
}

function fillCircle(cx: number, cy: number, r: number, c: RGB, alpha = 1): void {
  fillEllipse(cx, cy, r, r, c, alpha);
}

/** Scanline polygon fill. Points are in output (1024) coordinates. */
function fillPolygon(points: [number, number][], c: RGB, alpha = 1): void {
  const ys = points.map((p) => p[1]);
  const yMin = Math.max(0, Math.floor(Math.min(...ys) * SS));
  const yMax = Math.min(SH, Math.ceil(Math.max(...ys) * SS));
  const n = points.length;
  for (let sy = yMin; sy < yMax; sy++) {
    const y = (sy + 0.5) / SS;
    const xs: number[] = [];
    for (let i = 0; i < n; i++) {
      const [x1, y1] = points[i];
      const [x2, y2] = points[(i + 1) % n];
      if ((y1 <= y && y2 > y) || (y2 <= y && y1 > y)) {
        xs.push(x1 + ((y - y1) / (y2 - y1)) * (x2 - x1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const sx0 = Math.max(0, Math.floor(xs[k] * SS));
      const sx1 = Math.min(SW, Math.ceil(xs[k + 1] * SS));
      for (let sx = sx0; sx < sx1; sx++) put(sx, sy, c, alpha);
    }
  }
}

/** Sample a quadratic bezier into a polyline. */
function quad(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  steps = 28,
): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push([
      u * u * p0[0] + 2 * u * t * p1[0] + t * t * p2[0],
      u * u * p0[1] + 2 * u * t * p1[1] + t * t * p2[1],
    ]);
  }
  return out;
}

/** Distance from a point to a segment, in output coordinates. */
function distToSeg(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + t * dx;
  const cy = y1 + t * dy;
  return Math.hypot(px - cx, py - cy);
}

/** A thick round-capped line (a capsule) between two points. */
function strokeLine(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  width: number,
  c: RGB,
  alpha = 1,
): void {
  const r = width / 2;
  const sx0 = Math.max(0, Math.floor((Math.min(x1, x2) - r) * SS));
  const sy0 = Math.max(0, Math.floor((Math.min(y1, y2) - r) * SS));
  const sx1 = Math.min(SW, Math.ceil((Math.max(x1, x2) + r) * SS));
  const sy1 = Math.min(SH, Math.ceil((Math.max(y1, y2) + r) * SS));
  for (let sy = sy0; sy < sy1; sy++) {
    const y = (sy + 0.5) / SS;
    for (let sx = sx0; sx < sx1; sx++) {
      const x = (sx + 0.5) / SS;
      if (distToSeg(x, y, x1, y1, x2, y2) <= r) put(sx, sy, c, alpha);
    }
  }
}

/** A thick round-capped stroke along a quadratic bezier curve. */
function strokeQuad(
  p0: [number, number],
  p1: [number, number],
  p2: [number, number],
  width: number,
  c: RGB,
  alpha = 1,
): void {
  const pts = quad(p0, p1, p2, 24);
  for (let i = 0; i + 1 < pts.length; i++) {
    strokeLine(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], width, c, alpha);
  }
}

/** A smooth vertical gradient painted across the whole canvas. */
function verticalGradient(stops: [number, RGB][]): void {
  for (let sy = 0; sy < SH; sy++) {
    const t = sy / (SH - 1);
    let i = 0;
    while (i < stops.length - 2 && t > stops[i + 1][0]) i++;
    const [t0, c0] = stops[i];
    const [t1, c1] = stops[i + 1];
    const f = Math.max(0, Math.min(1, (t - t0) / (t1 - t0)));
    const r = c0[0] + (c1[0] - c0[0]) * f;
    const g = c0[1] + (c1[1] - c0[1]) * f;
    const b = c0[2] + (c1[2] - c0[2]) * f;
    for (let sx = 0; sx < SW; sx++) put(sx, sy, [r, g, b], 1);
  }
}

/** Tiny deterministic PRNG (mulberry32) for the bokeh placement. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------------------------------------------------------------------------
// Palette
// ---------------------------------------------------------------------------

const BG_TOP: RGB = [246, 214, 232]; // soft rose pink
const BG_MID: RGB = [253, 236, 214]; // warm cream
const BG_BOT: RGB = [214, 232, 250]; // pale sky blue
const GLOW: RGB = [255, 250, 230];
const FUR: RGB = [250, 224, 178]; // cream tabby
const FUR_DARK: RGB = [226, 178, 118]; // ginger tabby stripes
const FUR_LIGHT: RGB = [255, 246, 226];
const CREAM: RGB = [255, 248, 232];
const EAR_INNER: RGB = [244, 160, 170];
const NOSE: RGB = [224, 110, 130];
const EYE_GREEN: RGB = [96, 150, 96];
const EYE_DARK: RGB = [38, 48, 36];
const MOUTH: RGB = [150, 96, 80];
const BLUSH: RGB = [248, 170, 168];
const WHITE: RGB = [255, 255, 255];
const WHISKER: RGB = [120, 100, 90];
const BLANKET: RGB = [168, 208, 196]; // soft mint
const BLANKET_DARK: RGB = [138, 184, 170];
const BLANKET_LIGHT: RGB = [196, 228, 216];
const CROWN: RGB = [255, 214, 90];
const CROWN_DARK: RGB = [232, 178, 52];
const YARN: RGB = [238, 130, 150];
const YARN_DARK: RGB = [214, 96, 122];
const SHADOW: RGB = [110, 80, 90];

// ---------------------------------------------------------------------------
// The picture
// ---------------------------------------------------------------------------

function draw(): void {
  // --- backdrop: pastel dawn gradient, soft glow behind the kitten ---
  verticalGradient([
    [0, BG_TOP],
    [0.5, BG_MID],
    [1, BG_BOT],
  ]);
  fillEllipse(512, 430, 540, 540, GLOW, (x, y) => {
    const d = Math.hypot(x - 512, y - 430) / 540;
    return Math.max(0, 0.5 * (1 - d * d));
  });

  // --- soft bokeh dots + tiny hearts floating in the air ---
  const rand = mulberry32(20261203);
  const bokeh: RGB[] = [
    [255, 255, 255],
    [255, 200, 215],
    [255, 240, 200],
    [205, 225, 250],
  ];
  for (let i = 0; i < 18; i++) {
    const bx = 40 + rand() * 944;
    const by = 30 + rand() * 300;
    const br = 8 + rand() * 20;
    fillCircle(bx, by, br, bokeh[i % 4], 0.16 + rand() * 0.12);
  }
  // little hearts: two circles + a triangle
  const heart = (cx: number, cy: number, s: number, a: number): void => {
    fillCircle(cx - 7 * s, cy - 3 * s, 8 * s, EAR_INNER, a);
    fillCircle(cx + 7 * s, cy - 3 * s, 8 * s, EAR_INNER, a);
    fillPolygon(
      [
        [cx - 15 * s, cy],
        [cx + 15 * s, cy],
        [cx, cy + 16 * s],
      ],
      EAR_INNER,
      a,
    );
  };
  heart(150, 180, 1.0, 0.55);
  heart(872, 130, 0.8, 0.5);
  heart(905, 330, 0.65, 0.45);
  heart(120, 400, 0.7, 0.4);

  // --- a butterfly drifting by, top right ---
  const wing = (cx: number, cy: number, s: number, flip: number): void => {
    fillEllipse(cx + flip * 16 * s, cy - 10 * s, 16 * s, 20 * s, [255, 190, 210], 0.9);
    fillEllipse(cx + flip * 14 * s, cy + 14 * s, 11 * s, 13 * s, [255, 220, 130], 0.9);
  };
  wing(830, 220, 1.0, -1);
  wing(830, 220, 1.0, 1);
  fillEllipse(830, 220, 5, 16, [90, 70, 80], 0.9);

  // --- soft shadow of the kitten on the blanket ---
  fillEllipse(512, 760, 300, 46, SHADOW, 0.13);

  // --- triangle ears (behind the head) ---
  const leftEar: [number, number][] = [
    [300, 300],
    [268, 138],
    [408, 232],
  ];
  fillPolygon(leftEar, FUR);
  const leftEarInner: [number, number][] = [
    [312, 272],
    [292, 176],
    [384, 238],
  ];
  fillPolygon(leftEarInner, EAR_INNER);
  const mirror = (pts: [number, number][]): [number, number][] =>
    pts.map(([x, y]) => [1024 - x, y] as [number, number]);
  fillPolygon(mirror(leftEar), FUR);
  fillPolygon(mirror(leftEarInner), EAR_INNER);

  // --- head: big, round, cream tabby ---
  fillEllipse(512, 470, 288, 268, FUR);
  // warm rim: ginger tint fading in toward the edges
  fillEllipse(512, 470, 288, 268, FUR_DARK, (x, y) => {
    const dx = (x - 512) / 288;
    const dy = (y - 470) / 268;
    const d = Math.min(1, Math.sqrt(dx * dx + dy * dy));
    return d < 0.66 ? 0 : 0.22 * ((d - 0.66) / 0.34);
  });
  // light forehead patch
  fillEllipse(512, 330, 160, 95, FUR_LIGHT, 0.4);
  // soft light from the top left, so the fur reads round and warm
  fillEllipse(420, 330, 150, 110, WHITE, 0.08);

  // --- tabby stripes on the forehead ---
  const stripe = (cx: number, w: number, h: number, tilt: number): void => {
    fillPolygon(
      [
        [cx - w, 240 - tilt],
        [cx + w, 240 + tilt],
        [cx + w * 0.7, 240 + h + tilt],
        [cx - w * 0.7, 240 + h - tilt],
      ],
      FUR_DARK,
      0.75,
    );
  };
  stripe(452, 12, 62, 6);
  stripe(512, 13, 72, 0);
  stripe(572, 12, 62, -6);
  // cheek stripes
  strokeLine(300, 560, 340, 580, 10, FUR_DARK, 0.5);
  strokeLine(724, 560, 684, 580, 10, FUR_DARK, 0.5);

  // --- tiny paper crown, tilted playfully on the head ---
  const crown: [number, number][] = [
    [428, 252],
    [440, 196],
    [472, 232],
    [500, 182],
    [530, 230],
    [562, 196],
    [572, 252],
    [500, 268],
  ];
  fillPolygon(crown, CROWN);
  fillPolygon(
    [
      [428, 252],
      [572, 252],
      [500, 268],
    ],
    CROWN_DARK,
    0.6,
  );
  fillCircle(440, 196, 7, EAR_INNER, 0.95);
  fillCircle(500, 182, 7, EAR_INNER, 0.95);
  fillCircle(562, 196, 7, EAR_INNER, 0.95);

  // --- big round green eyes, looking straight at the viewer ---
  const eye = (cx: number): void => {
    fillCircle(cx, 452, 52, EYE_GREEN);
    fillCircle(cx, 452, 30, EYE_DARK);
    fillCircle(cx, 452, 12, [20, 26, 20]);
    fillCircle(cx - 16, 432, 16, WHITE, 0.95);
    fillCircle(cx + 18, 470, 7, WHITE, 0.85);
  };
  eye(402);
  eye(622);
  // long kitten lashes, just a few
  strokeLine(360, 408, 344, 392, 5, EYE_DARK, 0.9);
  strokeLine(380, 402, 370, 382, 5, EYE_DARK, 0.9);
  strokeLine(664, 408, 680, 392, 5, EYE_DARK, 0.9);
  strokeLine(644, 402, 654, 382, 5, EYE_DARK, 0.9);

  // --- cream muzzle patch ---
  fillEllipse(512, 590, 132, 92, CREAM, 0.98);

  // --- tiny pink triangle nose ---
  const nose: [number, number][] = [
    [486, 548],
    [538, 548],
    [512, 576],
  ];
  fillPolygon(nose, NOSE);
  fillEllipse(496, 554, 7, 4, WHITE, 0.7);

  // --- little "w" mouth, with a tiny pink tongue peeking out ---
  fillEllipse(512, 620, 22, 14, [240, 130, 145], 0.95);
  strokeQuad([512, 576], [492, 592], [482, 606], 5, MOUTH, 0.9);
  strokeQuad([512, 576], [532, 592], [542, 606], 5, MOUTH, 0.9);

  // --- blush cheeks ---
  fillEllipse(330, 566, 44, 28, BLUSH, 0.55);
  fillEllipse(694, 566, 44, 28, BLUSH, 0.55);

  // --- whiskers, long and delicate ---
  const whiskerSet = (side: number): void => {
    const bx = 512 + side * 130;
    strokeLine(bx, 560, bx + side * 150, 530, 4, WHISKER, 0.65);
    strokeLine(bx, 580, bx + side * 155, 580, 4, WHISKER, 0.65);
    strokeLine(bx, 600, bx + side * 145, 630, 4, WHISKER, 0.65);
  };
  whiskerSet(-1);
  whiskerSet(1);

  // --- the blanket: soft mint, scalloped top edge, kitten peeking over it ---
  const blanketTop = (x: number): number => {
    // gentle scallops across the blanket edge
    return 700 + 14 * Math.sin((x / 1024) * Math.PI * 8);
  };
  // fill the blanket region down to the bottom of the canvas
  for (let sy = Math.floor(700 * SS); sy < SH; sy++) {
    const y = (sy + 0.5) / SS;
    for (let sx = 0; sx < SW; sx++) {
      const x = (sx + 0.5) / SS;
      if (y >= blanketTop(x)) {
        // subtle vertical knit stripes
        const knit = 0.5 + 0.5 * Math.sin((x / 1024) * Math.PI * 48);
        const shade = 0.94 + 0.06 * knit;
        put(sx, sy, [BLANKET[0] * shade, BLANKET[1] * shade, BLANKET[2] * shade], 1);
      }
    }
  }
  // folded top edge of the blanket, a lighter band along the scallops
  for (let sx = 0; sx < SW; sx++) {
    const x = (sx + 0.5) / SS;
    const top = blanketTop(x);
    for (let sy = Math.floor((top - 16) * SS); sy < Math.floor(top * SS); sy++) {
      if (sy >= 0 && sy < SH) put(sx, sy, BLANKET_LIGHT, 0.95);
    }
  }
  // blanket shadow where the head rests on it
  fillEllipse(512, 712, 250, 26, SHADOW, 0.12);

  // --- little paws gripping the blanket edge ---
  const paw = (cx: number): void => {
    fillEllipse(cx, 726, 62, 44, FUR);
    fillEllipse(cx, 726, 62, 44, FUR_LIGHT, 0.25);
    strokeLine(cx - 18, 706, cx - 18, 748, 4, FUR_DARK, 0.5);
    strokeLine(cx + 18, 706, cx + 18, 748, 4, FUR_DARK, 0.5);
  };
  paw(398);
  paw(626);

  // --- a ball of yarn on the blanket, bottom right, with a loose thread ---
  fillCircle(848, 884, 78, YARN);
  // yarn wraps: darker arcs across the ball
  strokeQuad([776, 850], [848, 830], [920, 856], 10, YARN_DARK, 0.8);
  strokeQuad([772, 892], [848, 872], [924, 894], 10, YARN_DARK, 0.8);
  strokeQuad([790, 940], [848, 912], [912, 936], 10, YARN_DARK, 0.8);
  // loose thread curling away from the ball toward the kitten
  strokeQuad([780, 900], [700, 940], [640, 880], 6, YARN_DARK, 0.9);
  strokeQuad([640, 880], [600, 840], [620, 800], 5, YARN_DARK, 0.85);
  fillCircle(848, 884, 78, [255, 255, 255], 0.08);

  // --- tiny paw print stitched on the blanket, bottom left ---
  const print = (cx: number, cy: number, s: number): void => {
    fillEllipse(cx, cy + 8 * s, 11 * s, 9 * s, BLANKET_DARK, 0.8);
    fillCircle(cx - 13 * s, cy - 5 * s, 5.5 * s, BLANKET_DARK, 0.8);
    fillCircle(cx - 4.5 * s, cy - 10 * s, 5.5 * s, BLANKET_DARK, 0.8);
    fillCircle(cx + 4.5 * s, cy - 10 * s, 5.5 * s, BLANKET_DARK, 0.8);
    fillCircle(cx + 13 * s, cy - 5 * s, 5.5 * s, BLANKET_DARK, 0.8);
  };
  print(150, 900, 1.0);
}

// ---------------------------------------------------------------------------
// Downsample + PNG encode (pure node:zlib, filter per row)
// ---------------------------------------------------------------------------

function crc32(data: Buffer): number {
  let table = crc32.table;
  if (!table) {
    table = new Int32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c;
    }
    crc32.table = table;
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = table[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}
crc32.table = null as unknown as Int32Array;

function chunk(type: string, data: Buffer): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  data.copy(out, 8);
  out.writeUInt32BE(crc32(Buffer.concat([Buffer.from(type, "ascii"), data])), 8 + data.length);
  return out;
}

function encodePNG(): Buffer {
  // downsample SSxSS -> 1024x1024 RGB
  const px = Buffer.alloc(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const i = ((y * SS + sy) * SW + (x * SS + sx)) * 3;
          r += buf[i];
          g += buf[i + 1];
          b += buf[i + 2];
        }
      }
      const n = SS * SS;
      const o = (y * W + x) * 3;
      // gentle vignette: darken the very corners a touch
      const dx = (x - W / 2) / (W / 2);
      const dy = (y - H / 2) / (H / 2);
      const d = Math.min(1, Math.sqrt(dx * dx + dy * dy));
      const vig = d > 0.85 ? 1 - 0.08 * ((d - 0.85) / 0.15) : 1;
      px[o] = clamp255((r / n) * vig);
      px[o + 1] = clamp255((g / n) * vig);
      px[o + 2] = clamp255((b / n) * vig);
    }
  }

  // scanlines: pick the best of filters 0 (None), 1 (Sub), 2 (Up) per row
  const stride = W * 3;
  const raw = Buffer.alloc(H * (stride + 1));
  const prev = Buffer.alloc(stride);
  for (let y = 0; y < H; y++) {
    const row = px.subarray(y * stride, (y + 1) * stride);
    let best: Buffer | null = null;
    let bestScore = Infinity;
    for (const f of [0, 1, 2]) {
      const line = Buffer.alloc(stride + 1);
      line[0] = f;
      let score = 0;
      for (let i = 0; i < stride; i++) {
        let v: number;
        if (f === 0) v = row[i];
        else if (f === 1) v = row[i] - (i >= 3 ? row[i - 3] : 0);
        else v = row[i] - prev[i];
        line[i + 1] = v & 0xff;
        const s = v & 0xff;
        score += s < 128 ? s : 256 - s;
      }
      if (score < bestScore) {
        bestScore = score;
        best = line;
      }
    }
    best!.copy(raw, y * (stride + 1));
    row.copy(prev);
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // color type: truecolor RGB
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// ---------------------------------------------------------------------------

function main(): void {
  draw();
  const png = encodePNG();
  const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
  mkdirSync(outDir, { recursive: true });
  const outPath = `${outDir}/entry.png`;
  writeFileSync(outPath, png);
  console.log(`wrote ${outPath} (${W}x${H}, ${png.length} bytes)`);
}

main();
