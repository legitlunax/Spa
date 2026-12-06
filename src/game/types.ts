export type Dimension = '2D' | '3D' | '4D' | '5D' | '6D' | '7D' | 'Mythic' | 'Custom';

export type BuiltInShapeId =
  // 2D Polygons
  | 'triangle'
  | 'square'
  | 'diamond'
  | 'hexagon'
  | 'circle'
  | 'cross'
  // 3D Polyhedra
  | 'cube'
  | 'tetrahedron'
  | 'octahedron'
  | 'prism'
  // 4D Polychora
  | 'tesseract'
  | 'pentachoron'
  | 'hexadecachoron'
  // 5D Polyterons
  | 'penteract'
  | 'hexateron'
  // 6D Polypetons
  | 'hexeract'
  | 'hexacross'
  // 7D Polyzettons
  | 'hepteract'
  | 'octazetton'
  // Mythic / Fantasy & Impossible Geometry
  | 'penrose-tribar'
  | 'klein-portal'
  | 'hyperbolic-eye'
  | 'chrono-spiral'
  | 'phase-rift'
  | 'aether-sigil'
  // Built-in Fibonacci Triangle Augmentations
  | 'fib-tri-3'
  | 'fib-tri-4'
  | 'fib-tri-5';

export type ShapeId = BuiltInShapeId | (string & {});

export type GameState = 'title' | 'playing' | 'paused' | 'gameover';

export type PlayMode = 'sector' | 'sandbox';

export type ToolMode = 'flip' | 'pan';

export type BitPolarity = 1 | 0;

export type FibAngleMode = 'equilateral' | 'golden' | 'right';

export type Chirality = 'cw' | 'ccw';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TriangleFace {
  a: Vec2;
  b: Vec2;
  c: Vec2;
  step: number;
  fibValue: number;
}

export interface CustomFormGeometry {
  kind: 'fibonacci-triangles' | 'polygon';
  /** Normalized coordinates inside [0..width] x [0..height] grid cell units */
  triangles: TriangleFace[];
  /** Optional polyline tracing the Fibonacci augmentation apex progression */
  spiralPath?: Vec2[];
}

export interface GeometricValidation {
  vertexCount: number;
  edgeCount: number;
  faceCount: number;
  eulerCharacteristic: number;
  triangleInequalityValid: boolean;
  isClosed: boolean;
  symmetry: 'Symmetric (Bilateral)' | 'Symmetric (Rotational)' | 'Asymmetric (Chiral)';
  fibonacciRatio: number | null;
  bitCount: number;
  isValid: boolean;
  reason?: string;
}

export interface BitOffset {
  dx: number;
  dy: number;
}

export interface GeometricFormDef {
  id: ShapeId;
  dimension: Dimension;
  name: string;
  mathLabel: string;
  hotkey: string;
  tagline: string;
  color: string;
  fillColor: string;
  accentShadeLight: string;
  accentShadeDark: string;
  width: number;
  height: number;
  /** Relative (dx, dy) coordinates that define the geometric form's structural bits */
  offsets: BitOffset[];
  /** Score awarded per matched instance */
  basePoints: number;
  /** Optional parametric / custom triangulated geometry for canvas & SVG rendering */
  customGeometry?: CustomFormGeometry;
}

export interface ShapeMatch {
  id: string;
  shapeId: ShapeId;
  /** Top-left cell coordinate in the 256x256 bitfield */
  x: number;
  y: number;
  width: number;
  height: number;
  matchedBits: number;
  totalBits: number;
  ratio: number;
  /** True if player synthesized this match via flipping a bit */
  synthesized?: boolean;
  /** Animation timestamp (seconds) when discovered */
  discoveredAt?: number;
}

export interface NearMatchHint {
  shapeId: ShapeId;
  x: number;
  y: number;
  missingBitX: number;
  missingBitY: number;
}

export interface SectorConfig {
  level: number;
  name: string;
  targetTotalForms: number;
  requiredShapes: ShapeId[];
  minPerRequired: number;
  threshold: number;
  bitFlipBudget: number;
}

export interface SectorProgress {
  totalFound: number;
  targetTotal: number;
  shapeCounts: Record<string, number>;
  requiredSatisfied: boolean;
  isComplete: boolean;
  progressFraction: number;
}

export interface RunSnapshot {
  score: number;
  bestScore: number;
  sectorLevel: number;
  sectorName: string;
  totalFormsDrawn: number;
  synthesizedCount: number;
  elapsedSeconds: number;
}

export interface HoverInfo {
  inBounds: boolean;
  bitX: number;
  bitY: number;
  bitValue: 0 | 1;
  matchedShape: ShapeId | null;
}
