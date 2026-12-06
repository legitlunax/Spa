import { GRID_SIZE, TOTAL_BITS, createSeededRng } from './bitfield';
import type { GeometricFormDef, ShapeId } from './types';

export type CompressionMethod = 'dynamic' | 'hybrid' | 'dictionary' | 'quadtree';

export interface EncodedPrimitive {
  dictIndex: number;
  shapeId: ShapeId;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
}

export interface QuadtreeLeaf {
  x: number;
  y: number;
  size: number;
  value: 0 | 1;
}

export interface MovementForm {
  startX: number;
  startY: number;
  dirs: number[]; // Freeman 8-direction codes (0..7)
  points: Array<{ x: number; y: number }>;
}

export interface IncrementalForm {
  x0: number;
  y0: number;
  vx: number;
  vy: number;
  ax: number;
  ay: number;
  steps: number;
  points: Array<{ x: number; y: number }>;
}

export interface SpaceJumpForm {
  x0: number;
  y0: number;
  dx: number;
  dy: number;
  steps: number;
  points: Array<{ x: number; y: number }>;
}

export interface SelfSimilarityJump {
  srcBx: number;
  srcBy: number;
  dstBx: number;
  dstBy: number;
  rot: number; // 0..3 (multiples of 90 deg)
  bitsCopied: number;
}

export interface VortexForm {
  cx: number;
  cy: number;
  initDir: number; // 0=E, 1=N, 2=W, 3=S
  chirality: 0 | 1; // 0=CCW, 1=CW
  steps: number; // 1..63 bits along spaced Archimedean outward spiral
  points: Array<{ x: number; y: number }>;
}

export interface DynamicFormsBreakdown {
  vortexForms: VortexForm[];
  movementForms: MovementForm[];
  incrementalForms: IncrementalForm[];
  spaceJumpForms: SpaceJumpForm[];
  selfSimJumps: SelfSimilarityJump[];
  vortexBits: number;
  movementBits: number;
  incrementalBits: number;
  spaceJumpBits: number;
  selfSimBits: number;
}

export interface CompressionStats {
  method: CompressionMethod;
  originalBits: number;
  originalBytes: number;
  compressedBits: number;
  compressedBytes: number;
  headerBits: number;
  geometryBits: number;
  residualBits: number;
  compressionRatio: number; // originalBits / compressedBits (>1 shrinks, <1 expands)
  percentOfOriginal: number; // (compressedBits / originalBits) * 100
  fieldEntropy: number; // Shannon binary entropy in bits/bit (0..1)
  residualEntropy: number;
  primitiveCount: number;
  bitsCoveredByGeometry: number;
  quadtreeLeaves: number;
  quadtreeSplits: number;
  residualEncoding: 'elias-rle' | 'hilbert-rle' | 'raw' | 'quadtree';
  losslessVerified: boolean;
  bitErrors: number;
  encodeMs: number;
  decodeMs: number;
}

export interface CompressionResult {
  bytes: Uint8Array;
  stats: CompressionStats;
  primitives: EncodedPrimitive[];
  quadtreeLeaves: QuadtreeLeaf[];
  dynamicForms: DynamicFormsBreakdown;
  geometryLayer: Uint8Array;
  residualLayer: Uint8Array;
  reconstructed: Uint8Array;
  dictionaryIds: ShapeId[];
}

const MAGIC = [0x42, 0x46, 0x47, 0x43] as const; // "BFGC" (Bitform Geometric Codec)
const FORMAT_VERSION = 2;

// Freeman 8-direction neighbor deltas (counter-clockwise from East)
const FREEMAN_DX = [1, 1, 0, -1, -1, -1, 0, 1] as const;
const FREEMAN_DY = [0, -1, -1, -1, 0, 1, 1, 1] as const;

// Orthogonal cardinal directions for spaced Archimedean Vortex Spirals (E, N, W, S)
const ORTHO_DX = [1, 0, -1, 0] as const;
const ORTHO_DY = [0, -1, 0, 1] as const;

class BitWriter {
  private bytes: number[] = [];
  private currentByte = 0;
  private bitPos = 0; // 0..7 MSB-first
  public totalBits = 0;

  writeBit(bit: 0 | 1): void {
    this.currentByte = (this.currentByte << 1) | (bit & 1);
    this.bitPos++;
    this.totalBits++;
    if (this.bitPos === 8) {
      this.bytes.push(this.currentByte);
      this.currentByte = 0;
      this.bitPos = 0;
    }
  }

  writeBits(value: number, width: number): void {
    for (let i = width - 1; i >= 0; i--) {
      this.writeBit(((value >>> i) & 1) as 0 | 1);
    }
  }

  writeSigned(value: number, width: number): void {
    const bias = 1 << (width - 1);
    const encoded = Math.max(0, Math.min((1 << width) - 1, Math.round(value) + bias));
    this.writeBits(encoded, width);
  }

  /**
   * Elias Gamma universal code for positive integers n >= 1.
   */
  writeEliasGamma(n: number): void {
    const val = Math.max(1, Math.floor(n));
    const bitLen = 32 - Math.clz32(val);
    const zeros = bitLen - 1;
    for (let i = 0; i < zeros; i++) {
      this.writeBit(0);
    }
    this.writeBits(val, bitLen);
  }

  toUint8Array(): Uint8Array {
    if (this.bitPos > 0) {
      this.bytes.push(this.currentByte << (8 - this.bitPos));
    }
    return new Uint8Array(this.bytes);
  }
}

class BitReader {
  private bytes: Uint8Array;
  private byteIdx = 0;
  private bitPos = 0;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
  }

  readBit(): 0 | 1 {
    if (this.byteIdx >= this.bytes.length) return 0;
    const bit = ((this.bytes[this.byteIdx] >>> (7 - this.bitPos)) & 1) as 0 | 1;
    this.bitPos++;
    if (this.bitPos === 8) {
      this.bitPos = 0;
      this.byteIdx++;
    }
    return bit;
  }

  readBits(width: number): number {
    let val = 0;
    for (let i = 0; i < width; i++) {
      val = (val << 1) | this.readBit();
    }
    return val >>> 0;
  }

  readSigned(width: number): number {
    const bias = 1 << (width - 1);
    return this.readBits(width) - bias;
  }

  readEliasGamma(): number {
    let zeros = 0;
    while (this.readBit() === 0 && zeros < 30) {
      zeros++;
    }
    let val = 1;
    for (let i = 0; i < zeros; i++) {
      val = (val << 1) | this.readBit();
    }
    return val;
  }
}

/**
 * Exact Order-8 Hilbert space-filling curve bijection: d (0..65535) -> (x, y) in 256x256.
 * Cached lazily into flat Uint8Arrays for sub-millisecond scans.
 */
let HILBERT_ORDER_X: Uint8Array | null = null;
let HILBERT_ORDER_Y: Uint8Array | null = null;

function ensureHilbertLookup(): { xs: Uint8Array; ys: Uint8Array } {
  if (HILBERT_ORDER_X && HILBERT_ORDER_Y) {
    return { xs: HILBERT_ORDER_X, ys: HILBERT_ORDER_Y };
  }
  const xs = new Uint8Array(TOTAL_BITS);
  const ys = new Uint8Array(TOTAL_BITS);
  for (let d = 0; d < TOTAL_BITS; d++) {
    let t = d;
    let x = 0;
    let y = 0;
    for (let s = 1; s < GRID_SIZE; s <<= 1) {
      const rx = 1 & (t >> 1);
      const ry = 1 & (t ^ rx);
      if (ry === 0) {
        if (rx === 1) {
          x = s - 1 - x;
          y = s - 1 - y;
        }
        const tmp = x;
        x = y;
        y = tmp;
      }
      x += s * rx;
      y += s * ry;
      t >>= 2;
    }
    xs[d] = x;
    ys[d] = y;
  }
  HILBERT_ORDER_X = xs;
  HILBERT_ORDER_Y = ys;
  return { xs, ys };
}

function gridToHilbert1D(grid: Uint8Array): Uint8Array {
  const { xs, ys } = ensureHilbertLookup();
  const out = new Uint8Array(TOTAL_BITS);
  for (let d = 0; d < TOTAL_BITS; d++) {
    out[d] = grid[ys[d] * GRID_SIZE + xs[d]];
  }
  return out;
}

function hilbert1DToGrid(stream: Uint8Array): Uint8Array {
  const { xs, ys } = ensureHilbertLookup();
  const grid = new Uint8Array(TOTAL_BITS);
  for (let d = 0; d < TOTAL_BITS; d++) {
    grid[ys[d] * GRID_SIZE + xs[d]] = stream[d];
  }
  return grid;
}

/**
 * Computes Shannon binary entropy H(p) in bits per symbol (0.0 = constant, 1.0 = fair 50/50 noise).
 */
export function computeBinaryEntropy(grid: Uint8Array): number {
  let ones = 0;
  for (let i = 0; i < grid.length; i++) {
    ones += grid[i] ? 1 : 0;
  }
  const p = ones / Math.max(1, grid.length);
  if (p <= 0 || p >= 1) return 0;
  return -(p * Math.log2(p) + (1 - p) * Math.log2(1 - p));
}

function buildPrefixSum(grid: Uint8Array): Int32Array {
  const stride = GRID_SIZE + 1;
  const sum = new Int32Array(stride * stride);
  for (let y = 0; y < GRID_SIZE; y++) {
    let rowSum = 0;
    const gRow = y * GRID_SIZE;
    const prevRow = y * stride;
    const curRow = (y + 1) * stride;
    for (let x = 0; x < GRID_SIZE; x++) {
      rowSum += grid[gRow + x] ? 1 : 0;
      sum[curRow + x + 1] = sum[prevRow + x + 1] + rowSum;
    }
  }
  return sum;
}

function rectSum(prefix: Int32Array, x: number, y: number, size: number): number {
  const stride = GRID_SIZE + 1;
  const x2 = x + size;
  const y2 = y + size;
  return (
    prefix[y2 * stride + x2] -
    prefix[y * stride + x2] -
    prefix[y2 * stride + x] +
    prefix[y * stride + x]
  );
}

/**
 * Greedy static geometric primitive set-cover.
 */
function extractGeometricPrimitives(
  grid: Uint8Array,
  dictionary: readonly GeometricFormDef[]
): {
  primitives: EncodedPrimitive[];
  geometryLayer: Uint8Array;
  bitsCovered: number;
} {
  const geometryLayer: Uint8Array = new Uint8Array(TOTAL_BITS);
  const primitives: EncodedPrimitive[] = [];
  if (dictionary.length === 0) {
    return { primitives, geometryLayer, bitsCovered: 0 };
  }

  const order = dictionary
    .map((form, dictIndex) => ({ form, dictIndex }))
    .sort((a, b) => b.form.offsets.length - a.form.offsets.length);

  let bitsCovered = 0;

  for (const { form, dictIndex } of order) {
    const { width, height, offsets } = form;
    const total = offsets.length;
    if (total === 0) continue;

    const flatOffsets = new Int32Array(total);
    for (let i = 0; i < total; i++) {
      flatOffsets[i] = offsets[i].dy * GRID_SIZE + offsets[i].dx;
    }

    const maxX = GRID_SIZE - width;
    const maxY = GRID_SIZE - height;

    for (let y = 0; y <= maxY; y++) {
      const rowBase = y * GRID_SIZE;
      for (let x = 0; x <= maxX; x++) {
        const base = rowBase + x;
        let allMatch = true;
        let allUncovered = true;

        for (let i = 0; i < total; i++) {
          const idx = base + flatOffsets[i];
          if (grid[idx] !== 1) {
            allMatch = false;
            break;
          }
          if (geometryLayer[idx] !== 0) {
            allUncovered = false;
            break;
          }
        }

        if (allMatch && allUncovered) {
          for (let i = 0; i < total; i++) {
            geometryLayer[base + flatOffsets[i]] = 1;
          }
          bitsCovered += total;
          primitives.push({
            dictIndex,
            shapeId: form.id,
            x,
            y,
            width,
            height,
            color: form.color,
          });
          if (primitives.length >= 65535) {
            return { primitives, geometryLayer, bitsCovered };
          }
        }
      }
    }
  }

  return { primitives, geometryLayer, bitsCovered };
}

// ============================================================================
// DYNAMIC & PROCEDURAL GEOMETRIC FORMS EXTRACTORS
// (Space-Jump Lattices, Incremental Accelerating Curves, Movement Chain Paths,
//  and Non-Local Rotated 8x8 Self-Similarity Jumps)
// ============================================================================

const SPACE_JUMP_VECTORS: ReadonlyArray<readonly [number, number]> = [
  // Fibonacci & golden jumps
  [5, 3],
  [3, 5],
  [8, 5],
  [5, 8],
  [-5, 3],
  [-3, 5],
  // Knight & diagonal leaps
  [2, 1],
  [1, 2],
  [-2, 1],
  [-1, 2],
  [3, 1],
  [1, 3],
  [-3, 1],
  [-1, 3],
  [3, 2],
  [2, 3],
  [-3, 2],
  [-2, 3],
  // Strided orthogonal & diagonal lattices
  [2, 0],
  [0, 2],
  [2, 2],
  [-2, 2],
  [3, 0],
  [0, 3],
  [3, 3],
  [-3, 3],
  [4, 0],
  [0, 4],
  [4, 2],
  [-4, 2],
  [4, 4],
  [-4, 4],
  [5, 0],
  [0, 5],
  [6, 0],
  [0, 6],
  [6, 3],
  [-6, 3],
  [7, 4],
  [-7, 4],
  [8, 0],
  [0, 8],
];

// Curated incremental growth rules (vx, vy, ax, ay) with non-zero acceleration
const INCREMENTAL_RULES: ReadonlyArray<readonly [number, number, number, number]> = [
  [1, 0, 1, 1], // expanding southeast arc
  [0, 1, 1, 1],
  [-1, 0, -1, 1], // expanding southwest arc
  [0, 1, -1, 1],
  [1, 0, 1, -1], // expanding northeast arc
  [1, 1, 1, 0], // accelerating eastward curve
  [1, 1, 0, 1], // accelerating southward curve
  [-1, 1, -1, 0],
  [-1, 1, 0, 1],
  [2, 0, 1, 1], // wide accelerating spiral wing
  [0, 2, -1, 1],
  [-2, 0, -1, -1],
  [1, 0, 2, 1], // steep parabolic jump growth
  [0, 1, 1, 2],
  [1, -2, 1, 1], // ballistic parabola
  [2, -3, 0, 1], // symmetric arc
  [-2, -3, 0, 1],
  [3, -2, -1, 1], // curling inward-outward curve
  [1, 0, 1, 0], // 1D triangular-number horizontal progression (0, 1, 3, 6, 10, 15...)
  [0, 1, 0, 1], // 1D triangular-number vertical progression
  [1, 1, 1, 1], // diagonal triangular-number growth
  [-1, 1, -1, 1],
];

/**
 * Generates the exact deterministic cell coordinates of a spaced Archimedean Vortex Spiral
 * with leg lengths 2, 2, 4, 4, 6, 6, 8, 8... (strictly non-self-intersecting with a 1-cell channel).
 */
function traceVortexCoordinates(
  cx: number,
  cy: number,
  initDir: number,
  chirality: 0 | 1,
  maxSteps: number
): Array<{ x: number; y: number }> {
  const pts: Array<{ x: number; y: number }> = [];
  if (maxSteps <= 0) return pts;
  let x = cx;
  let y = cy;
  let dir = initDir & 3;
  const turn = chirality === 0 ? 1 : 3;
  let legLen = 2;
  let legProgress = 0;
  let legsAtLen = 0;

  pts.push({ x, y });
  for (let s = 1; s < maxSteps; s++) {
    x += ORTHO_DX[dir];
    y += ORTHO_DY[dir];
    if (x < 0 || x >= GRID_SIZE || y < 0 || y >= GRID_SIZE) break;
    pts.push({ x, y });
    legProgress++;
    if (legProgress === legLen) {
      legProgress = 0;
      dir = (dir + turn) & 3;
      legsAtLen++;
      if (legsAtLen === 2) {
        legsAtLen = 0;
        legLen += 2;
      }
    }
  }
  return pts;
}

function extractVortexForms(
  grid: Uint8Array,
  covered: Uint8Array,
  minSteps: number,
  maxForms = 40
): { forms: VortexForm[]; bitsCovered: number } {
  const forms: VortexForm[] = [];
  let bitsCovered = 0;

  for (let y = 0; y < GRID_SIZE; y++) {
    const rowBase = y * GRID_SIZE;
    for (let x = 0; x < GRID_SIZE; x++) {
      if (forms.length >= maxForms) return { forms, bitsCovered };
      const idx = rowBase + x;
      if (grid[idx] !== 1 || covered[idx] !== 0) continue;

      let bestDir = -1;
      let bestChirality: 0 | 1 = 0;
      let bestLen = 0;

      for (let initDir = 0; initDir < 4; initDir++) {
        // Quick prune: first 2 steps along initDir must be uncovered 1s
        const n1x = x + ORTHO_DX[initDir];
        const n1y = y + ORTHO_DY[initDir];
        if (n1x < 0 || n1x >= GRID_SIZE || n1y < 0 || n1y >= GRID_SIZE) continue;
        const n1Idx = n1y * GRID_SIZE + n1x;
        if (grid[n1Idx] !== 1 || covered[n1Idx] !== 0) continue;

        const n2x = n1x + ORTHO_DX[initDir];
        const n2y = n1y + ORTHO_DY[initDir];
        if (n2x < 0 || n2x >= GRID_SIZE || n2y < 0 || n2y >= GRID_SIZE) continue;
        const n2Idx = n2y * GRID_SIZE + n2x;
        if (grid[n2Idx] !== 1 || covered[n2Idx] !== 0) continue;

        for (let ch = 0; ch < 2; ch++) {
          const chirality = ch as 0 | 1;
          const turn = chirality === 0 ? 1 : 3;
          let gx = n2x;
          let gy = n2y;
          let dir = (initDir + turn) & 3;
          let legLen = 2;
          let legProgress = 0;
          let legsAtLen = 1; // already finished first leg of length 2
          let len = 3;

          while (len < 63) {
            gx += ORTHO_DX[dir];
            gy += ORTHO_DY[dir];
            if (gx < 0 || gx >= GRID_SIZE || gy < 0 || gy >= GRID_SIZE) break;
            const gIdx = gy * GRID_SIZE + gx;
            if (grid[gIdx] !== 1 || covered[gIdx] !== 0) break;
            len++;
            legProgress++;
            if (legProgress === legLen) {
              legProgress = 0;
              dir = (dir + turn) & 3;
              legsAtLen++;
              if (legsAtLen === 2) {
                legsAtLen = 0;
                legLen += 2;
              }
            }
          }

          if (len > bestLen) {
            bestLen = len;
            bestDir = initDir;
            bestChirality = chirality;
          }
        }
      }

      if (bestLen >= minSteps && bestDir >= 0) {
        const points = traceVortexCoordinates(x, y, bestDir, bestChirality, bestLen);
        for (const p of points) {
          covered[p.y * GRID_SIZE + p.x] = 1;
        }
        bitsCovered += points.length;
        forms.push({
          cx: x,
          cy: y,
          initDir: bestDir,
          chirality: bestChirality,
          steps: points.length,
          points,
        });
      }
    }
  }

  return { forms, bitsCovered };
}

function extractSpaceJumpForms(
  grid: Uint8Array,
  covered: Uint8Array,
  minSteps: number,
  maxForms = 120
): { forms: SpaceJumpForm[]; bitsCovered: number } {
  const forms: SpaceJumpForm[] = [];
  let bitsCovered = 0;

  for (const [dx, dy] of SPACE_JUMP_VECTORS) {
    if (forms.length >= maxForms) break;
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        const idx = y * GRID_SIZE + x;
        if (grid[idx] !== 1 || covered[idx] !== 0) continue;

        // Only start at the head of a stride chain (predecessor is not an uncovered 1)
        const px = x - dx;
        const py = y - dy;
        if (px >= 0 && px < GRID_SIZE && py >= 0 && py < GRID_SIZE) {
          const pIdx = py * GRID_SIZE + px;
          if (grid[pIdx] === 1 && covered[pIdx] === 0) continue;
        }

        // Walk forward along constant jump vector (dx, dy)
        let steps = 1;
        let cx = x + dx;
        let cy = y + dy;
        while (
          steps < 63 &&
          cx >= 0 &&
          cx < GRID_SIZE &&
          cy >= 0 &&
          cy < GRID_SIZE
        ) {
          const cIdx = cy * GRID_SIZE + cx;
          if (grid[cIdx] !== 1 || covered[cIdx] !== 0) break;
          steps++;
          cx += dx;
          cy += dy;
        }

        if (steps >= minSteps) {
          const points: Array<{ x: number; y: number }> = [];
          for (let k = 0; k < steps; k++) {
            const gx = x + k * dx;
            const gy = y + k * dy;
            covered[gy * GRID_SIZE + gx] = 1;
            points.push({ x: gx, y: gy });
          }
          bitsCovered += steps;
          forms.push({ x0: x, y0: y, dx, dy, steps, points });
          if (forms.length >= maxForms) break;
        }
      }
      if (forms.length >= maxForms) break;
    }
  }

  return { forms, bitsCovered };
}

function extractIncrementalForms(
  grid: Uint8Array,
  covered: Uint8Array,
  minSteps: number,
  maxForms = 90
): { forms: IncrementalForm[]; bitsCovered: number } {
  const forms: IncrementalForm[] = [];
  let bitsCovered = 0;

  for (const [vx0, vy0, ax, ay] of INCREMENTAL_RULES) {
    if (forms.length >= maxForms) break;
    for (let y = 0; y < GRID_SIZE; y++) {
      const rowBase = y * GRID_SIZE;
      for (let x = 0; x < GRID_SIZE; x++) {
        const idx = rowBase + x;
        if (grid[idx] !== 1 || covered[idx] !== 0) continue;

        let cx = x;
        let cy = y;
        let vx = vx0;
        let vy = vy0;
        let steps = 1;
        const seen = new Set<number>([idx]);

        while (steps < 63) {
          cx += vx;
          cy += vy;
          vx += ax;
          vy += ay;
          if (cx < 0 || cx >= GRID_SIZE || cy < 0 || cy >= GRID_SIZE) break;
          const nIdx = cy * GRID_SIZE + cx;
          if (grid[nIdx] !== 1 || covered[nIdx] !== 0 || seen.has(nIdx)) break;
          seen.add(nIdx);
          steps++;
        }

        if (steps >= minSteps) {
          const points: Array<{ x: number; y: number }> = [];
          let px = x;
          let py = y;
          let pvx = vx0;
          let pvy = vy0;
          for (let k = 0; k < steps; k++) {
            covered[py * GRID_SIZE + px] = 1;
            points.push({ x: px, y: py });
            px += pvx;
            py += pvy;
            pvx += ax;
            pvy += ay;
          }
          bitsCovered += steps;
          forms.push({ x0: x, y0: y, vx: vx0, vy: vy0, ax, ay, steps, points });
          if (forms.length >= maxForms) break;
        }
      }
      if (forms.length >= maxForms) break;
    }
  }

  return { forms, bitsCovered };
}

function extractMovementForms(
  grid: Uint8Array,
  covered: Uint8Array,
  minLength: number,
  maxForms = 140
): { forms: MovementForm[]; bitsCovered: number } {
  const forms: MovementForm[] = [];
  let bitsCovered = 0;
  const maxSteps = 60;

  // Prefer tracing from curve endpoints (degree 1-2) before denser hubs
  for (let pass = 0; pass < 2; pass++) {
    const maxStartDeg = pass === 0 ? 2 : 8;
    for (let y = 0; y < GRID_SIZE; y++) {
      for (let x = 0; x < GRID_SIZE; x++) {
        if (forms.length >= maxForms) return { forms, bitsCovered };
        const startIdx = y * GRID_SIZE + x;
        if (grid[startIdx] !== 1 || covered[startIdx] !== 0) continue;

        let deg = 0;
        for (let d = 0; d < 8; d++) {
          const nx = x + FREEMAN_DX[d];
          const ny = y + FREEMAN_DY[d];
          if (nx >= 0 && nx < GRID_SIZE && ny >= 0 && ny < GRID_SIZE) {
            const nIdx = ny * GRID_SIZE + nx;
            if (grid[nIdx] === 1 && covered[nIdx] === 0) deg++;
          }
        }
        if (deg === 0 || deg > maxStartDeg) continue;

        // Trace kinetic path smoothly (prefer straight / minimal-turn continuation)
        const points: Array<{ x: number; y: number }> = [{ x, y }];
        const dirs: number[] = [];
        const visited = new Set<number>([startIdx]);
        let cx = x;
        let cy = y;
        let prevDir = -1;

        while (dirs.length < maxSteps) {
          let bestDir = -1;
          let bestScore = 999;
          for (let d = 0; d < 8; d++) {
            const nx = cx + FREEMAN_DX[d];
            const ny = cy + FREEMAN_DY[d];
            if (nx < 0 || nx >= GRID_SIZE || ny < 0 || ny >= GRID_SIZE) continue;
            const nIdx = ny * GRID_SIZE + nx;
            if (grid[nIdx] !== 1 || covered[nIdx] !== 0 || visited.has(nIdx)) continue;
            const turnCost =
              prevDir === -1 ? 0 : Math.min((d - prevDir + 8) % 8, (prevDir - d + 8) % 8);
            if (turnCost < bestScore) {
              bestScore = turnCost;
              bestDir = d;
            }
          }
          if (bestDir === -1) break;
          cx += FREEMAN_DX[bestDir];
          cy += FREEMAN_DY[bestDir];
          visited.add(cy * GRID_SIZE + cx);
          dirs.push(bestDir);
          points.push({ x: cx, y: cy });
          prevDir = bestDir;
        }

        if (points.length >= minLength) {
          for (const pt of points) {
            covered[pt.y * GRID_SIZE + pt.x] = 1;
          }
          bitsCovered += points.length;
          forms.push({ startX: x, startY: y, dirs, points });
        }
      }
    }
  }

  return { forms, bitsCovered };
}

function readBlock8x8Key(grid: Uint8Array, bx: number, by: number, rot: number): {
  key: string;
  ones: number;
} {
  let lo = 0;
  let hi = 0;
  let ones = 0;
  const x0 = bx * 8;
  const y0 = by * 8;
  for (let dy = 0; dy < 8; dy++) {
    for (let dx = 0; dx < 8; dx++) {
      let sx = dx;
      let sy = dy;
      if (rot === 1) {
        sx = 7 - dy;
        sy = dx;
      } else if (rot === 2) {
        sx = 7 - dx;
        sy = 7 - dy;
      } else if (rot === 3) {
        sx = dy;
        sy = 7 - dx;
      }
      const bit = grid[(y0 + sy) * GRID_SIZE + (x0 + sx)] ? 1 : 0;
      ones += bit;
      const pos = dy * 8 + dx;
      if (pos < 32) {
        if (bit) lo |= 1 << pos;
      } else {
        if (bit) hi |= 1 << (pos - 32);
      }
    }
  }
  return { key: `${lo >>> 0}:${hi >>> 0}`, ones };
}

function applySelfSimBlockXor(
  grid: Uint8Array,
  srcBx: number,
  srcBy: number,
  dstBx: number,
  dstBy: number,
  rot: number
): void {
  const sx0 = srcBx * 8;
  const sy0 = srcBy * 8;
  const dx0 = dstBx * 8;
  const dy0 = dstBy * 8;
  // Snapshot source block first to stay pure
  const tmp = new Uint8Array(64);
  for (let dy = 0; dy < 8; dy++) {
    for (let dx = 0; dx < 8; dx++) {
      let rx = dx;
      let ry = dy;
      if (rot === 1) {
        rx = 7 - dy;
        ry = dx;
      } else if (rot === 2) {
        rx = 7 - dx;
        ry = 7 - dy;
      } else if (rot === 3) {
        rx = dy;
        ry = 7 - dx;
      }
      tmp[dy * 8 + dx] = grid[(sy0 + ry) * GRID_SIZE + (sx0 + rx)];
    }
  }
  for (let dy = 0; dy < 8; dy++) {
    for (let dx = 0; dx < 8; dx++) {
      grid[(dy0 + dy) * GRID_SIZE + (dx0 + dx)] ^= tmp[dy * 8 + dx];
    }
  }
}

/**
 * Finds exact non-local 8x8 block self-similarities (direct or rotated 90/180/270 deg)
 * across the residual bitfield. Zeroes out destination blocks while keeping source blocks intact
 * so decoding is strictly acyclic and 100% lossless!
 */
function extractSelfSimilarityJumps(
  residual: Uint8Array,
  minOnesInBlock = 5
): { jumps: SelfSimilarityJump[]; bitsCopied: number } {
  const blocksPerAxis = GRID_SIZE / 8; // 32
  const seenBlocks = new Map<string, { bx: number; by: number }>();
  const usedAsSource = new Set<string>();
  const jumps: SelfSimilarityJump[] = [];
  let bitsCopied = 0;

  for (let by = 0; by < blocksPerAxis; by++) {
    for (let bx = 0; bx < blocksPerAxis; bx++) {
      const base = readBlock8x8Key(residual, bx, by, 0);
      if (base.ones < minOnesInBlock) continue;

      let matched: { srcBx: number; srcBy: number; rot: number } | null = null;
      for (let rot = 0; rot < 4; rot++) {
        // Check if rotating some earlier source block by `rot` yields current block `base.key`
        // Equivalently, rotating current block by `(4 - rot) % 4` matches the source block's `rot=0` key!
        const invRot = (4 - rot) % 4;
        const probe = invRot === 0 ? base : readBlock8x8Key(residual, bx, by, invRot);
        const found = seenBlocks.get(probe.key);
        if (found) {
          matched = { srcBx: found.bx, srcBy: found.by, rot };
          break;
        }
      }

      if (matched) {
        usedAsSource.add(`${matched.srcBx},${matched.srcBy}`);
        // XOR destination block with rotated source block -> cleanly zeroes destination block!
        applySelfSimBlockXor(residual, matched.srcBx, matched.srcBy, bx, by, matched.rot);
        jumps.push({
          srcBx: matched.srcBx,
          srcBy: matched.srcBy,
          dstBx: bx,
          dstBy: by,
          rot: matched.rot,
          bitsCopied: base.ones,
        });
        bitsCopied += base.ones;
      } else if (!usedAsSource.has(`${bx},${by}`)) {
        seenBlocks.set(base.key, { bx, by });
      }
    }
  }

  return { jumps, bitsCopied };
}

function encodeQuadtreeToWriter(
  writer: BitWriter,
  grid: Uint8Array,
  prefix: Int32Array
): { leaves: QuadtreeLeaf[]; splitCount: number } {
  const leaves: QuadtreeLeaf[] = [];
  let splitCount = 0;

  const visit = (x: number, y: number, size: number) => {
    const ones = rectSum(prefix, x, y, size);
    const area = size * size;
    if (size === 1) {
      const val: 0 | 1 = ones === 1 ? 1 : 0;
      writer.writeBit(val);
      leaves.push({ x, y, size: 1, value: val });
      return;
    }

    if (ones === 0 || ones === area) {
      const val: 0 | 1 = ones === area ? 1 : 0;
      writer.writeBit(0); // homogeneous leaf
      writer.writeBit(val);
      leaves.push({ x, y, size, value: val });
      return;
    }

    writer.writeBit(1); // internal split
    splitCount++;
    const half = size >> 1;
    visit(x, y, half);
    visit(x + half, y, half);
    visit(x, y + half, half);
    visit(x + half, y + half, half);
  };

  visit(0, 0, GRID_SIZE);
  return { leaves, splitCount };
}

function decodeQuadtreeFromReader(reader: BitReader, outGrid: Uint8Array): void {
  const visit = (x: number, y: number, size: number) => {
    if (size === 1) {
      outGrid[y * GRID_SIZE + x] = reader.readBit();
      return;
    }
    const isSplit = reader.readBit();
    if (isSplit === 0) {
      const val = reader.readBit();
      if (val === 1) {
        for (let dy = 0; dy < size; dy++) {
          const rowBase = (y + dy) * GRID_SIZE + x;
          outGrid.fill(1, rowBase, rowBase + size);
        }
      }
      return;
    }
    const half = size >> 1;
    visit(x, y, half);
    visit(x + half, y, half);
    visit(x, y + half, half);
    visit(x + half, y + half, half);
  };

  visit(0, 0, GRID_SIZE);
}

function measureEliasRleBits(bits: Uint8Array): number {
  let total = 1;
  let cur = bits[0] ? 1 : 0;
  let run = 1;
  for (let i = 1; i < bits.length; i++) {
    const b = bits[i] ? 1 : 0;
    if (b === cur) {
      run++;
    } else {
      const bitLen = 32 - Math.clz32(run);
      total += 2 * bitLen - 1;
      cur = b;
      run = 1;
    }
  }
  const lastBitLen = 32 - Math.clz32(run);
  total += 2 * lastBitLen - 1;
  return total;
}

function encodeResidualAdaptive(
  writer: BitWriter,
  residual: Uint8Array
): 'elias-rle' | 'raw' {
  const rleBits = measureEliasRleBits(residual);
  if (rleBits < TOTAL_BITS) {
    writer.writeBit(1); // mode 1: Elias-Gamma RLE
    let cur: 0 | 1 = residual[0] ? 1 : 0;
    writer.writeBit(cur);
    let run = 1;
    for (let i = 1; i < residual.length; i++) {
      const b: 0 | 1 = residual[i] ? 1 : 0;
      if (b === cur) {
        run++;
      } else {
        writer.writeEliasGamma(run);
        cur = b;
        run = 1;
      }
    }
    writer.writeEliasGamma(run);
    return 'elias-rle';
  }

  writer.writeBit(0); // mode 0: raw residual bits
  for (let i = 0; i < residual.length; i++) {
    writer.writeBit(residual[i] ? 1 : 0);
  }
  return 'raw';
}

function decodeResidualAdaptive(reader: BitReader): Uint8Array {
  const out = new Uint8Array(TOTAL_BITS);
  const mode = reader.readBit();
  if (mode === 0) {
    for (let i = 0; i < TOTAL_BITS; i++) {
      out[i] = reader.readBit();
    }
    return out;
  }

  let cur: 0 | 1 = reader.readBit();
  let pos = 0;
  while (pos < TOTAL_BITS) {
    const run = reader.readEliasGamma();
    const end = Math.min(TOTAL_BITS, pos + run);
    if (cur === 1) {
      out.fill(1, pos, end);
    }
    pos = end;
    cur = cur === 1 ? 0 : 1;
  }
  return out;
}

function methodToCode(method: CompressionMethod): number {
  if (method === 'dictionary') return 0;
  if (method === 'quadtree') return 1;
  if (method === 'hybrid') return 2;
  return 3; // dynamic
}

function codeToMethod(code: number): CompressionMethod {
  if (code === 0) return 'dictionary';
  if (code === 1) return 'quadtree';
  if (code === 2) return 'hybrid';
  return 'dynamic';
}

function indexBitWidth(dictLen: number): number {
  if (dictLen <= 1) return 1;
  return Math.ceil(Math.log2(dictLen));
}

function emptyDynamicBreakdown(): DynamicFormsBreakdown {
  return {
    vortexForms: [],
    movementForms: [],
    incrementalForms: [],
    spaceJumpForms: [],
    selfSimJumps: [],
    vortexBits: 0,
    movementBits: 0,
    incrementalBits: 0,
    spaceJumpBits: 0,
    selfSimBits: 0,
  };
}

/**
 * Decodes a BFGC compressed bitstream back into the exact 256x256 binary bitfield.
 */
export function decodeGeometricBitstream(
  bytes: Uint8Array,
  dictionary: readonly GeometricFormDef[]
): Uint8Array {
  const reader = new BitReader(bytes);
  for (let i = 0; i < MAGIC.length; i++) {
    if (reader.readBits(8) !== MAGIC[i]) {
      throw new Error('Invalid BFGC geometric compression header');
    }
  }
  const version = reader.readBits(8);
  if (version !== 1 && version !== FORMAT_VERSION) {
    throw new Error(`Unsupported BFGC version: ${version}`);
  }
  const method = codeToMethod(reader.readBits(8));

  if (method === 'quadtree') {
    const grid = new Uint8Array(TOTAL_BITS);
    decodeQuadtreeFromReader(reader, grid);
    return grid;
  }

  if (method === 'dynamic') {
    const geomLayer = new Uint8Array(TOTAL_BITS);

    // 0. Vortex Spiral Forms (25b per spiral: cx 8b, cy 8b, initDir 2b, chirality 1b, steps 6b)
    const vortexCount = reader.readBits(12);
    for (let i = 0; i < vortexCount; i++) {
      const cx = reader.readBits(8);
      const cy = reader.readBits(8);
      const initDir = reader.readBits(2);
      const chirality = reader.readBit();
      const steps = reader.readBits(6);
      const pts = traceVortexCoordinates(cx, cy, initDir, chirality, steps);
      for (const p of pts) {
        geomLayer[p.y * GRID_SIZE + p.x] ^= 1;
      }
    }

    // 1. Space-Jump Forms
    const jumpCount = reader.readBits(12);
    for (let i = 0; i < jumpCount; i++) {
      const x0 = reader.readBits(8);
      const y0 = reader.readBits(8);
      const dx = reader.readSigned(6);
      const dy = reader.readSigned(6);
      const steps = reader.readBits(6);
      for (let k = 0; k < steps; k++) {
        const gx = x0 + k * dx;
        const gy = y0 + k * dy;
        if (gx >= 0 && gx < GRID_SIZE && gy >= 0 && gy < GRID_SIZE) {
          geomLayer[gy * GRID_SIZE + gx] ^= 1;
        }
      }
    }

    // 2. Incremental Accelerating Forms
    const incCount = reader.readBits(12);
    for (let i = 0; i < incCount; i++) {
      let x = reader.readBits(8);
      let y = reader.readBits(8);
      let vx = reader.readSigned(5);
      let vy = reader.readSigned(5);
      const ax = reader.readSigned(4);
      const ay = reader.readSigned(4);
      const steps = reader.readBits(6);
      for (let k = 0; k < steps; k++) {
        if (x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE) {
          geomLayer[y * GRID_SIZE + x] ^= 1;
        }
        x += vx;
        y += vy;
        vx += ax;
        vy += ay;
      }
    }

    // 3. Movement Chain-Code Forms
    const moveCount = reader.readBits(12);
    for (let i = 0; i < moveCount; i++) {
      let x = reader.readBits(8);
      let y = reader.readBits(8);
      const numDirs = reader.readBits(6);
      geomLayer[y * GRID_SIZE + x] ^= 1;
      for (let k = 0; k < numDirs; k++) {
        const d = reader.readBits(3);
        x += FREEMAN_DX[d];
        y += FREEMAN_DY[d];
        if (x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE) {
          geomLayer[y * GRID_SIZE + x] ^= 1;
        }
      }
    }

    // 4. Non-Local Self-Similarity 8x8 Block Jumps (read descriptors now, apply after residual decode)
    const simCount = reader.readBits(12);
    const simJumps: Array<{ srcBx: number; srcBy: number; dstBx: number; dstBy: number; rot: number }> = [];
    for (let i = 0; i < simCount; i++) {
      simJumps.push({
        srcBx: reader.readBits(5),
        srcBy: reader.readBits(5),
        dstBx: reader.readBits(5),
        dstBy: reader.readBits(5),
        rot: reader.readBits(2),
      });
    }

    // 5. Hilbert-Ordered Residual Stream -> 2D residual
    const hilbertStream = decodeResidualAdaptive(reader);
    const residual = hilbert1DToGrid(hilbertStream);

    // Restore non-local self-similarity blocks onto residual
    for (const j of simJumps) {
      applySelfSimBlockXor(residual, j.srcBx, j.srcBy, j.dstBx, j.dstBy, j.rot);
    }

    // Combine dynamic geometry layer XOR restored residual
    const reconstructed = new Uint8Array(TOTAL_BITS);
    for (let i = 0; i < TOTAL_BITS; i++) {
      reconstructed[i] = (geomLayer[i] ^ residual[i]) as 0 | 1;
    }
    return reconstructed;
  }

  // Static dictionary or hybrid
  const dictSize = reader.readBits(8);
  const idxBits = indexBitWidth(dictSize);
  const primCount = reader.readBits(16);

  const geomLayer = new Uint8Array(TOTAL_BITS);
  for (let p = 0; p < primCount; p++) {
    const dictIdx = reader.readBits(idxBits);
    const x = reader.readBits(8);
    const y = reader.readBits(8);
    const form = dictionary[dictIdx];
    if (!form) continue;
    for (let i = 0; i < form.offsets.length; i++) {
      const off = form.offsets[i];
      const gx = x + off.dx;
      const gy = y + off.dy;
      if (gx < GRID_SIZE && gy < GRID_SIZE) {
        geomLayer[gy * GRID_SIZE + gx] ^= 1;
      }
    }
  }

  let residual: Uint8Array;
  if (method === 'dictionary') {
    residual = decodeResidualAdaptive(reader);
  } else {
    residual = new Uint8Array(TOTAL_BITS);
    decodeQuadtreeFromReader(reader, residual);
  }

  const reconstructed = new Uint8Array(TOTAL_BITS);
  for (let i = 0; i < TOTAL_BITS; i++) {
    reconstructed[i] = (geomLayer[i] ^ residual[i]) as 0 | 1;
  }
  return reconstructed;
}

/**
 * Compresses the 256x256 binary bitfield using real geometric compression
 * (Static, Quadtree, Hybrid, or Dynamic Procedural Movement/Incremental/Space-Jump Forms),
 * immediately decodes it back from the packed bitstream, and verifies 100% lossless bit fidelity.
 */
export function compressBitfieldGeometric(
  grid: Uint8Array,
  method: CompressionMethod,
  dictionary: readonly GeometricFormDef[]
): CompressionResult {
  const t0 = performance.now();
  const writer = new BitWriter();

  // Header: 48 bits ("BFGC" + version + method)
  for (const b of MAGIC) writer.writeBits(b, 8);
  writer.writeBits(FORMAT_VERSION, 8);
  writer.writeBits(methodToCode(method), 8);
  const headerBits = writer.totalBits;

  let primitives: EncodedPrimitive[] = [];
  let quadtreeLeaves: QuadtreeLeaf[] = [];
  let quadtreeSplits = 0;
  let dynamicForms = emptyDynamicBreakdown();
  let geometryLayer: Uint8Array = new Uint8Array(TOTAL_BITS);
  const residualLayer: Uint8Array = new Uint8Array(TOTAL_BITS);
  let bitsCoveredByGeometry = 0;
  let geometryBits = 0;
  let residualBits = 0;
  let residualEncoding: 'elias-rle' | 'hilbert-rle' | 'raw' | 'quadtree' = 'quadtree';

  if (method === 'quadtree') {
    const prefix = buildPrefixSum(grid);
    const before = writer.totalBits;
    const qt = encodeQuadtreeToWriter(writer, grid, prefix);
    quadtreeLeaves = qt.leaves;
    quadtreeSplits = qt.splitCount;
    geometryBits = writer.totalBits - before;
    residualBits = 0;
    residualEncoding = 'quadtree';
    geometryLayer = new Uint8Array(TOTAL_BITS);
    geometryLayer.set(grid);
    for (const leaf of quadtreeLeaves) {
      if (leaf.size > 1) {
        bitsCoveredByGeometry += leaf.size * leaf.size;
      }
    }
  } else if (method === 'dynamic') {
    let onesTotal = 0;
    for (let i = 0; i < TOTAL_BITS; i++) onesTotal += grid[i] ? 1 : 0;
    const density = onesTotal / TOTAL_BITS;
    const isDenseNoise = density > 0.3;

    // 0. Vortex Spiral Forms (spaced Archimedean outward vortices, extracted before Movement chains)
    const vortexRes = extractVortexForms(grid, geometryLayer, isDenseNoise ? 12 : 9, 40);
    // 1. Space-Jump Strided Lattices
    const jumpRes = extractSpaceJumpForms(grid, geometryLayer, isDenseNoise ? 8 : 5, 110);
    // 2. Incremental Accelerating Growth Progressions
    const incRes = extractIncrementalForms(grid, geometryLayer, isDenseNoise ? 8 : 5, 80);
    // 3. Movement Freeman 8-Direction Kinetic Trajectories
    const moveRes = extractMovementForms(grid, geometryLayer, isDenseNoise ? 10 : 6, 130);

    for (let i = 0; i < TOTAL_BITS; i++) {
      residualLayer[i] = (grid[i] ^ geometryLayer[i]) as 0 | 1;
    }

    // 4. Non-Local 8x8 Rotated Self-Similarity Jumps on remaining residual
    const simRes = extractSelfSimilarityJumps(residualLayer, 5);

    const beforeGeom = writer.totalBits;

    // Pack Vortex Spiral Forms (12b count + 25b each)
    const bVortex = writer.totalBits;
    writer.writeBits(vortexRes.forms.length, 12);
    for (const f of vortexRes.forms) {
      writer.writeBits(f.cx, 8);
      writer.writeBits(f.cy, 8);
      writer.writeBits(f.initDir, 2);
      writer.writeBit(f.chirality);
      writer.writeBits(f.steps, 6);
    }
    const vortexBits = writer.totalBits - bVortex;

    // Pack Space-Jump Forms (12b count + 34b each)
    const bJump = writer.totalBits;
    writer.writeBits(jumpRes.forms.length, 12);
    for (const f of jumpRes.forms) {
      writer.writeBits(f.x0, 8);
      writer.writeBits(f.y0, 8);
      writer.writeSigned(f.dx, 6);
      writer.writeSigned(f.dy, 6);
      writer.writeBits(f.steps, 6);
    }
    const spaceJumpBits = writer.totalBits - bJump;

    // Pack Incremental Forms (12b count + 40b each)
    const bInc = writer.totalBits;
    writer.writeBits(incRes.forms.length, 12);
    for (const f of incRes.forms) {
      writer.writeBits(f.x0, 8);
      writer.writeBits(f.y0, 8);
      writer.writeSigned(f.vx, 5);
      writer.writeSigned(f.vy, 5);
      writer.writeSigned(f.ax, 4);
      writer.writeSigned(f.ay, 4);
      writer.writeBits(f.steps, 6);
    }
    const incrementalBits = writer.totalBits - bInc;

    // Pack Movement Forms (12b count + 22b header + 3b per step)
    const bMove = writer.totalBits;
    writer.writeBits(moveRes.forms.length, 12);
    for (const f of moveRes.forms) {
      writer.writeBits(f.startX, 8);
      writer.writeBits(f.startY, 8);
      writer.writeBits(f.dirs.length, 6);
      for (const d of f.dirs) {
        writer.writeBits(d, 3);
      }
    }
    const movementBits = writer.totalBits - bMove;

    // Pack Non-Local Self-Similarity Jumps (12b count + 22b each)
    const bSim = writer.totalBits;
    writer.writeBits(simRes.jumps.length, 12);
    for (const j of simRes.jumps) {
      writer.writeBits(j.srcBx, 5);
      writer.writeBits(j.srcBy, 5);
      writer.writeBits(j.dstBx, 5);
      writer.writeBits(j.dstBy, 5);
      writer.writeBits(j.rot, 2);
    }
    const selfSimBits = writer.totalBits - bSim;

    geometryBits = writer.totalBits - beforeGeom;
    bitsCoveredByGeometry =
      vortexRes.bitsCovered +
      jumpRes.bitsCovered +
      incRes.bitsCovered +
      moveRes.bitsCovered +
      simRes.bitsCopied;

    dynamicForms = {
      vortexForms: vortexRes.forms,
      movementForms: moveRes.forms,
      incrementalForms: incRes.forms,
      spaceJumpForms: jumpRes.forms,
      selfSimJumps: simRes.jumps,
      vortexBits,
      movementBits,
      incrementalBits,
      spaceJumpBits,
      selfSimBits,
    };

    // 5. Space-Filling Hilbert Curve Residual Coding
    const beforeRes = writer.totalBits;
    const hilbert1D = gridToHilbert1D(residualLayer);
    const resMode = encodeResidualAdaptive(writer, hilbert1D);
    residualEncoding = resMode === 'elias-rle' ? 'hilbert-rle' : 'raw';
    residualBits = writer.totalBits - beforeRes;
  } else {
    const extracted = extractGeometricPrimitives(grid, dictionary);
    primitives = extracted.primitives;
    geometryLayer = extracted.geometryLayer;
    bitsCoveredByGeometry = extracted.bitsCovered;

    for (let i = 0; i < TOTAL_BITS; i++) {
      residualLayer[i] = (grid[i] ^ geometryLayer[i]) as 0 | 1;
    }

    const beforeGeom = writer.totalBits;
    const dictSize = Math.min(255, dictionary.length);
    const idxBits = indexBitWidth(dictSize);
    writer.writeBits(dictSize, 8);
    writer.writeBits(primitives.length, 16);
    for (const prim of primitives) {
      writer.writeBits(prim.dictIndex, idxBits);
      writer.writeBits(prim.x, 8);
      writer.writeBits(prim.y, 8);
    }
    geometryBits = writer.totalBits - beforeGeom;

    const beforeRes = writer.totalBits;
    if (method === 'dictionary') {
      residualEncoding = encodeResidualAdaptive(writer, residualLayer);
    } else {
      const prefix = buildPrefixSum(residualLayer);
      const qt = encodeQuadtreeToWriter(writer, residualLayer, prefix);
      quadtreeLeaves = qt.leaves;
      quadtreeSplits = qt.splitCount;
      residualEncoding = 'quadtree';
    }
    residualBits = writer.totalBits - beforeRes;
  }

  const bytes = writer.toUint8Array();
  const compressedBits = writer.totalBits;
  const t1 = performance.now();

  const d0 = performance.now();
  const reconstructed = decodeGeometricBitstream(bytes, dictionary);
  const d1 = performance.now();

  let bitErrors = 0;
  for (let i = 0; i < TOTAL_BITS; i++) {
    if (reconstructed[i] !== grid[i]) bitErrors++;
  }

  const fieldEntropy = computeBinaryEntropy(grid);
  const residualEntropy = method === 'quadtree' ? 0 : computeBinaryEntropy(residualLayer);
  const totalDynamicCount =
    dynamicForms.vortexForms.length +
    dynamicForms.movementForms.length +
    dynamicForms.incrementalForms.length +
    dynamicForms.spaceJumpForms.length +
    dynamicForms.selfSimJumps.length;

  return {
    bytes,
    primitives,
    quadtreeLeaves,
    dynamicForms,
    geometryLayer,
    residualLayer,
    reconstructed,
    dictionaryIds: dictionary.map((f) => f.id),
    stats: {
      method,
      originalBits: TOTAL_BITS,
      originalBytes: TOTAL_BITS / 8,
      compressedBits,
      compressedBytes: bytes.length,
      headerBits,
      geometryBits,
      residualBits,
      compressionRatio: TOTAL_BITS / Math.max(1, compressedBits),
      percentOfOriginal: (compressedBits / TOTAL_BITS) * 100,
      fieldEntropy,
      residualEntropy,
      primitiveCount: method === 'dynamic' ? totalDynamicCount : primitives.length,
      bitsCoveredByGeometry,
      quadtreeLeaves: quadtreeLeaves.length,
      quadtreeSplits,
      residualEncoding,
      losslessVerified: bitErrors === 0,
      bitErrors,
      encodeMs: Math.max(0.1, t1 - t0),
      decodeMs: Math.max(0.1, d1 - d0),
    },
  };
}

/**
 * Generates a structured 256x256 static geometric composition of planted 2D-7D & Fibonacci forms.
 */
export function generateStructuredGeometricField(
  seed: number,
  forms: readonly GeometricFormDef[],
  targetInstances = 95,
  noiseRate = 0
): Uint8Array {
  const rng = createSeededRng(seed);
  const grid = new Uint8Array(TOTAL_BITS);
  const occupied = new Uint8Array(TOTAL_BITS);

  if (forms.length === 0) return grid;

  let placed = 0;
  let attempts = 0;
  while (placed < targetInstances && attempts < targetInstances * 18) {
    attempts++;
    const form = forms[Math.floor(rng() * forms.length)];
    const x = Math.floor(rng() * (GRID_SIZE - form.width - 2)) + 1;
    const y = Math.floor(rng() * (GRID_SIZE - form.height - 2)) + 1;

    let collides = false;
    for (let dy = -1; dy <= form.height && !collides; dy++) {
      for (let dx = -1; dx <= form.width; dx++) {
        const gx = x + dx;
        const gy = y + dy;
        if (gx >= 0 && gx < GRID_SIZE && gy >= 0 && gy < GRID_SIZE) {
          if (occupied[gy * GRID_SIZE + gx] === 1) {
            collides = true;
            break;
          }
        }
      }
    }
    if (collides) continue;

    for (let dy = 0; dy < form.height; dy++) {
      for (let dx = 0; dx < form.width; dx++) {
        occupied[(y + dy) * GRID_SIZE + (x + dx)] = 1;
      }
    }
    for (const off of form.offsets) {
      grid[(y + off.dy) * GRID_SIZE + (x + off.dx)] = 1;
    }
    placed++;
  }

  if (noiseRate > 0) {
    for (let i = 0; i < TOTAL_BITS; i++) {
      if (rng() < noiseRate) {
        grid[i] ^= 1;
      }
    }
  }

  return grid;
}

/**
 * Generates a rich 256x256 Dynamic Forms field containing:
 * - Movement trajectories (sweeping Freeman curves & spirals)
 * - Incremental accelerating growth progressions (parabolic & triangular-number rays)
 * - Space-Jump constellations (Fibonacci & strided arithmetic progressions leaping across space)
 * - Non-local self-similar rotated 8x8 motifs teleported across distant quadrants
 */
export function generateDynamicFormsField(seed: number): Uint8Array {
  const rng = createSeededRng(seed);
  const grid = new Uint8Array(TOTAL_BITS);
  const setBit = (x: number, y: number) => {
    if (x >= 0 && x < GRID_SIZE && y >= 0 && y < GRID_SIZE) {
      grid[y * GRID_SIZE + x] = 1;
    }
  };

  // 1. Plant 10 Space-Jump Constellations (Fibonacci leaps, knight strides, harmonic lattices)
  const jumpSpecs: ReadonlyArray<readonly [number, number, number, number, number]> = [
    [16, 20, 5, 3, 14],
    [22, 170, 8, -5, 11],
    [120, 18, 3, 5, 13],
    [190, 24, -3, 5, 12],
    [18, 96, 6, 0, 16],
    [210, 40, 0, 6, 15],
    [40, 210, 5, -3, 12],
    [90, 120, 7, 4, 10],
    [140, 225, -4, -2, 11],
    [32, 42, 4, 4, 12],
  ];
  for (const [bx, by, dx, dy, steps] of jumpSpecs) {
    const ox = Math.floor((rng() - 0.5) * 14);
    const oy = Math.floor((rng() - 0.5) * 14);
    for (let k = 0; k < steps; k++) {
      setBit(bx + ox + k * dx, by + oy + k * dy);
    }
  }

  // 2. Plant 8 Incremental Accelerating Growth Curves (parabolic & expanding arcs)
  const incSpecs: ReadonlyArray<readonly [number, number, number, number, number, number, number]> = [
    [24, 30, 1, 0, 1, 1, 9],
    [230, 34, -1, 0, -1, 1, 9],
    [48, 150, 2, -3, 0, 1, 10],
    [150, 160, -2, -3, 0, 1, 10],
    [30, 128, 1, 0, 1, 0, 10],
    [224, 90, 0, 1, 0, 1, 10],
    [110, 60, 1, 1, 1, 0, 9],
    [180, 190, -1, -1, -1, 0, 8],
  ];
  for (const [x0, y0, vx0, vy0, ax, ay, steps] of incSpecs) {
    let x = x0;
    let y = y0;
    let vx = vx0;
    let vy = vy0;
    for (let k = 0; k < steps; k++) {
      setBit(x, y);
      x += vx;
      y += vy;
      vx += ax;
      vy += ay;
    }
  }

  // 3. Plant 12 Flowing Movement Trajectories (curved Freeman 8-dir kinematic paths)
  for (let m = 0; m < 12; m++) {
    let x = 38 + Math.floor(rng() * 176);
    let y = 38 + Math.floor(rng() * 176);
    let dir = Math.floor(rng() * 8);
    const len = 24 + Math.floor(rng() * 18);
    const turnBias = m % 2 === 0 ? 1 : -1;
    setBit(x, y);
    for (let k = 0; k < len; k++) {
      if (k > 0 && k % 4 === 0) {
        dir = (dir + turnBias + 8) % 8;
      }
      x += FREEMAN_DX[dir];
      y += FREEMAN_DY[dir];
      if (x < 34 || x >= GRID_SIZE - 34 || y < 34 || y >= GRID_SIZE - 34) break;
      setBit(x, y);
    }
  }

  // 3b. Plant 6 Spaced Archimedean Vortex Spirals in interior anchors clear of the border 8x8 blocks
  const vortexSpecs: ReadonlyArray<readonly [number, number, number, 0 | 1, number]> = [
    [64, 64, 0, 0, 34],
    [192, 68, 1, 1, 32],
    [72, 188, 2, 1, 36],
    [186, 184, 3, 0, 30],
    [128, 118, 0, 1, 38],
    [136, 198, 2, 0, 28],
  ];
  for (const [vx, vy, initDir, chirality, steps] of vortexSpecs) {
    const jitterX = Math.floor((rng() - 0.5) * 10);
    const jitterY = Math.floor((rng() - 0.5) * 10);
    const pts = traceVortexCoordinates(vx + jitterX, vy + jitterY, initDir, chirality, steps);
    for (const p of pts) {
      setBit(p.x, p.y);
    }
  }

  // 4. Plant Non-Local Self-Similar 8x8 Chiral Constellations copied & rotated across distant quadrants
  const motif = [
    '.1...1..',
    '........',
    '......1.',
    '..1.....',
    '.....1..',
    '1.......',
    '...1....',
    '......1.',
  ];
  const blockAnchors: ReadonlyArray<readonly [number, number, number]> = [
    [1, 1, 0],
    [29, 1, 1],
    [1, 29, 2],
    [29, 29, 3],
    [14, 1, 1],
    [14, 29, 3],
    [1, 15, 0],
    [29, 15, 2],
  ];
  for (const [bx, by, rot] of blockAnchors) {
    const x0 = bx * 8;
    const y0 = by * 8;
    // Clear block cleanly so earlier jump/arc lines don't collide with the chiral constellation
    for (let dy = 0; dy < 8; dy++) {
      for (let dx = 0; dx < 8; dx++) {
        grid[(y0 + dy) * GRID_SIZE + (x0 + dx)] = 0;
      }
    }
    for (let dy = 0; dy < 8; dy++) {
      for (let dx = 0; dx < 8; dx++) {
        if (motif[dy][dx] !== '1') continue;
        let rx = dx;
        let ry = dy;
        if (rot === 1) {
          rx = 7 - dy;
          ry = dx;
        } else if (rot === 2) {
          rx = 7 - dx;
          ry = 7 - dy;
        } else if (rot === 3) {
          rx = dy;
          ry = 7 - dx;
        }
        setBit(x0 + rx, y0 + ry);
      }
    }
  }

  return grid;
}

export function formatHexPreview(bytes: Uint8Array, maxBytes = 24): string {
  const slice = bytes.slice(0, maxBytes);
  return Array.from(slice)
    .map((b) => b.toString(16).toUpperCase().padStart(2, '0'))
    .join(' ');
}
