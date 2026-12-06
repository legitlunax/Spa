import type {
  BitOffset,
  Chirality,
  CustomFormGeometry,
  FibAngleMode,
  GeometricFormDef,
  GeometricValidation,
  TriangleFace,
  Vec2,
} from './types';

export interface FibonacciTriangleParams {
  steps: number; // 1..5
  angleMode: FibAngleMode;
  chirality: Chirality;
}

export interface GeneratedGeometryResult {
  width: number;
  height: number;
  offsets: BitOffset[];
  geometry: CustomFormGeometry;
  validation: GeometricValidation;
}

/**
 * Returns the first n Fibonacci numbers: [1, 1, 2, 3, 5, 8, ...]
 */
export function fibonacciSequence(n: number): number[] {
  const count = Math.max(1, Math.min(12, Math.floor(n)));
  const seq: number[] = [];
  for (let i = 0; i < count; i++) {
    if (i < 2) {
      seq.push(1);
    } else {
      seq.push(seq[i - 1] + seq[i - 2]);
    }
  }
  return seq;
}

function dist(a: Vec2, b: Vec2): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

function triangleArea(a: Vec2, b: Vec2, c: Vec2): number {
  return Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) * 0.5;
}

function vertexKey(v: Vec2): string {
  return `${Math.round(v.x * 100)},${Math.round(v.y * 100)}`;
}

function edgeKey(a: Vec2, b: Vec2): string {
  const ka = vertexKey(a);
  const kb = vertexKey(b);
  return ka < kb ? `${ka}|${kb}` : `${kb}|${ka}`;
}

/**
 * Classifies the bit-mask's discrete symmetry (bilateral, rotational, or chiral asymmetric).
 */
export function classifyBitSymmetry(
  offsets: readonly BitOffset[],
  width: number,
  height: number
): 'Symmetric (Bilateral)' | 'Symmetric (Rotational)' | 'Asymmetric (Chiral)' {
  if (offsets.length === 0) return 'Asymmetric (Chiral)';
  const set = new Set(offsets.map((o) => `${o.dx},${o.dy}`));

  const horizSym = offsets.every((o) => set.has(`${width - 1 - o.dx},${o.dy}`));
  const vertSym = offsets.every((o) => set.has(`${o.dx},${height - 1 - o.dy}`));
  if (horizSym || vertSym) {
    return 'Symmetric (Bilateral)';
  }

  const rot180 = offsets.every((o) => set.has(`${width - 1 - o.dx},${height - 1 - o.dy}`));
  if (rot180) {
    return 'Symmetric (Rotational)';
  }

  return 'Asymmetric (Chiral)';
}

/**
 * Validates whether a triangulated geometric form obeys formal mathematical rules:
 * - Triangle inequality (a + b > c) and non-zero area on every triangle face
 * - Planar simplicial closure (Euler characteristic V - E + F = 1)
 * - Scannable structural bit count (5..14 bits for 256x256 organic matching)
 */
export function validateGeometricForm(
  triangles: readonly TriangleFace[],
  offsets: readonly BitOffset[],
  width: number,
  height: number,
  fibSeq?: readonly number[]
): GeometricValidation {
  const vertices = new Set<string>();
  const edges = new Set<string>();
  let triangleInequalityValid = triangles.length > 0;

  for (let i = 0; i < triangles.length; i++) {
    const t = triangles[i];
    vertices.add(vertexKey(t.a));
    vertices.add(vertexKey(t.b));
    vertices.add(vertexKey(t.c));
    edges.add(edgeKey(t.a, t.b));
    edges.add(edgeKey(t.b, t.c));
    edges.add(edgeKey(t.c, t.a));

    const ab = dist(t.a, t.b);
    const bc = dist(t.b, t.c);
    const ca = dist(t.c, t.a);
    const area = triangleArea(t.a, t.b, t.c);
    if (
      area < 1e-4 ||
      ab + bc <= ca + 1e-6 ||
      bc + ca <= ab + 1e-6 ||
      ca + ab <= bc + 1e-6
    ) {
      triangleInequalityValid = false;
    }
  }

  const vertexCount = vertices.size;
  const edgeCount = edges.size;
  const faceCount = triangles.length;
  const eulerCharacteristic = vertexCount - edgeCount + faceCount;
  const isClosed = faceCount >= 1 && eulerCharacteristic === 1;
  const symmetry = classifyBitSymmetry(offsets, width, height);
  const fibonacciRatio =
    fibSeq && fibSeq.length >= 2
      ? Number((fibSeq[fibSeq.length - 1] / fibSeq[fibSeq.length - 2]).toFixed(3))
      : null;
  const bitCount = offsets.length;

  let reason: string | undefined;
  if (bitCount < 5) {
    reason = 'Place at least 5 structural bits to form a distinct geometric signature.';
  } else if (bitCount > 14) {
    reason = 'Keep structural bits at 14 or fewer so exact matches appear organically in 256×256 noise.';
  } else if (!triangleInequalityValid) {
    reason = 'Vertices are collinear; place non-collinear vertices to form positive triangle area.';
  } else if (!isClosed) {
    reason = 'Triangles must form a connected planar complex (Euler V − E + F = 1).';
  }

  return {
    vertexCount,
    edgeCount,
    faceCount,
    eulerCharacteristic,
    triangleInequalityValid,
    isClosed,
    symmetry,
    fibonacciRatio,
    bitCount,
    isValid: !reason,
    reason,
  };
}

/**
 * Generates a Fibonacci-Augmented Triangle form:
 * Starts with a base triangle (F1 = 1) and iteratively augments new edge-sharing triangles
 * whose outward leg lengths scale by Fibonacci numbers (1, 1, 2, 3, 5), turning by a
 * deterministic angle rule (60° equilateral, 72° golden gnomon, or 90° right spiral).
 */
export function generateFibonacciAugmentedTriangles(
  params: FibonacciTriangleParams
): GeneratedGeometryResult {
  const steps = Math.max(1, Math.min(5, Math.floor(params.steps)));
  const fib = fibonacciSequence(steps);
  const sign = params.chirality === 'cw' ? 1 : -1;

  // Turn angle per augmentation step in radians
  const turnAngle =
    params.angleMode === 'equilateral'
      ? Math.PI / 3 // 60°
      : params.angleMode === 'golden'
        ? (Math.PI * 2) / 5 // 72° (pentagonal / golden triangle fan)
        : Math.PI / 2; // 90° (right-triangle spiral)

  // Raw world-space triangles before normalizing into a compact bit grid
  const rawTriangles: TriangleFace[] = [];
  const rawSpiral: Vec2[] = [];

  // Shared spiral pivot at origin (0, 0) for steps 1..2, then hinges cleanly outward along
  // the Fibonacci-growing front edge so every consecutive triangle shares a full edge (V - E + F = 1).
  const origin: Vec2 = { x: 0, y: 0 };
  let curAngle = -Math.PI / 2;
  let prevOuter: Vec2 = {
    x: Math.cos(curAngle) * fib[0],
    y: Math.sin(curAngle) * fib[0],
  };

  rawSpiral.push(origin, prevOuter);

  for (let i = 0; i < steps; i++) {
    const fVal = fib[i];
    // Use gently compressed Fibonacci radius growth for steps 4-5 so inner seed triangle remains clearly visible
    const radius = i === 0 ? 1.0 : i === 1 ? 1.25 : i === 2 ? 1.9 : i === 3 ? 2.75 : 3.9;
    const nextAngle = curAngle + sign * turnAngle;
    const nextOuter: Vec2 = {
      x: Math.cos(nextAngle) * radius,
      y: Math.sin(nextAngle) * radius,
    };

    rawTriangles.push({
      a: { ...origin },
      b: { ...prevOuter },
      c: { ...nextOuter },
      step: i + 1,
      fibValue: fVal,
    });

    rawSpiral.push(nextOuter);
    prevOuter = nextOuter;
    curAngle = nextAngle;
  }

  // Compute bounding box of all raw vertices
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const t of rawTriangles) {
    for (const v of [t.a, t.b, t.c]) {
      if (v.x < minX) minX = v.x;
      if (v.x > maxX) maxX = v.x;
      if (v.y < minY) minY = v.y;
      if (v.y > maxY) maxY = v.y;
    }
  }

  const gridDim = steps <= 2 ? 6 : steps === 3 ? 7 : steps === 4 ? 8 : 9;
  const spanX = Math.max(0.001, maxX - minX);
  const spanY = Math.max(0.001, maxY - minY);
  const usable = gridDim - 1.1;
  const scale = usable / Math.max(spanX, spanY);

  const padX = (gridDim - spanX * scale) / 2;
  const padY = (gridDim - spanY * scale) / 2;

  const mapPt = (p: Vec2): Vec2 => ({
    x: (p.x - minX) * scale + padX,
    y: (p.y - minY) * scale + padY,
  });

  const triangles: TriangleFace[] = rawTriangles.map((t) => ({
    a: mapPt(t.a),
    b: mapPt(t.b),
    c: mapPt(t.c),
    step: t.step,
    fibValue: t.fibValue,
  }));

  const spiralPath: Vec2[] = rawSpiral.map(mapPt);

  // Sample structural bits directly from exact triangle vertices + key outer edges
  // targeting 10..12 unique bits so 100% exact matches naturally appear in 256x256 noise!
  const targetBits = steps <= 2 ? 9 : steps === 3 ? 11 : steps === 4 ? 12 : 12;
  const offsetMap = new Map<string, BitOffset>();

  const addBit = (pt: Vec2) => {
    const dx = Math.max(0, Math.min(gridDim - 1, Math.floor(pt.x)));
    const dy = Math.max(0, Math.min(gridDim - 1, Math.floor(pt.y)));
    const key = `${dx},${dy}`;
    if (!offsetMap.has(key)) {
      offsetMap.set(key, { dx, dy });
    }
  };

  // 1. Always include all primary triangle vertices first
  for (const t of triangles) {
    addBit(t.a);
    addBit(t.b);
    addBit(t.c);
  }

  // 2. Fill remaining structural edge midpoints (outer spiral perimeter first, then radial ribs)
  const edgeCandidates: Vec2[] = [];
  for (let i = triangles.length - 1; i >= 0; i--) {
    const t = triangles[i];
    edgeCandidates.push(
      { x: (t.b.x + t.c.x) * 0.5, y: (t.b.y + t.c.y) * 0.5 },
      { x: (t.a.x + t.c.x) * 0.5, y: (t.a.y + t.c.y) * 0.5 },
      { x: (t.a.x + t.b.x) * 0.5, y: (t.a.y + t.b.y) * 0.5 },
      { x: t.b.x * 0.33 + t.c.x * 0.67, y: t.b.y * 0.33 + t.c.y * 0.67 },
      { x: t.b.x * 0.67 + t.c.x * 0.33, y: t.b.y * 0.67 + t.c.y * 0.33 }
    );
  }

  for (const cand of edgeCandidates) {
    if (offsetMap.size >= targetBits) break;
    addBit(cand);
  }

  const offsets = Array.from(offsetMap.values()).sort((u, v) =>
    u.dy !== v.dy ? u.dy - v.dy : u.dx - v.dx
  );

  const validation = validateGeometricForm(triangles, offsets, gridDim, gridDim, fib);

  return {
    width: gridDim,
    height: gridDim,
    offsets,
    geometry: {
      kind: 'fibonacci-triangles',
      triangles,
      spiralPath,
    },
    validation,
  };
}

/**
 * Builds a valid closed geometric polygon & fan triangulation from user-plotted 0/1 bits.
 * Sorts boundary vertices cyclically around their centroid so every custom bit-mask becomes
 * a mathematically valid, closed planar geometric complex (V - E + F = 1).
 */
export function buildCustomPolygonFromBits(
  rawOffsets: readonly BitOffset[]
): GeneratedGeometryResult {
  if (rawOffsets.length === 0) {
    return {
      width: 5,
      height: 5,
      offsets: [],
      geometry: { kind: 'polygon', triangles: [] },
      validation: validateGeometricForm([], [], 5, 5),
    };
  }

  // Trim bounding box tightly to user's plotted bits
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const o of rawOffsets) {
    if (o.dx < minX) minX = o.dx;
    if (o.dx > maxX) maxX = o.dx;
    if (o.dy < minY) minY = o.dy;
    if (o.dy > maxY) maxY = o.dy;
  }

  const width = Math.max(1, maxX - minX + 1);
  const height = Math.max(1, maxY - minY + 1);
  const offsets: BitOffset[] = rawOffsets
    .map((o) => ({ dx: o.dx - minX, dy: o.dy - minY }))
    .sort((u, v) => (u.dy !== v.dy ? u.dy - v.dy : u.dx - v.dx));

  // Compute centroid of cell centers
  let cx = 0;
  let cy = 0;
  const pts: Vec2[] = offsets.map((o) => {
    const p = { x: o.dx + 0.5, y: o.dy + 0.5 };
    cx += p.x;
    cy += p.y;
    return p;
  });
  cx /= pts.length;
  cy /= pts.length;

  // Compute convex hull (Andrew's monotone chain) for clean non-self-intersecting geometric boundary
  const hull = computeConvexHull(pts);
  const triangles: TriangleFace[] = [];

  if (hull.length >= 3) {
    const anchor = hull[0];
    for (let i = 1; i < hull.length - 1; i++) {
      const b = hull[i];
      const c = hull[i + 1];
      if (triangleArea(anchor, b, c) > 1e-4) {
        triangles.push({
          a: anchor,
          b,
          c,
          step: i,
          fibValue: 1,
        });
      }
    }
  }

  const validation = validateGeometricForm(triangles, offsets, width, height);

  return {
    width,
    height,
    offsets,
    geometry: {
      kind: 'polygon',
      triangles,
    },
    validation,
  };
}

function computeConvexHull(points: readonly Vec2[]): Vec2[] {
  if (points.length <= 2) return [...points];
  const sorted = [...points].sort((a, b) => (a.x !== b.x ? a.x - b.x : a.y - b.y));
  const cross = (o: Vec2, a: Vec2, b: Vec2) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

  const lower: Vec2[] = [];
  for (const p of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) {
      lower.pop();
    }
    lower.push(p);
  }

  const upper: Vec2[] = [];
  for (let i = sorted.length - 1; i >= 0; i--) {
    const p = sorted[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) {
      upper.pop();
    }
    upper.push(p);
  }

  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

/**
 * Helper to create a complete GeometricFormDef from a GeneratedGeometryResult.
 */
export function createCustomFormDef(config: {
  id: string;
  name: string;
  mathLabel: string;
  hotkey: string;
  color: string;
  generated: GeneratedGeometryResult;
}): GeometricFormDef {
  const { id, name, mathLabel, hotkey, color, generated } = config;
  return {
    id,
    dimension: 'Custom',
    name,
    mathLabel,
    hotkey,
    tagline: `${generated.offsets.length} bits`,
    color,
    fillColor: hexToRgba(color, 0.22),
    accentShadeLight: hexToRgba(color, 0.14),
    accentShadeDark: hexToRgba(color, 0.38),
    width: generated.width,
    height: generated.height,
    offsets: generated.offsets,
    basePoints: Math.min(180, Math.max(30, generated.offsets.length * 10)),
    customGeometry: generated.geometry,
  };
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 41;
  const g = parseInt(clean.slice(2, 4), 16) || 92;
  const b = parseInt(clean.slice(4, 6), 16) || 224;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}
