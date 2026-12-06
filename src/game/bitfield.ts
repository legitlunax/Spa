import { resolveFormDef } from './shapes';
import type {
  BitPolarity,
  GeometricFormDef,
  NearMatchHint,
  SectorConfig,
  SectorProgress,
  ShapeId,
  ShapeMatch,
} from './types';

export const GRID_SIZE = 256;
export const TOTAL_BITS = GRID_SIZE * GRID_SIZE;

/**
 * Mulberry32 deterministic PRNG for fast, reproducible 256x256 random bitfields.
 */
export function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Generates a 256x256 binary grid (65,536 bits of 0 or 1 randomly).
 * Density defaults to 0.5 (fair coin flip per bit).
 */
export function generateBitfield(seed: number, onesDensity = 0.5): Uint8Array {
  const rng = createSeededRng(seed);
  const grid = new Uint8Array(TOTAL_BITS);
  const clampedDensity = Math.max(0.05, Math.min(0.95, onesDensity));
  for (let i = 0; i < TOTAL_BITS; i++) {
    grid[i] = rng() < clampedDensity ? 1 : 0;
  }
  return grid;
}

/**
 * Returns the bit value (0 or 1) at (x, y) in the 256x256 grid.
 */
export function getBit(grid: Uint8Array, x: number, y: number): 0 | 1 {
  if (x < 0 || x >= GRID_SIZE || y < 0 || y >= GRID_SIZE) {
    return 0;
  }
  return grid[y * GRID_SIZE + x] ? 1 : 0;
}

/**
 * Flips a single bit at (x, y) in-place and returns the new bit value.
 */
export function flipBit(grid: Uint8Array, x: number, y: number): 0 | 1 {
  if (x < 0 || x >= GRID_SIZE || y < 0 || y >= GRID_SIZE) {
    return 0;
  }
  const idx = y * GRID_SIZE + x;
  const next: 0 | 1 = grid[idx] === 1 ? 0 : 1;
  grid[idx] = next;
  return next;
}

/**
 * Plants a specific geometric form's bits at (x, y) on the grid (useful for tests/demos).
 */
export function plantFormBits(
  grid: Uint8Array,
  shapeId: ShapeId,
  x: number,
  y: number,
  polarity: BitPolarity = 1,
  customForms?: Record<string, GeometricFormDef>
): void {
  const form = resolveFormDef(shapeId, customForms);
  if (!form) return;
  for (let i = 0; i < form.offsets.length; i++) {
    const { dx, dy } = form.offsets[i];
    const gx = x + dx;
    const gy = y + dy;
    if (gx >= 0 && gx < GRID_SIZE && gy >= 0 && gy < GRID_SIZE) {
      grid[gy * GRID_SIZE + gx] = polarity;
    }
  }
}

export interface ScanOptions {
  threshold?: number; // e.g., 1.0 (100% exact), 0.9, 0.85
  polarity?: BitPolarity; // 1 matches 1-bits, 0 matches 0-bits
  nonOverlapping?: boolean;
  maxMatches?: number;
  customForms?: Record<string, GeometricFormDef>;
}

/**
 * Scans the full 256x256 bitfield for a single geometric form.
 * Runs in ~1ms using flat typed-array indexing and optional non-overlapping suppression.
 */
export function scanBitfieldForShape(
  grid: Uint8Array,
  shapeId: ShapeId,
  options: ScanOptions = {}
): ShapeMatch[] {
  const form = resolveFormDef(shapeId, options.customForms);
  if (!form || form.offsets.length === 0) return [];
  const threshold = options.threshold ?? 1.0;
  const polarity: BitPolarity = options.polarity ?? 1;
  const nonOverlapping = options.nonOverlapping ?? true;
  const maxMatches = options.maxMatches ?? 600;

  const { width, height, offsets } = form;
  const totalBits = offsets.length;
  const minMatched = Math.ceil(totalBits * threshold - 1e-9);
  const maxX = GRID_SIZE - width;
  const maxY = GRID_SIZE - height;

  const flatOffsets = new Int32Array(totalBits);
  for (let i = 0; i < totalBits; i++) {
    flatOffsets[i] = offsets[i].dy * GRID_SIZE + offsets[i].dx;
  }

  const buckets: Array<Array<{ x: number; y: number; matched: number }>> = [];
  for (let m = 0; m <= totalBits; m++) {
    buckets.push([]);
  }

  for (let y = 0; y <= maxY; y++) {
    const rowBase = y * GRID_SIZE;
    for (let x = 0; x <= maxX; x++) {
      const base = rowBase + x;
      let matched = 0;
      let remaining = totalBits;
      for (let i = 0; i < totalBits; i++) {
        if (grid[base + flatOffsets[i]] === polarity) {
          matched++;
        }
        remaining--;
        if (matched + remaining < minMatched) {
          break;
        }
      }
      if (matched >= minMatched) {
        buckets[matched].push({ x, y, matched });
      }
    }
  }

  const results: ShapeMatch[] = [];
  const occupied = nonOverlapping ? new Uint8Array(TOTAL_BITS) : null;

  for (let m = totalBits; m >= minMatched; m--) {
    const list = buckets[m];
    for (let k = 0; k < list.length; k++) {
      if (results.length >= maxMatches) {
        return results;
      }
      const cand = list[k];
      if (occupied) {
        let collides = false;
        for (let dy = 0; dy < height && !collides; dy++) {
          const rBase = (cand.y + dy) * GRID_SIZE + cand.x;
          for (let dx = 0; dx < width; dx++) {
            if (occupied[rBase + dx] === 1) {
              collides = true;
              break;
            }
          }
        }
        if (collides) continue;
        for (let dy = 0; dy < height; dy++) {
          const rBase = (cand.y + dy) * GRID_SIZE + cand.x;
          for (let dx = 0; dx < width; dx++) {
            occupied[rBase + dx] = 1;
          }
        }
      }

      results.push({
        id: `${shapeId}:${cand.x},${cand.y}`,
        shapeId,
        x: cand.x,
        y: cand.y,
        width,
        height,
        matchedBits: cand.matched,
        totalBits,
        ratio: cand.matched / totalBits,
      });
    }
  }

  return results;
}

/**
 * Finds near-matches (exact minus 1 missing bit) for a given shape so players can
 * spot and flip a single bit to synthesize a new geometric form.
 */
export function findNearMatchesForShape(
  grid: Uint8Array,
  shapeId: ShapeId,
  polarity: BitPolarity = 1,
  limit = 16,
  customForms?: Record<string, GeometricFormDef>
): NearMatchHint[] {
  const form = resolveFormDef(shapeId, customForms);
  if (!form || form.offsets.length < 2) return [];
  const { width, height, offsets } = form;
  const totalBits = offsets.length;
  const targetMatched = totalBits - 1;
  const maxX = GRID_SIZE - width;
  const maxY = GRID_SIZE - height;

  const hints: NearMatchHint[] = [];
  const stride = 5;
  for (let y = 0; y <= maxY && hints.length < limit; y += stride) {
    const rowBase = y * GRID_SIZE;
    for (let x = 0; x <= maxX && hints.length < limit; x += stride) {
      let matched = 0;
      let missingIdx = -1;
      for (let i = 0; i < totalBits; i++) {
        const off = offsets[i];
        if (grid[rowBase + off.dy * GRID_SIZE + x + off.dx] === polarity) {
          matched++;
        } else {
          missingIdx = i;
          if (i - matched > 0) break;
        }
      }
      if (matched === targetMatched && missingIdx >= 0) {
        const miss = offsets[missingIdx];
        hints.push({
          shapeId,
          x,
          y,
          missingBitX: x + miss.dx,
          missingBitY: y + miss.dy,
        });
      }
    }
  }

  return hints;
}

/**
 * Scans the 256x256 bitfield for all currently selected shapes.
 */
export function scanActiveShapes(
  grid: Uint8Array,
  selectedShapes: readonly ShapeId[],
  options: ScanOptions = {}
): { matches: ShapeMatch[]; countsByShape: Record<string, number> } {
  const countsByShape: Record<string, number> = {};
  const allMatches: ShapeMatch[] = [];

  for (const shapeId of selectedShapes) {
    const found = scanBitfieldForShape(grid, shapeId, options);
    countsByShape[shapeId] = found.length;
    for (let i = 0; i < found.length; i++) {
      allMatches.push(found[i]);
    }
  }

  return { matches: allMatches, countsByShape };
}

/**
 * Evaluates total score for current drawn matches plus synthesis bonuses.
 */
export function calculateScore(
  matches: readonly ShapeMatch[],
  synthesizedCount: number,
  customForms?: Record<string, GeometricFormDef>
): number {
  let score = 0;
  for (let i = 0; i < matches.length; i++) {
    const match = matches[i];
    const form = resolveFormDef(match.shapeId, customForms);
    if (!form) continue;
    const fidelityFactor = match.ratio >= 0.999 ? 1.0 : 0.65;
    score += Math.round(form.basePoints * fidelityFactor);
  }
  score += synthesizedCount * 120;
  return score;
}

/**
 * Evaluates progress toward the current Sector's geometric discovery goal.
 */
export function evaluateSectorProgress(
  sector: SectorConfig,
  countsByShape: Record<string, number>
): SectorProgress {
  let totalFound = 0;
  for (const val of Object.values(countsByShape)) {
    totalFound += val ?? 0;
  }

  const requiredSatisfied = sector.requiredShapes.every(
    (shapeId) => (countsByShape[shapeId] ?? 0) >= sector.minPerRequired
  );

  const isComplete = totalFound >= sector.targetTotalForms && requiredSatisfied;
  const totalFrac = Math.min(1, totalFound / Math.max(1, sector.targetTotalForms));
  const reqCount = sector.requiredShapes.length;
  let reqFracSum = 0;
  for (const shapeId of sector.requiredShapes) {
    reqFracSum += Math.min(
      1,
      (countsByShape[shapeId] ?? 0) / Math.max(1, sector.minPerRequired)
    );
  }
  const reqFrac = reqCount > 0 ? reqFracSum / reqCount : 1;

  return {
    totalFound,
    targetTotal: sector.targetTotalForms,
    shapeCounts: countsByShape,
    requiredSatisfied,
    isComplete,
    progressFraction: Math.min(1, totalFrac * 0.6 + reqFrac * 0.4),
  };
}
