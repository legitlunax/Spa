import { GRID_SIZE, TOTAL_BITS } from './bitfield';
import type { BitOffset } from './types';

export type TestSceneKind = 'architecture' | 'organic' | 'polyhedra' | 'femur';

export type ContourFamily = 'line' | 'arc' | 'spiral' | 'polygon' | 'organic';

export type JunctionKind = 'T' | 'Y' | 'X' | 'L';

export type BoneGeometryKind =
  | 'tri-truss'
  | 'arch-vault'
  | 'voronoi-foam'
  | 'helical-rib'
  | 'space-jump';

export interface BoneStrut {
  family: BoneGeometryKind;
  points: Array<{ x: number; y: number }>;
}

export interface BoneCrisscrossResult {
  struts: BoneStrut[];
  countsByFamily: Record<BoneGeometryKind, number>;
  crossingPoints: Array<{ x: number; y: number }>;
  trussMask: Uint8Array;
  foregroundArea: number;
  trussBitCount: number;
  solidRatio: number;
  porosityPct: number;
  rigidityIndex: number;
}

export interface CurvatureAnchor {
  x: number;
  y: number;
  curvature: number; // signed turning curvature (radians)
  kind: 'corner' | 'inflection';
}

export interface StructuralJunction {
  x: number;
  y: number;
  kind: JunctionKind;
  angles: number[]; // radians of outgoing edge rays
}

export interface ContourPath {
  points: Array<{ x: number; y: number }>;
  curvatures: number[]; // turning angle per sampled vertex
  family: ContourFamily;
  closed: boolean;
  length: number;
}

export interface MedialAxisPoint {
  x: number;
  y: number;
  radius: number;
}

export interface MorseCriticalPoint {
  x: number;
  y: number;
  elevation: number; // 0..255 luminance
  kind: 'peak' | 'valley';
}

export interface SymmetryProfile {
  mirrorX: number; // 0..1 bilateral horizontal mirror symmetry
  mirrorY: number; // 0..1 bilateral vertical mirror symmetry
  rotational180: number; // 0..1 central inversion symmetry
  dominantSymmetry: string;
}

export interface ImageGeometryAnalysis {
  grayscale: Uint8Array;
  fgMask: Uint8Array;
  distanceField: Float32Array;
  edgeMask: Uint8Array;
  halftoneMask: Uint8Array;
  skeletonMask: Uint8Array;
  contours: ContourPath[];
  familyCounts: Record<ContourFamily, number>;
  dominantCurvatureDNA: number[]; // sampled k(s) waveform of primary contour
  anchors: CurvatureAnchor[];
  junctions: StructuralJunction[];
  junctionCounts: Record<JunctionKind, number>;
  skeleton: MedialAxisPoint[];
  morsePoints: MorseCriticalPoint[];
  closedRegions: number;
  symmetry: SymmetryProfile;
  edgePixelCount: number;
  rawRgbBits: number;
  pureGeometryBits: number; // estimated bits to encode anchors + junctions + curves + symmetry
  geometryCompressionMultiple: number;
  analyzeMs: number;
}

export interface SuperformulaParams {
  m: number; // rotational symmetry order (0..12)
  n1: number; // overall pinch / sharpness (>0.1)
  n2: number; // cosine lobe exponent
  n3: number; // sine lobe exponent
  a: number; // axis scale A
  b: number; // axis scale B
}

export interface SuperformulaEvaluation {
  params: SuperformulaParams;
  points: Array<{ x: number; y: number }>; // coordinates inside 256x256
  curvatureDNA: number[]; // k(s) turning curvature profile
  isoperimetricQuotient: number; // 4*pi*A / P^2 (1.0 = perfect circle)
  area: number;
  perimeter: number;
  cornerCount: number;
  bitfield256: Uint8Array; // 256x256 binary raster of boundary
  forgeMaskOffsets: BitOffset[]; // 7x7 structural bit-mask for Bitform Custom Form
  forgeMaskSize: number;
}

export const SUPERFORMULA_PRESETS: ReadonlyArray<{
  id: string;
  label: string;
  params: SuperformulaParams;
}> = [
  { id: 'circle', label: 'Circle', params: { m: 4, n1: 2, n2: 2, n3: 2, a: 1, b: 1 } },
  { id: 'triangle', label: 'Triangle', params: { m: 3, n1: 2, n2: 7, n3: 7, a: 1, b: 1 } },
  { id: 'square', label: 'Square', params: { m: 4, n1: 1, n2: 1, n3: 1, a: 1, b: 1 } },
  { id: 'pentagon', label: 'Pentagon', params: { m: 5, n1: 4, n2: 7, n3: 7, a: 1, b: 1 } },
  { id: 'hexagon', label: 'Hexagon', params: { m: 6, n1: 6, n2: 9, n3: 9, a: 1, b: 1 } },
  { id: 'star5', label: '5-Star', params: { m: 5, n1: 0.6, n2: 0.7, n3: 0.7, a: 1, b: 1 } },
  { id: 'astroid', label: 'Astroid', params: { m: 4, n1: 0.5, n2: 0.5, n3: 0.5, a: 1, b: 1 } },
  { id: 'blossom', label: 'Blossom', params: { m: 8, n1: 1.2, n2: 2.6, n3: 2.6, a: 1, b: 1 } },
];

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function drawFilledCircle(
  buf: Uint8Array,
  cx: number,
  cy: number,
  r: number,
  valueFn: (dx: number, dy: number, dist: number) => number
): void {
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(GRID_SIZE - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(GRID_SIZE - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    const dy = y - cy;
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const d2 = dx * dx + dy * dy;
      if (d2 <= r2) {
        buf[y * GRID_SIZE + x] = clamp(Math.round(valueFn(dx, dy, Math.sqrt(d2))), 0, 255);
      }
    }
  }
}

function drawFilledRect(
  buf: Uint8Array,
  x0: number,
  y0: number,
  w: number,
  h: number,
  val: number
): void {
  const xs = Math.max(0, Math.floor(x0));
  const xe = Math.min(GRID_SIZE - 1, Math.floor(x0 + w));
  const ys = Math.max(0, Math.floor(y0));
  const ye = Math.min(GRID_SIZE - 1, Math.floor(y0 + h));
  for (let y = ys; y <= ye; y++) {
    for (let x = xs; x <= xe; x++) {
      buf[y * GRID_SIZE + x] = val;
    }
  }
}

function drawFilledPolygon(
  buf: Uint8Array,
  pts: ReadonlyArray<{ x: number; y: number }>,
  valFn: (x: number, y: number) => number
): void {
  if (pts.length < 3) return;
  let minY = GRID_SIZE - 1;
  let maxY = 0;
  for (const p of pts) {
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  const yStart = Math.max(0, Math.floor(minY));
  const yEnd = Math.min(GRID_SIZE - 1, Math.ceil(maxY));

  for (let y = yStart; y <= yEnd; y++) {
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) {
        const t = (y - a.y) / (b.y - a.y);
        xs.push(a.x + t * (b.x - a.x));
      }
    }
    xs.sort((u, v) => u - v);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const xStart = Math.max(0, Math.ceil(xs[i]));
      const xEnd = Math.min(GRID_SIZE - 1, Math.floor(xs[i + 1]));
      for (let x = xStart; x <= xEnd; x++) {
        buf[y * GRID_SIZE + x] = clamp(Math.round(valFn(x, y)), 0, 255);
      }
    }
  }
}

function drawThickStroke(
  buf: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  radius: number,
  val: number
): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * 1.5));
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const cx = x0 + (x1 - x0) * t;
    const cy = y0 + (y1 - y0) * t;
    drawFilledCircle(buf, cx, cy, radius, () => val);
  }
}

/**
 * Generates rich 256x256 grayscale test scenes designed to exhibit distinct
 * geometric invariants (T/Y/L junctions, curvature DNA, symmetry, skeletons).
 */
export function generateTestScene256(kind: TestSceneKind): Uint8Array {
  const buf = new Uint8Array(TOTAL_BITS);

  if (kind === 'architecture') {
    // Soft sky gradient backdrop
    for (let y = 0; y < GRID_SIZE; y++) {
      const v = Math.round(238 - (y / GRID_SIZE) * 34);
      buf.fill(v, y * GRID_SIZE, (y + 1) * GRID_SIZE);
    }

    // Symmetrical cathedral silhouette
    drawFilledRect(buf, 44, 72, 168, 162, 168);
    // Pointed central pediment triangle
    drawFilledPolygon(
      buf,
      [
        { x: 40, y: 74 },
        { x: 128, y: 18 },
        { x: 216, y: 74 },
      ],
      (_x, y) => 112 + (y - 18) * 0.45
    );
    // Horizontal entablature beam (creates clean T-junctions across columns)
    drawFilledRect(buf, 36, 72, 184, 14, 72);
    drawFilledRect(buf, 32, 224, 192, 16, 62);

    // Three dark arched portals creating strong arches + columns
    const archCenters = [76, 128, 180];
    for (const cx of archCenters) {
      drawFilledRect(buf, cx - 16, 152, 32, 72, 38);
      drawFilledCircle(buf, cx, 152, 16, () => 38);
    }

    // Four vertical columns occluding background lintels
    const cols = [48, 102, 154, 208];
    for (const cx of cols) {
      drawFilledRect(buf, cx - 7, 86, 14, 138, 226);
      drawFilledRect(buf, cx - 7, 86, 3, 138, 132);
    }

    // Rose window with concentric geometry + 8 spokes
    drawFilledCircle(buf, 128, 114, 22, () => 34);
    drawFilledCircle(buf, 128, 114, 17, () => 228);
    drawFilledCircle(buf, 128, 114, 7, () => 52);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      drawThickStroke(
        buf,
        128 + Math.cos(a) * 6,
        114 + Math.sin(a) * 6,
        128 + Math.cos(a) * 18,
        114 + Math.sin(a) * 18,
        1.1,
        42
      );
    }
    return buf;
  }

  if (kind === 'organic') {
    buf.fill(242);

    // 1. Golden Logarithmic Nautilus Spiral (top-left to center)
    const cx = 96;
    const cy = 112;
    let prevX = cx;
    let prevY = cy;
    for (let i = 0; i <= 260; i++) {
      const t = (i / 260) * Math.PI * 5.2;
      const r = 4 * Math.exp(0.185 * t);
      const x = cx + Math.cos(t) * r;
      const y = cy + Math.sin(t) * r;
      if (i > 0 && x > 10 && x < 246 && y > 10 && y < 246) {
        drawThickStroke(buf, prevX, prevY, x, y, 2.2 + (i / 260) * 2.5, 42);
      }
      prevX = x;
      prevY = y;
    }

    // 2. Superformula 6-petal Botanical Blossom (bottom-right)
    const blossomPts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 160; i++) {
      const th = (i / 160) * Math.PI * 2;
      const r = 38 * (0.62 + 0.38 * Math.pow(Math.abs(Math.cos(3 * th)), 0.7));
      blossomPts.push({ x: 184 + Math.cos(th) * r, y: 182 + Math.sin(th) * r });
    }
    drawFilledPolygon(buf, blossomPts, (x, y) => {
      const d = Math.hypot(x - 184, y - 182);
      return 52 + d * 1.9;
    });
    drawFilledCircle(buf, 184, 182, 10, () => 235);

    // 3. Curved botanical leaf silhouette with strong Medial Axis spine (top-right)
    const leafPts: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < 120; i++) {
      const u = (i / 120) * Math.PI * 2;
      const lx = Math.cos(u) * 44;
      const ly = Math.sin(u) * 18 * (1 - 0.35 * Math.cos(u));
      const rot = -0.55;
      leafPts.push({
        x: 184 + lx * Math.cos(rot) - ly * Math.sin(rot),
        y: 66 + lx * Math.sin(rot) + ly * Math.cos(rot),
      });
    }
    drawFilledPolygon(buf, leafPts, () => 68);
    return buf;
  }

  if (kind === 'femur') {
    buf.fill(244);

    // Anatomical curved femur shaft + femoral neck + head + flared lower condyles
    // Designed to showcase Wolff's Law trabecular crisscrossing across thick & narrow bone regions
    const shaftSteps = 120;
    for (let i = 0; i <= shaftSteps; i++) {
      const t = i / shaftSteps;
      const sx = 128 + Math.sin(t * Math.PI * 1.15) * 20 - (1 - t) * 14;
      const sy = 56 + t * 158;
      // Thicker at proximal/distal epiphyses, narrower along mid-diaphysis shaft
      const flare = 15 + 16 * Math.pow(Math.abs(t - 0.52) * 2, 2.2);
      drawFilledCircle(buf, sx, sy, flare, () => 48);
    }

    // Femoral neck & rounded femoral head (upper-left cantilevered branch)
    drawThickStroke(buf, 114, 72, 68, 52, 17, 48);
    drawFilledCircle(buf, 62, 50, 27, () => 46);
    // Greater trochanter crest (upper-right)
    drawFilledCircle(buf, 144, 58, 22, () => 48);
    // Distal bicondylar knee joint (lower twin lobes)
    drawFilledCircle(buf, 102, 214, 24, () => 46);
    drawFilledCircle(buf, 152, 214, 24, () => 46);
    drawFilledCircle(buf, 127, 206, 22, () => 48);

    // Subtle interior marrow shading so Morse & Halftone views read organically too
    for (let i = 0; i < TOTAL_BITS; i++) {
      if (buf[i] < 100) {
        const x = i % GRID_SIZE;
        const y = (i - x) / GRID_SIZE;
        const shade = Math.round(48 + Math.sin(x * 0.09) * 6 + Math.cos(y * 0.08) * 6);
        buf[i] = clamp(shade, 34, 72);
      }
    }
    return buf;
  }

  // 'polyhedra': Overlapping 3D isometric cube, shaded sphere, and pyramid (rich Y, T, L junctions)
  for (let y = 0; y < GRID_SIZE; y++) {
    const v = y < 176 ? Math.round(238 - y * 0.12) : Math.round(202 - (y - 176) * 0.35);
    buf.fill(v, y * GRID_SIZE, (y + 1) * GRID_SIZE);
  }

  // Back shaded sphere (partially occluded by the cube -> clean T-junctions!)
  drawFilledCircle(buf, 174, 102, 52, (dx, dy, dist) => {
    const nx = dx / 52;
    const ny = dy / 52;
    const nz = Math.sqrt(Math.max(0, 1 - nx * nx - ny * ny));
    const shade = clamp(-0.45 * nx - 0.55 * ny + 0.72 * nz, 0.1, 1);
    return dist > 50.5 ? 45 : 32 + shade * 195;
  });

  // Front-left isometric 3D cube (central Y-junction + outer L/T junctions)
  const cx = 104;
  const cy = 140;
  const s = 54;
  const top = { x: cx, y: cy - s };
  const topR = { x: cx + s * 0.866, y: cy - s * 0.5 };
  const botR = { x: cx + s * 0.866, y: cy + s * 0.5 };
  const bot = { x: cx, y: cy + s };
  const botL = { x: cx - s * 0.866, y: cy + s * 0.5 };
  const topL = { x: cx - s * 0.866, y: cy - s * 0.5 };
  const mid = { x: cx, y: cy };

  drawFilledPolygon(buf, [top, topR, mid, topL], () => 228);
  drawFilledPolygon(buf, [topL, mid, bot, botL], () => 126);
  drawFilledPolygon(buf, [mid, topR, botR, bot], () => 56);

  // Foreground dark triangular prism/pyramid overlapping bottom-right
  drawFilledPolygon(
    buf,
    [
      { x: 186, y: 124 },
      { x: 144, y: 214 },
      { x: 196, y: 228 },
    ],
    () => 84
  );
  drawFilledPolygon(
    buf,
    [
      { x: 186, y: 124 },
      { x: 196, y: 228 },
      { x: 234, y: 204 },
    ],
    () => 38
  );

  return buf;
}

export function computeOtsuThreshold(gray: Uint8Array): number {
  const hist = new Int32Array(256);
  for (let i = 0; i < gray.length; i++) hist[gray[i]]++;

  const total = gray.length;
  let sumAll = 0;
  for (let i = 0; i < 256; i++) sumAll += i * hist[i];

  let sumB = 0;
  let wB = 0;
  let maxVar = -1;
  let threshold = 128;

  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (wB === 0) continue;
    const wF = total - wB;
    if (wF === 0) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sumAll - sumB) / wF;
    const diff = mB - mF;
    const between = wB * wF * diff * diff;
    if (between > maxVar) {
      maxVar = between;
      threshold = t;
    }
  }
  return threshold;
}

/**
 * Floyd-Steinberg error-diffusion 1-bit halftoning:
 * maps a 256x256 grayscale luminance image into a visually legible 0/1 bitfield
 * (1 = ink / dark pixel so photographs read naturally on Bitform's parchment canvas).
 */
export function floydSteinbergHalftone(gray: Uint8Array): Uint8Array {
  const err = new Float32Array(TOTAL_BITS);
  for (let i = 0; i < TOTAL_BITS; i++) err[i] = gray[i];
  const out = new Uint8Array(TOTAL_BITS);

  for (let y = 0; y < GRID_SIZE; y++) {
    const row = y * GRID_SIZE;
    for (let x = 0; x < GRID_SIZE; x++) {
      const idx = row + x;
      const oldVal = err[idx];
      const newVal = oldVal < 128 ? 0 : 255;
      out[idx] = newVal === 0 ? 1 : 0; // 1 = dark ink bit
      const quantErr = oldVal - newVal;

      if (x + 1 < GRID_SIZE) err[idx + 1] += (quantErr * 7) / 16;
      if (y + 1 < GRID_SIZE) {
        const nextRow = idx + GRID_SIZE;
        if (x > 0) err[nextRow - 1] += (quantErr * 3) / 16;
        err[nextRow] += (quantErr * 5) / 16;
        if (x + 1 < GRID_SIZE) err[nextRow + 1] += (quantErr * 1) / 16;
      }
    }
  }
  return out;
}

function gaussianBlur3x3(src: Uint8Array): Float32Array {
  const out = new Float32Array(TOTAL_BITS);
  for (let y = 0; y < GRID_SIZE; y++) {
    const ym = y > 0 ? y - 1 : 0;
    const yp = y + 1 < GRID_SIZE ? y + 1 : GRID_SIZE - 1;
    for (let x = 0; x < GRID_SIZE; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < GRID_SIZE ? x + 1 : GRID_SIZE - 1;
      const sum =
        src[ym * GRID_SIZE + xm] +
        2 * src[ym * GRID_SIZE + x] +
        src[ym * GRID_SIZE + xp] +
        2 * src[y * GRID_SIZE + xm] +
        4 * src[y * GRID_SIZE + x] +
        2 * src[y * GRID_SIZE + xp] +
        src[yp * GRID_SIZE + xm] +
        2 * src[yp * GRID_SIZE + x] +
        src[yp * GRID_SIZE + xp];
      out[y * GRID_SIZE + x] = sum / 16;
    }
  }
  return out;
}

function extractThinnedEdges(gray: Uint8Array, sensitivity: number): Uint8Array {
  const smooth = gaussianBlur3x3(gray);
  const mag = new Float32Array(TOTAL_BITS);
  const dir = new Uint8Array(TOTAL_BITS); // 0, 1, 2, 3 (0, 45, 90, 135 deg)
  let maxMag = 0;

  for (let y = 1; y < GRID_SIZE - 1; y++) {
    const r0 = (y - 1) * GRID_SIZE;
    const r1 = y * GRID_SIZE;
    const r2 = (y + 1) * GRID_SIZE;
    for (let x = 1; x < GRID_SIZE - 1; x++) {
      const gx =
        -smooth[r0 + x - 1] +
        smooth[r0 + x + 1] -
        2 * smooth[r1 + x - 1] +
        2 * smooth[r1 + x + 1] -
        smooth[r2 + x - 1] +
        smooth[r2 + x + 1];
      const gy =
        -smooth[r0 + x - 1] -
        2 * smooth[r0 + x] -
        smooth[r0 + x + 1] +
        smooth[r2 + x - 1] +
        2 * smooth[r2 + x] +
        smooth[r2 + x + 1];
      const m = Math.hypot(gx, gy);
      mag[r1 + x] = m;
      if (m > maxMag) maxMag = m;

      let angle = (Math.atan2(gy, gx) * 180) / Math.PI;
      if (angle < 0) angle += 180;
      if (angle < 22.5 || angle >= 157.5) dir[r1 + x] = 0;
      else if (angle < 67.5) dir[r1 + x] = 1;
      else if (angle < 112.5) dir[r1 + x] = 2;
      else dir[r1 + x] = 3;
    }
  }

  // Non-Maximum Suppression
  const nms = new Float32Array(TOTAL_BITS);
  for (let y = 1; y < GRID_SIZE - 1; y++) {
    const row = y * GRID_SIZE;
    for (let x = 1; x < GRID_SIZE - 1; x++) {
      const idx = row + x;
      const m = mag[idx];
      if (m <= 0) continue;
      const d = dir[idx];
      let n1 = 0;
      let n2 = 0;
      if (d === 0) {
        n1 = mag[idx - 1];
        n2 = mag[idx + 1];
      } else if (d === 1) {
        n1 = mag[idx - GRID_SIZE - 1];
        n2 = mag[idx + GRID_SIZE + 1];
      } else if (d === 2) {
        n1 = mag[idx - GRID_SIZE];
        n2 = mag[idx + GRID_SIZE];
      } else {
        n1 = mag[idx - GRID_SIZE + 1];
        n2 = mag[idx + GRID_SIZE - 1];
      }
      if (m >= n1 && m >= n2) {
        nms[idx] = m;
      }
    }
  }

  // Hysteresis thresholding scaled by sensitivity (0.2 = strict major edges, 1.0 = detailed)
  const clampedSens = clamp(sensitivity, 0.15, 1.0);
  const highThresh = Math.max(18, maxMag * (0.28 - clampedSens * 0.19));
  const lowThresh = highThresh * 0.45;

  const edges = new Uint8Array(TOTAL_BITS);
  const stack: number[] = [];

  for (let i = 0; i < TOTAL_BITS; i++) {
    if (nms[i] >= highThresh) {
      edges[i] = 1;
      stack.push(i);
    }
  }

  while (stack.length > 0) {
    const idx = stack.pop()!;
    const x = idx % GRID_SIZE;
    const y = (idx - x) / GRID_SIZE;
    for (let dy = -1; dy <= 1; dy++) {
      const ny = y + dy;
      if (ny <= 0 || ny >= GRID_SIZE - 1) continue;
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx;
        if (nx <= 0 || nx >= GRID_SIZE - 1) continue;
        const nIdx = ny * GRID_SIZE + nx;
        if (edges[nIdx] === 0 && nms[nIdx] >= lowThresh) {
          edges[nIdx] = 1;
          stack.push(nIdx);
        }
      }
    }
  }

  return edges;
}

const N8_DX = [1, 1, 0, -1, -1, -1, 0, 1] as const;
const N8_DY = [0, -1, -1, -1, 0, 1, 1, 1] as const;

function traceContoursAndCurvature(edges: Uint8Array): {
  contours: ContourPath[];
  familyCounts: Record<ContourFamily, number>;
  anchors: CurvatureAnchor[];
  dominantCurvatureDNA: number[];
} {
  const visited = new Uint8Array(TOTAL_BITS);
  const contours: ContourPath[] = [];
  const familyCounts: Record<ContourFamily, number> = {
    line: 0,
    arc: 0,
    spiral: 0,
    polygon: 0,
    organic: 0,
  };
  const anchors: CurvatureAnchor[] = [];

  // Prefer endpoints first so open contours trace end-to-end
  for (let pass = 0; pass < 2; pass++) {
    for (let y = 1; y < GRID_SIZE - 1; y++) {
      for (let x = 1; x < GRID_SIZE - 1; x++) {
        const startIdx = y * GRID_SIZE + x;
        if (edges[startIdx] !== 1 || visited[startIdx] !== 0) continue;

        let deg = 0;
        for (let d = 0; d < 8; d++) {
          const nIdx = (y + N8_DY[d]) * GRID_SIZE + (x + N8_DX[d]);
          if (edges[nIdx] === 1 && visited[nIdx] === 0) deg++;
        }
        if (pass === 0 && deg > 1) continue;
        if (deg === 0) {
          visited[startIdx] = 1;
          continue;
        }

        const rawPts: Array<{ x: number; y: number }> = [{ x, y }];
        visited[startIdx] = 1;
        let cx = x;
        let cy = y;
        let prevDir = -1;

        while (rawPts.length < 600) {
          let bestDir = -1;
          let bestCost = 99;
          for (let d = 0; d < 8; d++) {
            const nx = cx + N8_DX[d];
            const ny = cy + N8_DY[d];
            if (nx < 1 || nx >= GRID_SIZE - 1 || ny < 1 || ny >= GRID_SIZE - 1) continue;
            const nIdx = ny * GRID_SIZE + nx;
            if (edges[nIdx] !== 1 || visited[nIdx] !== 0) continue;
            const turn =
              prevDir === -1 ? 0 : Math.min((d - prevDir + 8) % 8, (prevDir - d + 8) % 8);
            if (turn < bestCost) {
              bestCost = turn;
              bestDir = d;
            }
          }
          if (bestDir === -1) break;
          cx += N8_DX[bestDir];
          cy += N8_DY[bestDir];
          visited[cy * GRID_SIZE + cx] = 1;
          rawPts.push({ x: cx, y: cy });
          prevDir = bestDir;
        }

        if (rawPts.length < 10) continue;

        // Subsample every 3 pixels for clean tangent & curvature estimation
        const step = 3;
        const sampled: Array<{ x: number; y: number }> = [];
        for (let i = 0; i < rawPts.length; i += step) {
          sampled.push(rawPts[i]);
        }
        const lastRaw = rawPts[rawPts.length - 1];
        if (
          sampled[sampled.length - 1].x !== lastRaw.x ||
          sampled[sampled.length - 1].y !== lastRaw.y
        ) {
          sampled.push(lastRaw);
        }
        if (sampled.length < 4) continue;

        const closed =
          Math.hypot(
            sampled[0].x - sampled[sampled.length - 1].x,
            sampled[0].y - sampled[sampled.length - 1].y
          ) <= 5;

        // Compute discrete Cesaro turning curvature k(s) along sampled polyline
        const curvatures: number[] = new Array(sampled.length).fill(0);
        let maxAbsK = 0;
        let sumAbsK = 0;
        let sumSignedK = 0;
        let spikes = 0;
        let signChanges = 0;
        let prevSign = 0;

        for (let i = 1; i < sampled.length - 1; i++) {
          const p0 = sampled[i - 1];
          const p1 = sampled[i];
          const p2 = sampled[i + 1];
          const v1x = p1.x - p0.x;
          const v1y = p1.y - p0.y;
          const v2x = p2.x - p1.x;
          const v2y = p2.y - p1.y;
          const a1 = Math.atan2(v1y, v1x);
          const a2 = Math.atan2(v2y, v2x);
          let da = a2 - a1;
          while (da > Math.PI) da -= Math.PI * 2;
          while (da < -Math.PI) da += Math.PI * 2;
          curvatures[i] = da;

          const absK = Math.abs(da);
          if (absK > maxAbsK) maxAbsK = absK;
          sumAbsK += absK;
          sumSignedK += da;

          if (absK >= 0.62) {
            spikes++;
          }
          const sgn = absK > 0.14 ? (da > 0 ? 1 : -1) : 0;
          if (sgn !== 0) {
            if (prevSign !== 0 && sgn !== prevSign) {
              signChanges++;
              anchors.push({ x: p1.x, y: p1.y, curvature: da, kind: 'inflection' });
            }
            prevSign = sgn;
          }
        }

        // Extract Attneave local-extrema corners (strong turning spikes)
        for (let i = 1; i < sampled.length - 1; i++) {
          const absK = Math.abs(curvatures[i]);
          if (
            absK >= 0.58 &&
            absK >= Math.abs(curvatures[i - 1]) &&
            absK >= Math.abs(curvatures[i + 1])
          ) {
            anchors.push({
              x: sampled[i].x,
              y: sampled[i].y,
              curvature: curvatures[i],
              kind: 'corner',
            });
          }
        }

        const innerCount = Math.max(1, sampled.length - 2);
        const meanAbsK = sumAbsK / innerCount;
        const directionalCoherence = Math.abs(sumSignedK) / Math.max(0.001, sumAbsK);

        // Check monotonic curvature drift (characteristic of spirals!)
        const half = Math.floor(innerCount / 2);
        let firstHalfK = 0;
        let secondHalfK = 0;
        for (let i = 1; i <= half; i++) firstHalfK += Math.abs(curvatures[i]);
        for (let i = half + 1; i < sampled.length - 1; i++) secondHalfK += Math.abs(curvatures[i]);
        const avgFirst = firstHalfK / Math.max(1, half);
        const avgSecond = secondHalfK / Math.max(1, innerCount - half);
        const ratioSpiral =
          Math.max(avgFirst, avgSecond) / Math.max(0.02, Math.min(avgFirst, avgSecond));

        let family: ContourFamily;
        if (meanAbsK < 0.08 && maxAbsK < 0.45) {
          family = 'line';
        } else if (spikes >= 1 && meanAbsK < 0.28) {
          family = 'polygon';
        } else if (
          directionalCoherence > 0.72 &&
          Math.abs(sumSignedK) > Math.PI * 1.15 &&
          ratioSpiral > 1.45
        ) {
          family = 'spiral';
        } else if (directionalCoherence > 0.75 && signChanges <= 1) {
          family = 'arc';
        } else {
          family = 'organic';
        }

        familyCounts[family]++;
        contours.push({
          points: sampled,
          curvatures,
          family,
          closed,
          length: rawPts.length,
        });
      }
    }
  }

  // Pick longest contour for the visual Cesaro Curvature DNA waveform
  contours.sort((a, b) => b.length - a.length);
  const dominantCurvatureDNA = contours.length > 0 ? contours[0].curvatures : [];

  // Deduplicate anchors within 4px
  const dedupAnchors: CurvatureAnchor[] = [];
  for (const a of anchors) {
    if (dedupAnchors.length >= 160) break;
    const tooClose = dedupAnchors.some((b) => Math.hypot(a.x - b.x, a.y - b.y) < 4.5);
    if (!tooClose) dedupAnchors.push(a);
  }

  return { contours, familyCounts, anchors: dedupAnchors, dominantCurvatureDNA };
}

/**
 * Detects structural T (occlusion), Y (3D corner), X (crossing), and L (sharp bend)
 * junctions by inspecting outgoing edge rays on a radius-4 probe ring.
 */
function detectStructuralJunctions(
  edges: Uint8Array,
  anchors: readonly CurvatureAnchor[]
): {
  junctions: StructuralJunction[];
  junctionCounts: Record<JunctionKind, number>;
} {
  const junctions: StructuralJunction[] = [];
  const junctionCounts: Record<JunctionKind, number> = { T: 0, Y: 0, X: 0, L: 0 };

  // Precompute ordered ring of 24 pixels at radius ~4 around origin
  const ring: Array<{ dx: number; dy: number; angle: number }> = [];
  const seen = new Set<string>();
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    const dx = Math.round(Math.cos(a) * 4);
    const dy = Math.round(Math.sin(a) * 4);
    const key = `${dx},${dy}`;
    if (!seen.has(key)) {
      seen.add(key);
      ring.push({ dx, dy, angle: Math.atan2(dy, dx) });
    }
  }

  for (let y = 5; y < GRID_SIZE - 5; y++) {
    const row = y * GRID_SIZE;
    for (let x = 5; x < GRID_SIZE - 5; x++) {
      if (edges[row + x] !== 1) continue;

      // Quick degree filter in 3x3 neighborhood
      let deg = 0;
      for (let d = 0; d < 8; d++) {
        if (edges[(y + N8_DY[d]) * GRID_SIZE + (x + N8_DX[d])] === 1) deg++;
      }
      if (deg < 3) continue;

      // Skip if already recorded within 7px
      if (junctions.some((j) => Math.hypot(j.x - x, j.y - y) < 7)) continue;

      // Find contiguous edge-ray crossings around the radius-4 ring
      const hits: boolean[] = ring.map(
        (r) => edges[(y + r.dy) * GRID_SIZE + (x + r.dx)] === 1
      );
      const rayAngles: number[] = [];
      let inRun = false;
      let runStart = 0;
      const runs: Array<[number, number]> = [];
      for (let i = 0; i < hits.length; i++) {
        if (hits[i] && !inRun) {
          inRun = true;
          runStart = i;
        } else if (!hits[i] && inRun) {
          inRun = false;
          runs.push([runStart, i - 1]);
        }
      }
      if (inRun) {
        if (runs.length > 0 && runs[0][0] === 0) {
          runs[0][0] = runStart - hits.length;
        } else {
          runs.push([runStart, hits.length - 1]);
        }
      }

      for (const [s, e] of runs) {
        const mid = ((Math.floor((s + e) / 2) % hits.length) + hits.length) % hits.length;
        rayAngles.push(ring[mid].angle);
      }

      if (rayAngles.length < 3) continue;

      let kind: JunctionKind;
      if (rayAngles.length >= 4) {
        kind = 'X';
      } else {
        // 3 rays: check if any pair is nearly collinear (~180 deg -> T-junction occlusion)
        let maxPairDiff = 0;
        for (let i = 0; i < 3; i++) {
          for (let j = i + 1; j < 3; j++) {
            let diff = Math.abs(rayAngles[i] - rayAngles[j]);
            if (diff > Math.PI) diff = Math.PI * 2 - diff;
            if (diff > maxPairDiff) maxPairDiff = diff;
          }
        }
        kind = maxPairDiff >= 2.68 ? 'T' : 'Y'; // >= ~154 deg => T-occlusion, else Y 3D corner
      }

      junctions.push({ x, y, kind, angles: rayAngles });
      junctionCounts[kind]++;
      if (junctions.length >= 90) break;
    }
    if (junctions.length >= 90) break;
  }

  // Add sharp L-junctions from Attneave corner anchors that aren't already T/Y/X
  for (const a of anchors) {
    if (a.kind !== 'corner') continue;
    const absK = Math.abs(a.curvature);
    if (absK < 0.85 || absK > 2.25) continue;
    if (junctions.some((j) => Math.hypot(j.x - a.x, j.y - a.y) < 7)) continue;
    junctions.push({ x: a.x, y: a.y, kind: 'L', angles: [] });
    junctionCounts.L++;
    if (junctions.length >= 130) break;
  }

  return { junctions, junctionCounts };
}

/**
 * Computes the Grassfire Medial Axis Transform (skeleton centerlines + inscribed disk radii)
 * via Otsu foreground binarization + 2-pass Chamfer Euclidean Distance Transform.
 */
function computeMedialAxis(gray: Uint8Array): {
  skeleton: MedialAxisPoint[];
  skeletonMask: Uint8Array;
  fgMask: Uint8Array;
  distanceField: Float32Array;
} {
  const thresh = computeOtsuThreshold(gray);
  const fg = new Uint8Array(TOTAL_BITS);
  let darkCount = 0;
  for (let i = 0; i < TOTAL_BITS; i++) {
    if (gray[i] < thresh) darkCount++;
  }
  // Pick whichever polarity forms bounded foreground objects (typically < 55% of canvas)
  const useDark = darkCount >= TOTAL_BITS * 0.04 && darkCount <= TOTAL_BITS * 0.62;
  for (let i = 0; i < TOTAL_BITS; i++) {
    fg[i] = useDark ? (gray[i] < thresh ? 1 : 0) : gray[i] >= thresh ? 1 : 0;
  }

  // 2-pass Chamfer distance transform
  const dist = new Float32Array(TOTAL_BITS);
  const INF = 1e6;
  for (let i = 0; i < TOTAL_BITS; i++) dist[i] = fg[i] ? INF : 0;

  const SQ2 = Math.SQRT2;
  for (let y = 0; y < GRID_SIZE; y++) {
    const row = y * GRID_SIZE;
    for (let x = 0; x < GRID_SIZE; x++) {
      const idx = row + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x > 0) d = Math.min(d, dist[idx - 1] + 1);
      if (y > 0) {
        d = Math.min(d, dist[idx - GRID_SIZE] + 1);
        if (x > 0) d = Math.min(d, dist[idx - GRID_SIZE - 1] + SQ2);
        if (x + 1 < GRID_SIZE) d = Math.min(d, dist[idx - GRID_SIZE + 1] + SQ2);
      }
      dist[idx] = d;
    }
  }

  for (let y = GRID_SIZE - 1; y >= 0; y--) {
    const row = y * GRID_SIZE;
    for (let x = GRID_SIZE - 1; x >= 0; x--) {
      const idx = row + x;
      let d = dist[idx];
      if (d === 0) continue;
      if (x + 1 < GRID_SIZE) d = Math.min(d, dist[idx + 1] + 1);
      if (y + 1 < GRID_SIZE) {
        d = Math.min(d, dist[idx + GRID_SIZE] + 1);
        if (x > 0) d = Math.min(d, dist[idx + GRID_SIZE - 1] + SQ2);
        if (x + 1 < GRID_SIZE) d = Math.min(d, dist[idx + GRID_SIZE + 1] + SQ2);
      }
      dist[idx] = d;
    }
  }

  // Extract Medial Axis ridges (centers of maximal inscribed disks)
  const skeletonMask = new Uint8Array(TOTAL_BITS);
  const skeleton: MedialAxisPoint[] = [];

  for (let y = 2; y < GRID_SIZE - 2; y++) {
    const row = y * GRID_SIZE;
    for (let x = 2; x < GRID_SIZE - 2; x++) {
      const idx = row + x;
      const r = dist[idx];
      if (r < 2.2 || r >= INF * 0.5) continue;

      const isRidgeH = r >= dist[idx - 1] && r >= dist[idx + 1] && (r > dist[idx - 1] || r > dist[idx + 1]);
      const isRidgeV =
        r >= dist[idx - GRID_SIZE] &&
        r >= dist[idx + GRID_SIZE] &&
        (r > dist[idx - GRID_SIZE] || r > dist[idx + GRID_SIZE]);
      const isRidgeD1 =
        r >= dist[idx - GRID_SIZE - 1] &&
        r >= dist[idx + GRID_SIZE + 1] &&
        (r > dist[idx - GRID_SIZE - 1] || r > dist[idx + GRID_SIZE + 1]);
      const isRidgeD2 =
        r >= dist[idx - GRID_SIZE + 1] &&
        r >= dist[idx + GRID_SIZE - 1] &&
        (r > dist[idx - GRID_SIZE + 1] || r > dist[idx + GRID_SIZE - 1]);

      const ridgeAxes = (isRidgeH ? 1 : 0) + (isRidgeV ? 1 : 0) + (isRidgeD1 ? 1 : 0) + (isRidgeD2 ? 1 : 0);
      if (ridgeAxes >= 2) {
        skeletonMask[idx] = 1;
        skeleton.push({ x, y, radius: r });
      }
    }
  }

  return { skeleton, skeletonMask, fgMask: fg, distanceField: dist };
}

function computeSymmetryAndMorse(
  gray: Uint8Array,
  edges: Uint8Array
): {
  symmetry: SymmetryProfile;
  morsePoints: MorseCriticalPoint[];
  closedRegions: number;
} {
  let diffX = 0;
  let diffY = 0;
  let diffRot = 0;
  const maxDiff = TOTAL_BITS * 255;

  for (let y = 0; y < GRID_SIZE; y++) {
    const row = y * GRID_SIZE;
    const mirrorRow = (GRID_SIZE - 1 - y) * GRID_SIZE;
    for (let x = 0; x < GRID_SIZE; x++) {
      const v = gray[row + x];
      diffX += Math.abs(v - gray[row + (GRID_SIZE - 1 - x)]);
      diffY += Math.abs(v - gray[mirrorRow + x]);
      diffRot += Math.abs(v - gray[mirrorRow + (GRID_SIZE - 1 - x)]);
    }
  }

  const mirrorX = clamp(1 - diffX / (maxDiff * 0.45), 0, 1);
  const mirrorY = clamp(1 - diffY / (maxDiff * 0.45), 0, 1);
  const rotational180 = clamp(1 - diffRot / (maxDiff * 0.45), 0, 1);

  let dominantSymmetry = 'Asymmetric / Freeform';
  if (mirrorX > 0.8 && mirrorY > 0.8) dominantSymmetry = 'Dihedral D2 (Bilateral + Rot)';
  else if (mirrorX > 0.78) dominantSymmetry = 'Bilateral Mirror (Left–Right)';
  else if (mirrorY > 0.78) dominantSymmetry = 'Bilateral Mirror (Top–Bottom)';
  else if (rotational180 > 0.78) dominantSymmetry = 'Central Rotational (180°)';

  // Coarse 8x8 downsampled terrain for robust Morse-Smale peaks & valleys
  const cell = 8;
  const side = GRID_SIZE / cell; // 32
  const terrain = new Float32Array(side * side);
  for (let cy = 0; cy < side; cy++) {
    for (let cx = 0; cx < side; cx++) {
      let sum = 0;
      for (let dy = 0; dy < cell; dy++) {
        const row = (cy * cell + dy) * GRID_SIZE + cx * cell;
        for (let dx = 0; dx < cell; dx++) sum += gray[row + dx];
      }
      terrain[cy * side + cx] = sum / (cell * cell);
    }
  }

  const morsePoints: MorseCriticalPoint[] = [];
  for (let cy = 1; cy < side - 1; cy++) {
    for (let cx = 1; cx < side - 1; cx++) {
      const val = terrain[cy * side + cx];
      let isPeak = true;
      let isValley = true;
      let maxNeighbor = -1;
      let minNeighbor = 256;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nv = terrain[(cy + dy) * side + (cx + dx)];
          if (nv >= val) isPeak = false;
          if (nv <= val) isValley = false;
          if (nv > maxNeighbor) maxNeighbor = nv;
          if (nv < minNeighbor) minNeighbor = nv;
        }
      }
      if (isPeak && val - maxNeighbor >= 4) {
        morsePoints.push({
          x: cx * cell + cell / 2,
          y: cy * cell + cell / 2,
          elevation: Math.round(val),
          kind: 'peak',
        });
      } else if (isValley && minNeighbor - val >= 4) {
        morsePoints.push({
          x: cx * cell + cell / 2,
          y: cy * cell + cell / 2,
          elevation: Math.round(val),
          kind: 'valley',
        });
      }
    }
  }

  // Count non-trivial closed regions bounded by the structural edge mask
  const seen = new Uint8Array(TOTAL_BITS);
  let closedRegions = 0;
  const queue = new Int32Array(TOTAL_BITS);
  for (let i = 0; i < TOTAL_BITS; i++) {
    if (edges[i] === 1 || seen[i] === 1) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = i;
    seen[i] = 1;
    let area = 0;
    while (head < tail) {
      const cur = queue[head++];
      area++;
      const x = cur % GRID_SIZE;
      const y = (cur - x) / GRID_SIZE;
      if (x > 0 && edges[cur - 1] === 0 && seen[cur - 1] === 0) {
        seen[cur - 1] = 1;
        queue[tail++] = cur - 1;
      }
      if (x + 1 < GRID_SIZE && edges[cur + 1] === 0 && seen[cur + 1] === 0) {
        seen[cur + 1] = 1;
        queue[tail++] = cur + 1;
      }
      if (y > 0 && edges[cur - GRID_SIZE] === 0 && seen[cur - GRID_SIZE] === 0) {
        seen[cur - GRID_SIZE] = 1;
        queue[tail++] = cur - GRID_SIZE;
      }
      if (y + 1 < GRID_SIZE && edges[cur + GRID_SIZE] === 0 && seen[cur + GRID_SIZE] === 0) {
        seen[cur + GRID_SIZE] = 1;
        queue[tail++] = cur + GRID_SIZE;
      }
    }
    if (area >= 24) closedRegions++;
  }

  return {
    symmetry: { mirrorX, mirrorY, rotational180, dominantSymmetry },
    morsePoints,
    closedRegions,
  };
}

/**
 * Full pure-geometry image analysis pipeline on any 256x256 grayscale luminance buffer.
 */
export function analyzeImageGeometry(
  grayscale: Uint8Array,
  sensitivity = 0.65
): ImageGeometryAnalysis {
  const t0 = performance.now();
  const edgeMask = extractThinnedEdges(grayscale, sensitivity);
  const halftoneMask = floydSteinbergHalftone(grayscale);
  const { contours, familyCounts, anchors, dominantCurvatureDNA } =
    traceContoursAndCurvature(edgeMask);
  const { junctions, junctionCounts } = detectStructuralJunctions(edgeMask, anchors);
  const { skeleton, skeletonMask, fgMask, distanceField } = computeMedialAxis(grayscale);
  const { symmetry, morsePoints, closedRegions } = computeSymmetryAndMorse(grayscale, edgeMask);

  let edgePixelCount = 0;
  for (let i = 0; i < TOTAL_BITS; i++) edgePixelCount += edgeMask[i];

  // Estimate pure-geometry bitstream budget (anchors: 18b, junctions: 18b, contours: 32b header + 5b/node)
  const contourVertices = contours.reduce((acc, c) => acc + c.points.length, 0);
  const rawRgbBits = TOTAL_BITS * 24;
  const pureGeometryBits = Math.max(
    128,
    64 + anchors.length * 18 + junctions.length * 18 + contours.length * 32 + contourVertices * 5
  );

  return {
    grayscale,
    fgMask,
    distanceField,
    edgeMask,
    halftoneMask,
    skeletonMask,
    contours,
    familyCounts,
    dominantCurvatureDNA,
    anchors,
    junctions,
    junctionCounts,
    skeleton,
    morsePoints,
    closedRegions,
    symmetry,
    edgePixelCount,
    rawRgbBits,
    pureGeometryBits,
    geometryCompressionMultiple: rawRgbBits / pureGeometryBits,
    analyzeMs: Math.max(0.2, performance.now() - t0),
  };
}

/**
 * Evaluates Johan Gielis's Unified Superformula (2003), computing its 2D outline,
 * Cesaro Curvature DNA k(s), Isoperimetric Quotient (4*pi*A / P^2), a 256x256 bitfield raster,
 * and a compact 7x7 structural BitOffset mask ready to forge into Bitform.
 */
export function evaluateSuperformula(
  params: SuperformulaParams,
  samples = 180
): SuperformulaEvaluation {
  const m = clamp(params.m, 0, 16);
  const n1 = Math.max(0.15, params.n1);
  const n2 = Math.max(0.15, params.n2);
  const n3 = Math.max(0.15, params.n3);
  const a = Math.max(0.15, params.a);
  const b = Math.max(0.15, params.b);

  const rawPts: Array<{ x: number; y: number }> = [];
  let maxR = 0.0001;

  for (let i = 0; i < samples; i++) {
    const theta = (i / samples) * Math.PI * 2;
    const t1 = Math.pow(Math.abs(Math.cos((m * theta) / 4) / a), n2);
    const t2 = Math.pow(Math.abs(Math.sin((m * theta) / 4) / b), n3);
    const sum = t1 + t2;
    const r = sum > 1e-9 ? Math.pow(sum, -1 / n1) : 0;
    const clampedR = Number.isFinite(r) ? Math.min(r, 12) : 0;
    if (clampedR > maxR) maxR = clampedR;
    rawPts.push({ x: clampedR * Math.cos(theta), y: clampedR * Math.sin(theta) });
  }

  const radiusPx = 92;
  const cx = 128;
  const cy = 128;
  const points = rawPts.map((p) => ({
    x: cx + (p.x / maxR) * radiusPx,
    y: cy + (p.y / maxR) * radiusPx,
  }));

  // Compute area (shoelace), perimeter, and Cesaro curvature DNA k(s)
  let area2 = 0;
  let perimeter = 0;
  const curvatureDNA: number[] = [];
  let cornerCount = 0;

  for (let i = 0; i < points.length; i++) {
    const pPrev = points[(i - 1 + points.length) % points.length];
    const pCur = points[i];
    const pNext = points[(i + 1) % points.length];

    area2 += pCur.x * pNext.y - pNext.x * pCur.y;
    perimeter += Math.hypot(pNext.x - pCur.x, pNext.y - pCur.y);

    const a1 = Math.atan2(pCur.y - pPrev.y, pCur.x - pPrev.x);
    const a2 = Math.atan2(pNext.y - pCur.y, pNext.x - pCur.x);
    let da = a2 - a1;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    curvatureDNA.push(da);
  }

  for (let i = 0; i < curvatureDNA.length; i++) {
    const prev = Math.abs(curvatureDNA[(i - 1 + curvatureDNA.length) % curvatureDNA.length]);
    const cur = Math.abs(curvatureDNA[i]);
    const next = Math.abs(curvatureDNA[(i + 1) % curvatureDNA.length]);
    if (cur >= 0.22 && cur >= prev && cur > next) {
      cornerCount++;
    }
  }

  const area = Math.abs(area2) * 0.5;
  const isoperimetricQuotient =
    perimeter > 1e-6 ? clamp((4 * Math.PI * area) / (perimeter * perimeter), 0, 1) : 0;

  // Rasterize crisp 1-px boundary onto 256x256 bitfield
  const bitfield256 = new Uint8Array(TOTAL_BITS);
  for (let i = 0; i < points.length; i++) {
    const p0 = points[i];
    const p1 = points[(i + 1) % points.length];
    const steps = Math.max(1, Math.ceil(Math.hypot(p1.x - p0.x, p1.y - p0.y) * 2));
    for (let s = 0; s <= steps; s++) {
      const gx = clamp(Math.round(p0.x + ((p1.x - p0.x) * s) / steps), 0, GRID_SIZE - 1);
      const gy = clamp(Math.round(p0.y + ((p1.y - p0.y) * s) / steps), 0, GRID_SIZE - 1);
      bitfield256[gy * GRID_SIZE + gx] = 1;
    }
  }

  // Sample a balanced 7x7 structural bit-mask (9..12 bits) so any morphed form can be forged & matched in 256x256 noise!
  const forgeMaskSize = 7;
  const targetSamples = 12;
  const uniqueBits = new Map<string, BitOffset>();
  for (let i = 0; i < targetSamples; i++) {
    const idx = Math.floor((i * rawPts.length) / targetSamples);
    const p = rawPts[idx];
    const dx = clamp(Math.round(((p.x / maxR) * 0.5 + 0.5) * (forgeMaskSize - 1)), 0, forgeMaskSize - 1);
    const dy = clamp(Math.round(((p.y / maxR) * 0.5 + 0.5) * (forgeMaskSize - 1)), 0, forgeMaskSize - 1);
    uniqueBits.set(`${dx},${dy}`, { dx, dy });
  }
  // Ensure center anchor if sparse
  if (uniqueBits.size < 8) {
    uniqueBits.set('3,3', { dx: 3, dy: 3 });
  }

  return {
    params: { m, n1, n2, n3, a, b },
    points,
    curvatureDNA,
    isoperimetricQuotient,
    area,
    perimeter,
    cornerCount,
    bitfield256,
    forgeMaskOffsets: Array.from(uniqueBits.values()),
    forgeMaskSize,
  };
}

export const ALL_BONE_GEOMETRIES: readonly BoneGeometryKind[] = [
  'tri-truss',
  'arch-vault',
  'voronoi-foam',
  'helical-rib',
  'space-jump',
];

function marchToCortex(
  fgMask: Uint8Array,
  x0: number,
  y0: number,
  dx: number,
  dy: number,
  maxSteps: number
): { x: number; y: number } {
  let lastX = x0;
  let lastY = y0;
  for (let s = 1; s <= maxSteps; s++) {
    const nx = Math.round(x0 + dx * s);
    const ny = Math.round(y0 + dy * s);
    if (nx < 1 || nx >= GRID_SIZE - 1 || ny < 1 || ny >= GRID_SIZE - 1) break;
    if (fgMask[ny * GRID_SIZE + nx] === 0) break;
    lastX = nx;
    lastY = ny;
  }
  return { x: lastX, y: lastY };
}

function segmentInsideFraction(
  fgMask: Uint8Array,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): number {
  const steps = Math.max(4, Math.ceil(Math.hypot(x1 - x0, y1 - y0)));
  let inside = 0;
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const gx = clamp(Math.round(x0 + (x1 - x0) * t), 0, GRID_SIZE - 1);
    const gy = clamp(Math.round(y0 + (y1 - y0) * t), 0, GRID_SIZE - 1);
    if (fgMask[gy * GRID_SIZE + gx] === 1) inside++;
  }
  return inside / (steps + 1);
}

/**
 * Synthesizes a multi-geometry crisscrossing trabecular bone scaffold inside any
 * foreground silhouette using its Grassfire Medial Axis skeleton & distance field.
 */
export function synthesizeBoneCrisscross(
  analysis: ImageGeometryAnalysis,
  enabledFamilies: ReadonlySet<BoneGeometryKind> | readonly BoneGeometryKind[]
): BoneCrisscrossResult {
  const active =
    enabledFamilies instanceof Set ? enabledFamilies : new Set<BoneGeometryKind>(enabledFamilies);

  const { fgMask, distanceField, skeleton } = analysis;
  const struts: BoneStrut[] = [];
  const countsByFamily: Record<BoneGeometryKind, number> = {
    'tri-truss': 0,
    'arch-vault': 0,
    'voronoi-foam': 0,
    'helical-rib': 0,
    'space-jump': 0,
  };

  let foregroundArea = 0;
  for (let i = 0; i < TOTAL_BITS; i++) foregroundArea += fgMask[i];

  // Start trussMask with the 1-px cortical outer bone wall of fgMask
  const trussMask = new Uint8Array(TOTAL_BITS);
  const strutHits = new Uint8Array(TOTAL_BITS);
  for (let y = 1; y < GRID_SIZE - 1; y++) {
    const row = y * GRID_SIZE;
    for (let x = 1; x < GRID_SIZE - 1; x++) {
      const idx = row + x;
      if (fgMask[idx] === 1) {
        if (
          fgMask[idx - 1] === 0 ||
          fgMask[idx + 1] === 0 ||
          fgMask[idx - GRID_SIZE] === 0 ||
          fgMask[idx + GRID_SIZE] === 0
        ) {
          trussMask[idx] = 1;
        }
      }
    }
  }

  // 1. Sample evenly-spaced spine nodes (~10px apart) and chain them into ordered bone branches
  const sortedSkel = [...skeleton].sort((a, b) => b.radius - a.radius);
  const sampledNodes: MedialAxisPoint[] = [];
  for (const pt of sortedSkel) {
    if (pt.radius < 2.6) continue;
    if (!sampledNodes.some((n) => Math.hypot(n.x - pt.x, n.y - pt.y) < 10)) {
      sampledNodes.push(pt);
    }
    if (sampledNodes.length >= 90) break;
  }

  // Build ordered nearest-neighbor spine chains
  const used = new Uint8Array(sampledNodes.length);
  const chains: MedialAxisPoint[][] = [];
  for (let start = 0; start < sampledNodes.length; start++) {
    if (used[start]) continue;
    const chain: MedialAxisPoint[] = [sampledNodes[start]];
    used[start] = 1;

    // Grow forward
    let growing = true;
    while (growing) {
      growing = false;
      const tail = chain[chain.length - 1];
      let bestIdx = -1;
      let bestDist = 26;
      for (let j = 0; j < sampledNodes.length; j++) {
        if (used[j]) continue;
        const d = Math.hypot(sampledNodes[j].x - tail.x, sampledNodes[j].y - tail.y);
        if (
          d < bestDist &&
          segmentInsideFraction(fgMask, tail.x, tail.y, sampledNodes[j].x, sampledNodes[j].y) >= 0.85
        ) {
          bestDist = d;
          bestIdx = j;
        }
      }
      if (bestIdx >= 0) {
        used[bestIdx] = 1;
        chain.push(sampledNodes[bestIdx]);
        growing = true;
      }
    }

    // Also grow backward from chain[0] so chains don't split awkwardly at the thick center
    growing = true;
    while (growing) {
      growing = false;
      const head = chain[0];
      let bestIdx = -1;
      let bestDist = 26;
      for (let j = 0; j < sampledNodes.length; j++) {
        if (used[j]) continue;
        const d = Math.hypot(sampledNodes[j].x - head.x, sampledNodes[j].y - head.y);
        if (
          d < bestDist &&
          segmentInsideFraction(fgMask, head.x, head.y, sampledNodes[j].x, sampledNodes[j].y) >= 0.85
        ) {
          bestDist = d;
          bestIdx = j;
        }
      }
      if (bestIdx >= 0) {
        used[bestIdx] = 1;
        chain.unshift(sampledNodes[bestIdx]);
        growing = true;
      }
    }

    if (chain.length >= 2) {
      chains.push(chain);
    }
  }

  // Helper to stamp a polyline into trussMask and count cross-intersections cleanly
  const stampPolyline = (pts: ReadonlyArray<{ x: number; y: number }>) => {
    const localVisited = new Set<number>();
    for (let i = 0; i + 1 < pts.length; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(p1.x - p0.x, p1.y - p0.y) * 1.5));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        const gx = clamp(Math.round(p0.x + (p1.x - p0.x) * t), 0, GRID_SIZE - 1);
        const gy = clamp(Math.round(p0.y + (p1.y - p0.y) * t), 0, GRID_SIZE - 1);
        const idx = gy * GRID_SIZE + gx;
        if (fgMask[idx] === 1) {
          trussMask[idx] = 1;
          if (!localVisited.has(idx)) {
            localVisited.add(idx);
            if (strutHits[idx] < 255) strutHits[idx]++;
          }
        }
      }
    }
  };

  const addStrut = (family: BoneGeometryKind, points: Array<{ x: number; y: number }>) => {
    if (points.length < 2) return;
    struts.push({ family, points });
    countsByFamily[family]++;
    stampPolyline(points);
  };

  // Precompute cortical wall anchors (left/right normals) for every node in each chain
  const chainWalls = chains.map((chain) =>
    chain.map((node, idx) => {
      const prev = chain[Math.max(0, idx - 1)];
      const next = chain[Math.min(chain.length - 1, idx + 1)];
      const tx = next.x - prev.x;
      const ty = next.y - prev.y;
      const len = Math.hypot(tx, ty) || 1;
      const nx = -ty / len;
      const ny = tx / len;
      const maxReach = Math.max(6, Math.ceil(node.radius * 1.6));
      const left = marchToCortex(fgMask, node.x, node.y, nx, ny, maxReach);
      const right = marchToCortex(fgMask, node.x, node.y, -nx, -ny, maxReach);
      return { node, nx, ny, left, right };
    })
  );

  // FAMILY 1: Triangular Warren X-Truss (Cross-braced rigid triangles between opposing walls)
  if (active.has('tri-truss')) {
    for (const walls of chainWalls) {
      for (let i = 0; i < walls.length; i++) {
        const cur = walls[i];
        // Cross rib spanning cortical wall to cortical wall
        if (Math.hypot(cur.left.x - cur.right.x, cur.left.y - cur.right.y) >= 6) {
          addStrut('tri-truss', [cur.left, cur.right]);
        }
        if (i + 1 < walls.length) {
          const nxt = walls[i + 1];
          // Criss-crossing X-diagonals forming locked rigid triangles
          if (segmentInsideFraction(fgMask, cur.left.x, cur.left.y, nxt.right.x, nxt.right.y) >= 0.72) {
            addStrut('tri-truss', [cur.left, nxt.right]);
          }
          if (segmentInsideFraction(fgMask, cur.right.x, cur.right.y, nxt.left.x, nxt.left.y) >= 0.72) {
            addStrut('tri-truss', [cur.right, nxt.left]);
          }
        }
      }
    }
  }

  // FAMILY 2: Wolff's Law Parabolic / Hyperbolic Stress Arches
  if (active.has('arch-vault')) {
    for (const walls of chainWalls) {
      for (let i = 0; i + 2 < walls.length; i += 2) {
        const a = walls[i];
        const mid = walls[i + 1];
        const b = walls[i + 2];
        for (const side of [-1, 1] as const) {
          const ctrlX = mid.node.x + mid.nx * side * mid.node.radius * 0.95;
          const ctrlY = mid.node.y + mid.ny * side * mid.node.radius * 0.95;
          const curvePts: Array<{ x: number; y: number }> = [];
          const segs = 10;
          for (let s = 0; s <= segs; s++) {
            const t = s / segs;
            const omt = 1 - t;
            const px = omt * omt * a.node.x + 2 * omt * t * ctrlX + t * t * b.node.x;
            const py = omt * omt * a.node.y + 2 * omt * t * ctrlY + t * t * b.node.y;
            curvePts.push({ x: px, y: py });
          }
          addStrut('arch-vault', curvePts);
        }
      }
    }
  }

  // FAMILY 3: Helical / Fibonacci Double-Helix Torsion Coils along each bone spine
  if (active.has('helical-rib')) {
    for (const walls of chainWalls) {
      if (walls.length < 3) continue;
      for (const phase of [0, Math.PI] as const) {
        const helixPts: Array<{ x: number; y: number }> = [];
        const samplesPerSpan = 5;
        let arcIndex = 0;
        for (let i = 0; i + 1 < walls.length; i++) {
          const w0 = walls[i];
          const w1 = walls[i + 1];
          for (let s = 0; s < samplesPerSpan; s++) {
            const t = s / samplesPerSpan;
            const bx = w0.node.x + (w1.node.x - w0.node.x) * t;
            const by = w0.node.y + (w1.node.y - w0.node.y) * t;
            const nx = w0.nx + (w1.nx - w0.nx) * t;
            const ny = w0.ny + (w1.ny - w0.ny) * t;
            const nLen = Math.hypot(nx, ny) || 1;
            const r = (w0.node.radius + (w1.node.radius - w0.node.radius) * t) * 0.76;
            const wave = Math.sin(arcIndex * 0.62 + phase) * r;
            helixPts.push({ x: bx + (nx / nLen) * wave, y: by + (ny / nLen) * wave });
            arcIndex++;
          }
        }
        addStrut('helical-rib', helixPts);
      }
    }
  }

  // FAMILY 4: Cellular Voronoi / Honeycomb Trabecular Marrow Foam
  if (active.has('voronoi-foam')) {
    // Deterministic staggered marrow pore seeds inside the foreground bone interior
    const seeds: Array<{ x: number; y: number }> = [];
    const spacing = 14;
    for (let row = 0; row * spacing < GRID_SIZE; row++) {
      const y = row * spacing + 7;
      const xOffset = (row % 2) * (spacing * 0.5);
      for (let col = 0; col * spacing + xOffset < GRID_SIZE; col++) {
        const x = Math.round(col * spacing + xOffset + 4);
        if (x < 2 || x >= GRID_SIZE - 2 || y < 2 || y >= GRID_SIZE - 2) continue;
        // Slight organic deterministic jitter so cells look natural like real cancellous bone
        const jx = clamp(x + (((row * 7 + col * 13) % 5) - 2), 2, GRID_SIZE - 3);
        const jy = clamp(y + (((row * 11 + col * 5) % 5) - 2), 2, GRID_SIZE - 3);
        if (distanceField[jy * GRID_SIZE + jx] >= 2.8) {
          seeds.push({ x: jx, y: jy });
        }
      }
    }

    if (seeds.length >= 2) {
      // Assign nearest Voronoi seed ID for foreground pixels
      const owner = new Int16Array(TOTAL_BITS).fill(-1);
      for (let y = 1; y < GRID_SIZE - 1; y++) {
        const rowBase = y * GRID_SIZE;
        for (let x = 1; x < GRID_SIZE - 1; x++) {
          const idx = rowBase + x;
          if (fgMask[idx] !== 1) continue;
          let bestId = -1;
          let bestD2 = 1e9;
          for (let s = 0; s < seeds.length; s++) {
            const dx = x - seeds[s].x;
            const dy = y - seeds[s].y;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD2) {
              bestD2 = d2;
              bestId = s;
            }
          }
          owner[idx] = bestId;
        }
      }

      // Extract Voronoi ridge pixels & group short horizontal/vertical trabecular walls into struts
      const voronoiMask = new Uint8Array(TOTAL_BITS);
      let voronoiCells = 0;
      for (let y = 1; y < GRID_SIZE - 1; y++) {
        const rowBase = y * GRID_SIZE;
        for (let x = 1; x < GRID_SIZE - 1; x++) {
          const idx = rowBase + x;
          const id = owner[idx];
          if (id < 0) continue;
          const rId = owner[idx + 1];
          const bId = owner[idx + GRID_SIZE];
          if ((rId >= 0 && rId !== id) || (bId >= 0 && bId !== id)) {
            voronoiMask[idx] = 1;
            trussMask[idx] = 1;
            if (strutHits[idx] < 255) strutHits[idx]++;
            voronoiCells++;
          }
        }
      }

      // Trace Voronoi ridges into lightweight polyline struts for crisp vector canvas rendering
      const vVisited = new Uint8Array(TOTAL_BITS);
      for (let y = 1; y < GRID_SIZE - 1; y++) {
        for (let x = 1; x < GRID_SIZE - 1; x++) {
          const startIdx = y * GRID_SIZE + x;
          if (voronoiMask[startIdx] !== 1 || vVisited[startIdx] !== 0) continue;
          const pts: Array<{ x: number; y: number }> = [{ x, y }];
          vVisited[startIdx] = 1;
          let cx = x;
          let cy = y;
          while (pts.length < 40) {
            let found = false;
            for (let d = 0; d < 8; d++) {
              const nx = cx + N8_DX[d];
              const ny = cy + N8_DY[d];
              const nIdx = ny * GRID_SIZE + nx;
              if (voronoiMask[nIdx] === 1 && vVisited[nIdx] === 0) {
                vVisited[nIdx] = 1;
                cx = nx;
                cy = ny;
                pts.push({ x: cx, y: cy });
                found = true;
                break;
              }
            }
            if (!found) break;
          }
          if (pts.length >= 3) {
            struts.push({ family: 'voronoi-foam', points: pts });
            countsByFamily['voronoi-foam']++;
          }
        }
      }
      if (voronoiCells > 0 && countsByFamily['voronoi-foam'] === 0) {
        countsByFamily['voronoi-foam'] = 1;
      }
    }
  }

  // FAMILY 5: Non-Local Geodesic Tension Chords bridging thick skeletal hubs (epiphyses)
  if (active.has('space-jump')) {
    const hubs: MedialAxisPoint[] = [];
    for (const pt of sortedSkel) {
      if (pt.radius < 7) continue;
      if (!hubs.some((h) => Math.hypot(h.x - pt.x, h.y - pt.y) < 24)) {
        hubs.push(pt);
      }
      if (hubs.length >= 14) break;
    }

    for (let i = 0; i < hubs.length; i++) {
      for (let j = i + 1; j < hubs.length; j++) {
        const a = hubs[i];
        const b = hubs[j];
        const dist = Math.hypot(b.x - a.x, b.y - a.y);
        if (dist < 26 || dist > 145) continue;
        if (segmentInsideFraction(fgMask, a.x, a.y, b.x, b.y) >= 0.72) {
          addStrut('space-jump', [
            { x: a.x, y: a.y },
            { x: b.x, y: b.y },
          ]);
        }
      }
    }
  }

  // Collect deduplicated crisscross intersection points (where >= 2 struts cross)
  const crossingPoints: Array<{ x: number; y: number }> = [];
  for (let y = 2; y < GRID_SIZE - 2; y++) {
    const row = y * GRID_SIZE;
    for (let x = 2; x < GRID_SIZE - 2; x++) {
      if (strutHits[row + x] >= 2) {
        if (!crossingPoints.some((c) => Math.hypot(c.x - x, c.y - y) < 5)) {
          crossingPoints.push({ x, y });
          if (crossingPoints.length >= 180) break;
        }
      }
    }
    if (crossingPoints.length >= 180) break;
  }

  let trussBitCount = 0;
  let interiorTrussBits = 0;
  for (let i = 0; i < TOTAL_BITS; i++) {
    if (trussMask[i] === 1) {
      trussBitCount++;
      if (fgMask[i] === 1) interiorTrussBits++;
    }
  }

  const solidRatio = foregroundArea > 0 ? clamp(interiorTrussBits / foregroundArea, 0, 1) : 0;
  const porosityPct = (1 - solidRatio) * 100;
  const activeFamilyCount = ALL_BONE_GEOMETRIES.filter((k) => countsByFamily[k] > 0).length;
  const rigidityIndex = clamp(
    Math.round(
      Math.min(45, activeFamilyCount * 9) +
        Math.min(35, crossingPoints.length * 0.45) +
        Math.min(20, (countsByFamily['tri-truss'] + countsByFamily['voronoi-foam']) * 0.3)
    ),
    0,
    100
  );

  return {
    struts,
    countsByFamily,
    crossingPoints,
    trussMask,
    foregroundArea,
    trussBitCount,
    solidRatio,
    porosityPct,
    rigidityIndex,
  };
}

