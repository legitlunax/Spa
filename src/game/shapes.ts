import { createCustomFormDef, generateFibonacciAugmentedTriangles } from './customForms';
import type { BitOffset, Dimension, GeometricFormDef, SectorConfig, ShapeId } from './types';

function parseMask(rows: string[]): { width: number; height: number; offsets: BitOffset[] } {
  const height = rows.length;
  const width = rows[0].length;
  const offsets: BitOffset[] = [];
  for (let dy = 0; dy < height; dy++) {
    const row = rows[dy];
    for (let dx = 0; dx < row.length; dx++) {
      if (row[dx] === '1') {
        offsets.push({ dx, dy });
      }
    }
  }
  return { width, height, offsets };
}

export const DIMENSIONS: readonly Dimension[] = [
  '2D',
  '3D',
  '4D',
  '5D',
  '6D',
  '7D',
  'Mythic',
  'Custom',
] as const;

export const DIMENSION_LABELS: Record<Dimension, string> = {
  '2D': 'Polygons',
  '3D': 'Polyhedra',
  '4D': 'Polychora',
  '5D': 'Polyterons',
  '6D': 'Polypetons',
  '7D': 'Polyzettons',
  Mythic: 'Fantasy & Impossible',
  Custom: 'Fibonacci & Custom',
};

// --- 2D Polygons ---
const TRIANGLE_MASK = parseMask([
  '..1..',
  '.1.1.',
  '1...1',
  '11111',
]); // 10 bits

const SQUARE_MASK = parseMask([
  '1111',
  '1..1',
  '1..1',
  '1111',
]); // 12 bits

const DIAMOND_MASK = parseMask([
  '...1...',
  '..1.1..',
  '.1...1.',
  '1.....1',
  '.1...1.',
  '..1.1..',
  '...1...',
]); // 12 bits

const HEXAGON_MASK = parseMask([
  '..111..',
  '.1...1.',
  '1.....1',
  '.1...1.',
  '..111..',
]); // 12 bits

const CIRCLE_MASK = parseMask([
  '..11..',
  '.1..1.',
  '1....1',
  '1....1',
  '.1..1.',
  '..11..',
]); // 12 bits

const CROSS_MASK = parseMask([
  '..1..',
  '..1..',
  '11111',
  '..1..',
  '..1..',
]); // 9 bits

// --- 3D Polyhedra ---
const CUBE_MASK = parseMask([
  '..1..',
  '.1.1.',
  '1.1.1',
  '1.1.1',
  '.111.',
  '..1..',
]); // 13 bits

const TETRAHEDRON_MASK = parseMask([
  '..1..',
  '.111.',
  '1.1.1',
  '1...1',
  '.1.1.',
]); // 11 bits

const OCTAHEDRON_MASK = parseMask([
  '...1...',
  '.......',
  '.1.1.1.',
  '1.1.1.1',
  '.1.1.1.',
  '.......',
  '...1...',
]); // 12 bits

const PRISM_MASK = parseMask([
  '.1111.',
  '1.1..1',
  '1..1.1',
  '.1..1.',
]); // 12 bits

// --- 4D Polychora (Schlegel & Coxeter Projections) ---
const TESSERACT_MASK = parseMask([
  '1.....1',
  '.1...1.',
  '..1.1..',
  '.......',
  '..1.1..',
  '.1...1.',
  '1.....1',
]); // 12 bits (nested 4-cube vertices & 4D struts)

const PENTACHORON_MASK = parseMask([
  '...1...',
  '..1.1..',
  '1.....1',
  '..111..',
  '.......',
  '.1...1.',
  '...1...',
]); // 11 bits (4-simplex K5 projection)

const HEXADECACHORON_MASK = parseMask([
  '..1.1..',
  '.......',
  '1.1.1.1',
  '.......',
  '1.1.1.1',
  '.......',
  '..1.1..',
]); // 12 bits (4-orthoplex B4 octagon projection)

// --- 5D Polyterons (B5 & A5 Coxeter Projections) ---
const PENTERACT_MASK = parseMask([
  '...1.1...',
  '.........',
  '.1.....1.',
  '.........',
  '1..1.1..1',
  '.........',
  '.1..1..1.',
  '.........',
  '...1.1...',
]); // 13 bits (5-cube decagonal Petrie projection)

const HEXATERON_MASK = parseMask([
  '..1.1..',
  '.1...1.',
  '.......',
  '1..1..1',
  '.......',
  '.1...1.',
  '..111..',
]); // 12 bits (5-simplex K6 hexagram projection)

// --- 6D Polypetons (B6 Coxeter Dodecagonal Projections) ---
const HEXERACT_MASK = parseMask([
  '...1.1...',
  '.1.....1.',
  '.........',
  '1.......1',
  '....1....',
  '1.......1',
  '.........',
  '.1.....1.',
  '...1.1...',
]); // 13 bits (6-cube 12-gon + central 6D origin)

const HEXACROSS_MASK = parseMask([
  '...1.1...',
  '.1.....1.',
  '.........',
  '1.......1',
  '.........',
  '1.......1',
  '.........',
  '.1.....1.',
  '...1.1...',
]); // 12 bits (6-orthoplex 12-vertex ring)

// --- 7D Polyzettons (B7 14-gon & A7 K8 Projections) ---
const HEPTERACT_MASK = parseMask([
  '....1....',
  '.1.....1.',
  '..1...1..',
  '.........',
  '1.......1',
  '..1.1.1..',
  '.........',
  '.1.....1.',
  '....1....',
]); // 13 bits (7-cube 14-fold concentric projection)

const OCTAZETTON_MASK = parseMask([
  '..1...1..',
  '.........',
  '1.......1',
  '...1.1...',
  '.........',
  '...1.1...',
  '1.......1',
  '.........',
  '..1...1..',
]); // 12 bits (7-simplex K8 complete octagon projection)

// --- Mythic / Fantasy / Impossible Geometry ---
const PENROSE_TRIBAR_MASK = parseMask([
  '...1...',
  '..1.1..',
  '.......',
  '.1.1.1.',
  '.......',
  '1..1..1',
  '.1...1.',
]); // 11 bits (impossible 3-beam triangle with interior tri-junction)

const KLEIN_PORTAL_MASK = parseMask([
  '..1.1..',
  '.1...1.',
  '.....1.',
  '..1.1..',
  '.1...1.',
  '.1.....',
  '..1.1..',
]); // 12 bits (non-orientable self-immersing figure-8 loop)

const HYPERBOLIC_EYE_MASK = parseMask([
  '...1...',
  '.1...1.',
  '..1.1..',
  '1..1..1',
  '..1.1..',
  '.1...1.',
  '...1...',
]); // 13 bits (Poincare disk horizon + inward geodesics + core singularity)

const CHRONO_SPIRAL_MASK = parseMask([
  '..11...',
  '....1..',
  '.1.1.1.',
  '.1.....',
  '..111..',
  '....1..',
  '..1....',
]); // 12 bits (logarithmic phase vortex spiral)

const PHASE_RIFT_MASK = parseMask([
  '..1....',
  '.1.1.1.',
  '1...1..',
  '..1...1',
  '.1.1.1.',
  '....1..',
]); // 12 bits (dual phase-displaced concave astroid shards)

const AETHER_SIGIL_MASK = parseMask([
  '...1...',
  '.1...1.',
  '.......',
  '1.111.1',
  '.......',
  '.1...1.',
  '...1...',
]); // 11 bits (non-Euclidean astrolabe ring + arcane axis core)

export const GEOMETRIC_FORMS: readonly GeometricFormDef[] = [
  // 2D Polygons
  {
    id: 'triangle',
    dimension: '2D',
    name: 'Triangle',
    mathLabel: '2-Simplex',
    hotkey: '1',
    tagline: '10 bits',
    color: '#D94732',
    fillColor: 'rgba(217, 71, 50, 0.22)',
    accentShadeLight: 'rgba(217, 71, 50, 0.14)',
    accentShadeDark: 'rgba(176, 44, 26, 0.34)',
    ...TRIANGLE_MASK,
    basePoints: 25,
  },
  {
    id: 'square',
    dimension: '2D',
    name: 'Square',
    mathLabel: '2-Cube',
    hotkey: '2',
    tagline: '12 bits',
    color: '#128567',
    fillColor: 'rgba(18, 133, 103, 0.22)',
    accentShadeLight: 'rgba(18, 133, 103, 0.14)',
    accentShadeDark: 'rgba(10, 97, 74, 0.34)',
    ...SQUARE_MASK,
    basePoints: 50,
  },
  {
    id: 'diamond',
    dimension: '2D',
    name: 'Diamond',
    mathLabel: '2-Orthoplex',
    hotkey: '3',
    tagline: '12 bits',
    color: '#C77A12',
    fillColor: 'rgba(199, 122, 18, 0.22)',
    accentShadeLight: 'rgba(199, 122, 18, 0.14)',
    accentShadeDark: 'rgba(153, 89, 8, 0.34)',
    ...DIAMOND_MASK,
    basePoints: 55,
  },
  {
    id: 'hexagon',
    dimension: '2D',
    name: 'Hexagon',
    mathLabel: '6-Gon',
    hotkey: '4',
    tagline: '12 bits',
    color: '#7A3EC4',
    fillColor: 'rgba(122, 62, 196, 0.22)',
    accentShadeLight: 'rgba(122, 62, 196, 0.14)',
    accentShadeDark: 'rgba(89, 39, 152, 0.34)',
    ...HEXAGON_MASK,
    basePoints: 55,
  },
  {
    id: 'circle',
    dimension: '2D',
    name: 'Circle',
    mathLabel: '1-Sphere',
    hotkey: '5',
    tagline: '12 bits',
    color: '#0B7FA8',
    fillColor: 'rgba(11, 127, 168, 0.22)',
    accentShadeLight: 'rgba(11, 127, 168, 0.14)',
    accentShadeDark: 'rgba(7, 94, 126, 0.34)',
    ...CIRCLE_MASK,
    basePoints: 55,
  },
  {
    id: 'cross',
    dimension: '2D',
    name: 'Cross',
    mathLabel: '2D Axes',
    hotkey: '6',
    tagline: '9 bits',
    color: '#BA345E',
    fillColor: 'rgba(186, 52, 94, 0.20)',
    accentShadeLight: 'rgba(186, 52, 94, 0.14)',
    accentShadeDark: 'rgba(143, 30, 66, 0.32)',
    ...CROSS_MASK,
    basePoints: 15,
  },

  // 3D Polyhedra
  {
    id: 'cube',
    dimension: '3D',
    name: 'Cube',
    mathLabel: '3-Cube',
    hotkey: '1',
    tagline: '13 bits',
    color: '#295CE0',
    fillColor: 'rgba(41, 92, 224, 0.24)',
    accentShadeLight: 'rgba(99, 145, 250, 0.32)',
    accentShadeDark: 'rgba(26, 62, 168, 0.42)',
    ...CUBE_MASK,
    basePoints: 90,
  },
  {
    id: 'tetrahedron',
    dimension: '3D',
    name: 'Tetrahedron',
    mathLabel: '3-Simplex',
    hotkey: '2',
    tagline: '11 bits',
    color: '#C85524',
    fillColor: 'rgba(200, 85, 36, 0.24)',
    accentShadeLight: 'rgba(235, 125, 72, 0.28)',
    accentShadeDark: 'rgba(155, 58, 18, 0.40)',
    ...TETRAHEDRON_MASK,
    basePoints: 45,
  },
  {
    id: 'octahedron',
    dimension: '3D',
    name: 'Octahedron',
    mathLabel: '3-Orthoplex',
    hotkey: '3',
    tagline: '12 bits',
    color: '#0E7C7B',
    fillColor: 'rgba(14, 124, 123, 0.22)',
    accentShadeLight: 'rgba(45, 175, 172, 0.28)',
    accentShadeDark: 'rgba(8, 86, 86, 0.38)',
    ...OCTAHEDRON_MASK,
    basePoints: 65,
  },
  {
    id: 'prism',
    dimension: '3D',
    name: 'Prism',
    mathLabel: '3D Wedge',
    hotkey: '4',
    tagline: '12 bits',
    color: '#B86B1A',
    fillColor: 'rgba(184, 107, 26, 0.22)',
    accentShadeLight: 'rgba(224, 152, 68, 0.28)',
    accentShadeDark: 'rgba(138, 76, 12, 0.38)',
    ...PRISM_MASK,
    basePoints: 65,
  },

  // 4D Polychora
  {
    id: 'tesseract',
    dimension: '4D',
    name: 'Tesseract',
    mathLabel: '4-Cube',
    hotkey: '1',
    tagline: '12 bits',
    color: '#3742FA',
    fillColor: 'rgba(55, 66, 250, 0.16)',
    accentShadeLight: 'rgba(108, 117, 255, 0.28)',
    accentShadeDark: 'rgba(34, 41, 188, 0.34)',
    ...TESSERACT_MASK,
    basePoints: 85,
  },
  {
    id: 'pentachoron',
    dimension: '4D',
    name: '5-Cell',
    mathLabel: '4-Simplex',
    hotkey: '2',
    tagline: '11 bits',
    color: '#7B2CBF',
    fillColor: 'rgba(123, 44, 191, 0.16)',
    accentShadeLight: 'rgba(157, 78, 221, 0.26)',
    accentShadeDark: 'rgba(90, 24, 154, 0.34)',
    ...PENTACHORON_MASK,
    basePoints: 60,
  },
  {
    id: 'hexadecachoron',
    dimension: '4D',
    name: '16-Cell',
    mathLabel: '4-Orthoplex',
    hotkey: '3',
    tagline: '12 bits',
    color: '#B5179E',
    fillColor: 'rgba(181, 23, 158, 0.16)',
    accentShadeLight: 'rgba(218, 68, 194, 0.26)',
    accentShadeDark: 'rgba(130, 12, 114, 0.34)',
    ...HEXADECACHORON_MASK,
    basePoints: 85,
  },

  // 5D Polyterons
  {
    id: 'penteract',
    dimension: '5D',
    name: 'Penteract',
    mathLabel: '5-Cube',
    hotkey: '1',
    tagline: '13 bits',
    color: '#1D4ED8',
    fillColor: 'rgba(29, 78, 216, 0.14)',
    accentShadeLight: 'rgba(59, 130, 246, 0.26)',
    accentShadeDark: 'rgba(23, 55, 162, 0.34)',
    ...PENTERACT_MASK,
    basePoints: 120,
  },
  {
    id: 'hexateron',
    dimension: '5D',
    name: '5-Simplex',
    mathLabel: 'Hexateron',
    hotkey: '2',
    tagline: '12 bits',
    color: '#047857',
    fillColor: 'rgba(4, 120, 87, 0.15)',
    accentShadeLight: 'rgba(16, 185, 129, 0.24)',
    accentShadeDark: 'rgba(6, 95, 70, 0.34)',
    ...HEXATERON_MASK,
    basePoints: 95,
  },

  // 6D Polypetons
  {
    id: 'hexeract',
    dimension: '6D',
    name: 'Hexeract',
    mathLabel: '6-Cube',
    hotkey: '1',
    tagline: '13 bits',
    color: '#6D28D9',
    fillColor: 'rgba(109, 40, 217, 0.14)',
    accentShadeLight: 'rgba(139, 92, 246, 0.24)',
    accentShadeDark: 'rgba(76, 29, 149, 0.34)',
    ...HEXERACT_MASK,
    basePoints: 140,
  },
  {
    id: 'hexacross',
    dimension: '6D',
    name: '6-Orthoplex',
    mathLabel: 'Hexacross',
    hotkey: '2',
    tagline: '12 bits',
    color: '#9D174D',
    fillColor: 'rgba(157, 23, 77, 0.14)',
    accentShadeLight: 'rgba(219, 39, 119, 0.24)',
    accentShadeDark: 'rgba(131, 24, 67, 0.34)',
    ...HEXACROSS_MASK,
    basePoints: 110,
  },

  // 7D Polyzettons
  {
    id: 'hepteract',
    dimension: '7D',
    name: 'Hepteract',
    mathLabel: '7-Cube',
    hotkey: '1',
    tagline: '13 bits',
    color: '#0E7490',
    fillColor: 'rgba(14, 116, 144, 0.14)',
    accentShadeLight: 'rgba(6, 182, 212, 0.24)',
    accentShadeDark: 'rgba(21, 94, 117, 0.34)',
    ...HEPTERACT_MASK,
    basePoints: 165,
  },
  {
    id: 'octazetton',
    dimension: '7D',
    name: '7-Simplex',
    mathLabel: 'Octazetton',
    hotkey: '2',
    tagline: '12 bits',
    color: '#B45309',
    fillColor: 'rgba(180, 83, 9, 0.14)',
    accentShadeLight: 'rgba(245, 158, 11, 0.24)',
    accentShadeDark: 'rgba(146, 64, 14, 0.34)',
    ...OCTAZETTON_MASK,
    basePoints: 135,
  },

  // Mythic / Fantasy / Impossible Geometry
  {
    id: 'penrose-tribar',
    dimension: 'Mythic',
    name: 'Penrose',
    mathLabel: 'Impossible Loop',
    hotkey: '1',
    tagline: '12 bits',
    color: '#3B3F9E',
    fillColor: 'rgba(59, 63, 158, 0.22)',
    accentShadeLight: 'rgba(116, 121, 224, 0.34)',
    accentShadeDark: 'rgba(34, 38, 118, 0.44)',
    ...PENROSE_TRIBAR_MASK,
    basePoints: 110,
  },
  {
    id: 'klein-portal',
    dimension: 'Mythic',
    name: 'Klein Rift',
    mathLabel: '1-Sided Manifold',
    hotkey: '2',
    tagline: '12 bits',
    color: '#0D7A6E',
    fillColor: 'rgba(13, 122, 110, 0.18)',
    accentShadeLight: 'rgba(42, 173, 158, 0.30)',
    accentShadeDark: 'rgba(8, 84, 75, 0.38)',
    ...KLEIN_PORTAL_MASK,
    basePoints: 115,
  },
  {
    id: 'hyperbolic-eye',
    dimension: 'Mythic',
    name: 'Poincaré Eye',
    mathLabel: 'K < 0 Geodesic',
    hotkey: '3',
    tagline: '13 bits',
    color: '#9E2A6B',
    fillColor: 'rgba(158, 42, 107, 0.16)',
    accentShadeLight: 'rgba(208, 86, 153, 0.26)',
    accentShadeDark: 'rgba(115, 22, 74, 0.38)',
    ...HYPERBOLIC_EYE_MASK,
    basePoints: 145,
  },
  {
    id: 'chrono-spiral',
    dimension: 'Mythic',
    name: 'Chrono-Vortex',
    mathLabel: 'Log Phase Loop',
    hotkey: '4',
    tagline: '12 bits',
    color: '#C96A14',
    fillColor: 'rgba(201, 106, 20, 0.18)',
    accentShadeLight: 'rgba(240, 150, 58, 0.28)',
    accentShadeDark: 'rgba(148, 70, 8, 0.38)',
    ...CHRONO_SPIRAL_MASK,
    basePoints: 115,
  },
  {
    id: 'phase-rift',
    dimension: 'Mythic',
    name: 'Phase-Rift',
    mathLabel: 'Folded Astroid',
    hotkey: '5',
    tagline: '12 bits',
    color: '#6B21A8',
    fillColor: 'rgba(107, 33, 168, 0.18)',
    accentShadeLight: 'rgba(160, 92, 222, 0.28)',
    accentShadeDark: 'rgba(74, 18, 122, 0.38)',
    ...PHASE_RIFT_MASK,
    basePoints: 120,
  },
  {
    id: 'aether-sigil',
    dimension: 'Mythic',
    name: 'Aether Sigil',
    mathLabel: 'Arcane Astrolabe',
    hotkey: '6',
    tagline: '11 bits',
    color: '#0F766E',
    fillColor: 'rgba(15, 118, 110, 0.16)',
    accentShadeLight: 'rgba(45, 178, 168, 0.26)',
    accentShadeDark: 'rgba(10, 82, 76, 0.36)',
    ...AETHER_SIGIL_MASK,
    basePoints: 95,
  },

  // Custom & Fibonacci Triangle Augmentation Presets
  createCustomFormDef({
    id: 'fib-tri-3',
    name: 'Fib-Δ3',
    mathLabel: 'F(1,1,2) · 60°',
    hotkey: '1',
    color: '#C9522B',
    generated: generateFibonacciAugmentedTriangles({
      steps: 3,
      angleMode: 'equilateral',
      chirality: 'cw',
    }),
  }),
  createCustomFormDef({
    id: 'fib-tri-4',
    name: 'Fib-Δ4',
    mathLabel: 'F(1,1,2,3) · 72°',
    hotkey: '2',
    color: '#B87414',
    generated: generateFibonacciAugmentedTriangles({
      steps: 4,
      angleMode: 'golden',
      chirality: 'cw',
    }),
  }),
  createCustomFormDef({
    id: 'fib-tri-5',
    name: 'Fib-Δ5',
    mathLabel: 'F(1..5) · 72°',
    hotkey: '3',
    color: '#8E3B46',
    generated: generateFibonacciAugmentedTriangles({
      steps: 5,
      angleMode: 'golden',
      chirality: 'cw',
    }),
  }),
] as const;

export const FORM_BY_ID: Record<string, GeometricFormDef> = GEOMETRIC_FORMS.reduce(
  (acc, form) => {
    acc[form.id] = form;
    return acc;
  },
  {} as Record<string, GeometricFormDef>
);

export function resolveFormDef(
  id: ShapeId,
  customForms?: Record<string, GeometricFormDef>
): GeometricFormDef | undefined {
  return customForms?.[id] ?? FORM_BY_ID[id];
}

export const FORMS_BY_DIMENSION: Record<Dimension, GeometricFormDef[]> = DIMENSIONS.reduce(
  (acc, dim) => {
    acc[dim] = GEOMETRIC_FORMS.filter((f) => f.dimension === dim);
    return acc;
  },
  {} as Record<Dimension, GeometricFormDef[]>
);

export const SECTORS: readonly SectorConfig[] = [
  {
    level: 1,
    name: 'Planes & Solids (2D–3D)',
    targetTotalForms: 115,
    requiredShapes: ['triangle', 'cube', 'hexagon'],
    minPerRequired: 4,
    threshold: 1.0,
    bitFlipBudget: 14,
  },
  {
    level: 2,
    name: 'Hyperspace (4D–5D)',
    targetTotalForms: 95,
    requiredShapes: ['tesseract', 'pentachoron', 'penteract'],
    minPerRequired: 4,
    threshold: 1.0,
    bitFlipBudget: 18,
  },
  {
    level: 3,
    name: 'Higher Manifolds (6D–7D)',
    targetTotalForms: 80,
    requiredShapes: ['hexeract', 'hepteract', 'octazetton'],
    minPerRequired: 4,
    threshold: 1.0,
    bitFlipBudget: 24,
  },
];

export function getSectorConfig(level: number): SectorConfig {
  const index = Math.max(0, Math.min(level - 1, SECTORS.length - 1));
  if (level <= SECTORS.length) {
    return SECTORS[index];
  }
  const extra = level - SECTORS.length;
  return {
    level,
    name: `Multidimensional ${level}`,
    targetTotalForms: 120 + extra * 30,
    requiredShapes: ['cube', 'tesseract', 'penteract', 'hexeract', 'hepteract'],
    minPerRequired: 4 + extra,
    threshold: 1.0,
    bitFlipBudget: 24 + extra * 4,
  };
}
