/**
 * Real Periodic Table Block DNA & Stoichiometric Reaction Engine
 *
 * Every terrain column in the 84x84 Giant ∞ world carries an 8-element
 * chemical DNA vector made strictly from real, known Periodic Table elements:
 *   [H (1), O (8), C (6), N (7), Si (14), Fe (26), Ca (20), S (16)]
 *
 * Each element concentration (0..1) represents real stoichiometric atom units
 * (0..6 atoms per unit cell), formatted as an explicit DNA atom sequence such as:
 *   2H·1O  -> H₂O  (Liquid Water, ρ = 1.00 g/cm³)
 *   1Si·2O -> SiO₂ (Quartz Crystal, ρ = 2.65 g/cm³)
 *   2Fe·3O -> Fe₂O₃ (Hematite / Iron Oxide, ρ = 5.26 g/cm³)
 *   1Ca·1C·3O -> CaCO₃ (Limestone / Marble, ρ = 2.71 g/cm³)
 *   1Fe·2S -> FeS₂ (Pyrite, ρ = 5.01 g/cm³)
 *   1Ca·1S·4O -> CaSO₄ (Gypsum Crystal, ρ = 2.32 g/cm³)
 *
 * Real physical density (g/cm³) determines Archimedes buoyancy in water
 * (ρ < 1.00 floats; ρ > 1.00 sinks) and weathering resistance under normal physics.
 */

export const ELEMENT_COUNT = 8;

export const EL_H = 0;  // Hydrogen (1)
export const EL_O = 1;  // Oxygen (8)
export const EL_C = 2;  // Carbon (6)
export const EL_N = 3;  // Nitrogen (7)
export const EL_SI = 4; // Silicon (14)
export const EL_FE = 5; // Iron (26)
export const EL_CA = 6; // Calcium (20)
export const EL_S = 7;  // Sulfur (16)

export type ElementIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type ElementSymbol = 'H' | 'O' | 'C' | 'N' | 'Si' | 'Fe' | 'Ca' | 'S';

export interface PeriodicElementDef {
  index: ElementIndex;
  symbol: ElementSymbol;
  atomicNumber: number;
  atomicMass: number; // standard atomic weight (u)
  name: string;
  category: 'nonmetal' | 'metalloid' | 'metal';
  color: string;
  role: string;
}

export const PERIODIC_ELEMENTS: ReadonlyArray<PeriodicElementDef> = [
  {
    index: EL_H,
    symbol: 'H',
    atomicNumber: 1,
    atomicMass: 1.008,
    name: 'Hydrogen',
    category: 'nonmetal',
    color: '#38BDF8',
    role: '2H + 1O forms Water (H₂O); bonds with N & C for life',
  },
  {
    index: EL_O,
    symbol: 'O',
    atomicNumber: 8,
    atomicMass: 15.999,
    name: 'Oxygen',
    category: 'nonmetal',
    color: '#3B82F6',
    role: 'Oxidizes H, Si, Fe, Ca & S into water, quartz, rust & marble',
  },
  {
    index: EL_C,
    symbol: 'C',
    atomicNumber: 6,
    atomicMass: 12.011,
    name: 'Carbon',
    category: 'nonmetal',
    color: '#2E8B57',
    role: 'Backbone of cellulose trees, fertile humus & CaCO₃ marble',
  },
  {
    index: EL_N,
    symbol: 'N',
    atomicNumber: 7,
    atomicMass: 14.007,
    name: 'Nitrogen',
    category: 'nonmetal',
    color: '#6366F1',
    role: 'Nitrogen fixation (NH₃) fertilizes soil & old-growth forests',
  },
  {
    index: EL_SI,
    symbol: 'Si',
    atomicNumber: 14,
    atomicMass: 28.085,
    name: 'Silicon',
    category: 'metalloid',
    color: '#C9A874',
    role: '1Si + 2O crystallizes into hard Quartz (SiO₂) & crust rock',
  },
  {
    index: EL_FE,
    symbol: 'Fe',
    atomicNumber: 26,
    atomicMass: 55.845,
    name: 'Iron',
    category: 'metal',
    color: '#C75632',
    role: '2Fe + 3O forms red Hematite; 1Fe + 2S forms brass Pyrite',
  },
  {
    index: EL_CA,
    symbol: 'Ca',
    atomicNumber: 20,
    atomicMass: 40.078,
    name: 'Calcium',
    category: 'metal',
    color: '#DDD5C4',
    role: 'Forms Limestone/Marble (CaCO₃) & silky Gypsum (CaSO₄)',
  },
  {
    index: EL_S,
    symbol: 'S',
    atomicNumber: 16,
    atomicMass: 32.06,
    name: 'Sulfur',
    category: 'nonmetal',
    color: '#D99B26',
    role: 'Forms Volcanic Brimstone, Pyrite (FeS₂) & Gypsum (CaSO₄)',
  },
];

// Emergent real-world mineral & ecological block IDs (11..18 extend 0..10)
export const BLOCK_QUARTZ = 11;            // SiO₂ — Faceted Quartz Crystal
export const BLOCK_IRON_OXIDE = 12;        // Fe₂O₃ — Red Hematite Canyon Rock
export const BLOCK_MARBLE = 13;            // CaCO₃ — Veined Limestone / Marble
export const BLOCK_SULFUR_ASH = 14;        // S₈·Si — Volcanic Brimstone / Sulfur Rock
export const BLOCK_MINERAL_SPRING = 15;    // H₂O·CaS — Mineral Aquifer Spring Stone
export const BLOCK_GYPSUM = 16;            // CaSO₄ — Pearlescent Gypsum Evaporite Crystal
export const BLOCK_PYRITE = 17;            // FeS₂ — Metallic Brass Pyrite (Fool's Gold)
export const BLOCK_OLD_GROWTH_LEAVES = 18; // CH₂O·N — Dense Nitrogen-Fed Old-Growth Canopy

export type CompoundId =
  | 'water-liquid'
  | 'quartz-crystal'
  | 'iron-oxide'
  | 'marble-stone'
  | 'sulfur-brimstone'
  | 'gypsum-crystal'
  | 'pyrite-ore'
  | 'mineral-aquifer'
  | 'nitrate-soil'
  | 'old-growth-forest';

export interface StoichiometryIngredient {
  element: ElementIndex;
  atoms: number; // Real integer stoichiometric coefficient (e.g. 2 for H₂ in H₂O)
  min: number;   // Minimum column DNA concentration (0..1)
}

export interface ElementReactionDef {
  id: CompoundId;
  dnaSequence: string; // Explicit atom sequence e.g. "2H·1O", "1Si·2O", "2Fe·3O"
  formula: string;     // Standard IUPAC chemical formula e.g. "H₂O", "SiO₂", "Fe₂O₃"
  name: string;
  tier: 'mineral' | 'hydro' | 'bio';
  densityGcm3: number; // Real physical density in g/cm³ (water = 1.00)
  swatch: string;
  ingredients: ReadonlyArray<StoichiometryIngredient>;
  minMoisture?: number;
  resultingBlock?: number; // If set, transmutes surface voxel to this BlockId
  summary: string;
}

/**
 * Single declarative Periodic Reaction Table — 100% real-world chemistry & physics.
 * Ordered from multi-element compounds down to 2-element compounds so richer
 * stoichiometric matches take priority automatically.
 */
export const ELEMENT_REACTIONS: ReadonlyArray<ElementReactionDef> = [
  {
    id: 'mineral-aquifer',
    dnaSequence: '2H·1O·1Ca·1S',
    formula: 'H₂O·CaS',
    name: 'Mineral Aquifer Spring',
    tier: 'hydro',
    densityGcm3: 1.15,
    swatch: '#1DD3B0',
    ingredients: [
      { element: EL_H, atoms: 2, min: 0.36 },
      { element: EL_O, atoms: 1, min: 0.36 },
      { element: EL_CA, atoms: 1, min: 0.36 },
      { element: EL_S, atoms: 1, min: 0.32 },
    ],
    resultingBlock: BLOCK_MINERAL_SPRING,
    summary: 'Pressurized karst spring welling groundwater downhill into rivers',
  },
  {
    id: 'old-growth-forest',
    dnaSequence: '1C·2H·1O·1N',
    formula: 'CH₂O·N',
    name: 'Old-Growth Cellulose',
    tier: 'bio',
    densityGcm3: 0.68,
    swatch: '#2FA668',
    ingredients: [
      { element: EL_C, atoms: 1, min: 0.38 },
      { element: EL_N, atoms: 1, min: 0.36 },
      { element: EL_H, atoms: 2, min: 0.30 },
    ],
    minMoisture: 0.34,
    resultingBlock: BLOCK_OLD_GROWTH_LEAVES,
    summary: 'Photosynthesis + nitrogen fixation growing dense ancient forests (floats)',
  },
  {
    id: 'gypsum-crystal',
    dnaSequence: '1Ca·1S·4O',
    formula: 'CaSO₄',
    name: 'Gypsum Crystal',
    tier: 'mineral',
    densityGcm3: 2.32,
    swatch: '#EAE4F2',
    ingredients: [
      { element: EL_CA, atoms: 1, min: 0.38 },
      { element: EL_S, atoms: 1, min: 0.38 },
      { element: EL_O, atoms: 4, min: 0.36 },
    ],
    resultingBlock: BLOCK_GYPSUM,
    summary: 'Silky calcium sulfate evaporite crystal formed in mineral basins',
  },
  {
    id: 'marble-stone',
    dnaSequence: '1Ca·1C·3O',
    formula: 'CaCO₃',
    name: 'Limestone & Marble',
    tier: 'mineral',
    densityGcm3: 2.71,
    swatch: '#ECE6DA',
    ingredients: [
      { element: EL_CA, atoms: 1, min: 0.40 },
      { element: EL_C, atoms: 1, min: 0.28 },
      { element: EL_O, atoms: 3, min: 0.34 },
    ],
    resultingBlock: BLOCK_MARBLE,
    summary: 'Calcium carbonate sedimentary & metamorphic white cliff rock',
  },
  {
    id: 'pyrite-ore',
    dnaSequence: '1Fe·2S',
    formula: 'FeS₂',
    name: 'Pyrite (Fool’s Gold)',
    tier: 'mineral',
    densityGcm3: 5.01,
    swatch: '#D4AF37',
    ingredients: [
      { element: EL_FE, atoms: 1, min: 0.40 },
      { element: EL_S, atoms: 2, min: 0.40 },
    ],
    resultingBlock: BLOCK_PYRITE,
    summary: 'Dense metallic iron disulfide crystal with cubic brass luster',
  },
  {
    id: 'iron-oxide',
    dnaSequence: '2Fe·3O',
    formula: 'Fe₂O₃',
    name: 'Hematite (Red Iron)',
    tier: 'mineral',
    densityGcm3: 5.26,
    swatch: '#C95A36',
    ingredients: [
      { element: EL_FE, atoms: 2, min: 0.42 },
      { element: EL_O, atoms: 3, min: 0.36 },
    ],
    resultingBlock: BLOCK_IRON_OXIDE,
    summary: 'Oxidized iron rust mineral forming deep red desert canyons',
  },
  {
    id: 'sulfur-brimstone',
    dnaSequence: '2S·1Si',
    formula: 'S₈·Si',
    name: 'Volcanic Brimstone',
    tier: 'mineral',
    densityGcm3: 2.07,
    swatch: '#D49A2A',
    ingredients: [
      { element: EL_S, atoms: 2, min: 0.42 },
      { element: EL_SI, atoms: 1, min: 0.32 },
    ],
    resultingBlock: BLOCK_SULFUR_ASH,
    summary: 'Geothermal sulfur-silicate rock weathering into mineral soil',
  },
  {
    id: 'quartz-crystal',
    dnaSequence: '1Si·2O',
    formula: 'SiO₂',
    name: 'Quartz Crystal',
    tier: 'mineral',
    densityGcm3: 2.65,
    swatch: '#E8DFEB',
    ingredients: [
      { element: EL_SI, atoms: 1, min: 0.48 },
      { element: EL_O, atoms: 2, min: 0.44 },
    ],
    resultingBlock: BLOCK_QUARTZ,
    summary: 'Hard silicon dioxide crystal resistant to rain & river erosion',
  },
  {
    id: 'nitrate-soil',
    dnaSequence: '1N·3H·1O',
    formula: 'NH₃·H₂O',
    name: 'Nitrogen-Rich Loam',
    tier: 'bio',
    densityGcm3: 1.35,
    swatch: '#4C9A47',
    ingredients: [
      { element: EL_N, atoms: 1, min: 0.40 },
      { element: EL_H, atoms: 3, min: 0.30 },
    ],
    minMoisture: 0.28,
    summary: 'Fixed ammonia & nitrates boosting meadow & forest biomass',
  },
  {
    id: 'water-liquid',
    dnaSequence: '2H·1O',
    formula: 'H₂O',
    name: 'Liquid Water',
    tier: 'hydro',
    densityGcm3: 1.0,
    swatch: '#2998D5',
    ingredients: [
      { element: EL_H, atoms: 2, min: 0.46 },
      { element: EL_O, atoms: 1, min: 0.42 },
    ],
    summary: 'Real gravity-driven water pooling in basins & flowing downhill',
  },
];

export interface BlockDnaReading {
  worldX: number;
  worldZ: number;
  blockId: number;
  blockName: string;
  dnaSequence: string; // Live atomic ratio string e.g. "2H·1O" or "1Si·2O"
  densityGcm3: number;
  floatsInWater: boolean;
  dominantCompound: ElementReactionDef | null;
  elements: ReadonlyArray<{
    index: ElementIndex;
    symbol: ElementSymbol;
    atomicNumber: number;
    name: string;
    color: string;
    amount: number; // 0..1
    atomUnits: number; // 0..6 integer stoichiometric units
  }>;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/**
 * Parses a human-written atomic DNA sequence like "2H1O", "2o1h", "1Ca 1C 3O", or "H2O"
 * into a map of ElementIndex -> integer atom count.
 */
export function parseDnaSequence(sequence: string): Map<ElementIndex, number> {
  const counts = new Map<ElementIndex, number>();
  const symbolToIdx = new Map<string, ElementIndex>(
    PERIODIC_ELEMENTS.map((el) => [el.symbol.toLowerCase(), el.index])
  );

  // Supports both prefix-count ("2H1O", "2o1h") and suffix-count ("H2O", "Fe2O3")
  const tokens = sequence.match(/(\d+\s*[a-zA-Z]{1,2})|([A-Z][a-z]?\d*)/g) ?? [];
  for (const raw of tokens) {
    const t = raw.trim();
    const prefix = /^(\d+)\s*([a-zA-Z]{1,2})$/.exec(t);
    if (prefix) {
      const idx = symbolToIdx.get(prefix[2].toLowerCase());
      if (idx !== undefined) {
        counts.set(idx, (counts.get(idx) ?? 0) + Math.max(1, parseInt(prefix[1], 10)));
      }
      continue;
    }
    const suffix = /^([a-zA-Z]{1,2})(\d*)$/.exec(t);
    if (suffix) {
      const idx = symbolToIdx.get(suffix[1].toLowerCase());
      if (idx !== undefined) {
        const num = suffix[2] ? Math.max(1, parseInt(suffix[2], 10)) : 1;
        counts.set(idx, (counts.get(idx) ?? 0) + num);
      }
    }
  }
  return counts;
}

/**
 * Formats a column's live 8-element concentrations into a concise atomic DNA sequence
 * (e.g., "2H·1O·1Si" or the exact stoichiometric sequence of the active compound).
 */
export function formatLiveDnaSequence(
  dna: Float32Array,
  baseOffset: number,
  dominantCompound: ElementReactionDef | null
): string {
  if (dominantCompound) {
    return dominantCompound.dnaSequence;
  }
  const active: Array<{ symbol: ElementSymbol; units: number }> = [];
  for (let i = 0; i < ELEMENT_COUNT; i++) {
    const val = clamp01(dna[baseOffset + i]);
    const units = Math.round(val * 6);
    if (units >= 1) {
      active.push({ symbol: PERIODIC_ELEMENTS[i].symbol, units });
    }
  }
  if (active.length === 0) return '1Si·2O';
  active.sort((a, b) => b.units - a.units);
  const top = active.slice(0, 3);
  return top.map((e) => `${e.units}${e.symbol}`).join('·');
}

/**
 * Returns real physical material density in g/cm³ for normal Archimedes buoyancy & physics.
 * Water = 1.00 g/cm³; materials with ρ < 1.00 float, ρ > 1.00 sink.
 */
export function getBlockDensityGcm3(blockId: number): number {
  switch (blockId) {
    case 1:
      return 1.25; // Living Meadow Turf
    case 2:
      return 1.45; // Rich Loam Soil
    case 3:
      return 2.65; // Silicate Stone (Granite/Quartzite)
    case 4:
      return 1.60; // Silica Sand
    case 5:
      return 2.95; // Deep Basalt
    case 6:
      return 0.65; // Timber Wood (FLOATS!)
    case 7:
      return 0.52; // Forest Canopy Leaves (FLOATS!)
    case 8:
      return 3.20; // Dense Mineral Anchor
    case 9:
      return 0.45; // Alpine Snowpack (FLOATS!)
    case 10:
      return 2.40; // Mossy Stone
    case BLOCK_QUARTZ:
      return 2.65; // SiO₂
    case BLOCK_IRON_OXIDE:
      return 5.26; // Fe₂O₃
    case BLOCK_MARBLE:
      return 2.71; // CaCO₃
    case BLOCK_SULFUR_ASH:
      return 2.07; // S₈·Si
    case BLOCK_MINERAL_SPRING:
      return 1.15; // H₂O·CaS
    case BLOCK_GYPSUM:
      return 2.32; // CaSO₄
    case BLOCK_PYRITE:
      return 5.01; // FeS₂
    case BLOCK_OLD_GROWTH_LEAVES:
      return 0.68; // CH₂O·N (FLOATS!)
    default:
      return 0.0012; // Air
  }
}

/**
 * Evaluates a column's 8-element DNA slice against the declarative Periodic Reaction Table.
 * Returns the highest-priority matching reaction (or null if ordinary baseline terrain).
 */
export function evaluateColumnReaction(
  dna: Float32Array,
  baseOffset: number,
  moisture: number
): ElementReactionDef | null {
  for (let i = 0; i < ELEMENT_REACTIONS.length; i++) {
    const rxn = ELEMENT_REACTIONS[i];
    if (rxn.minMoisture !== undefined && moisture < rxn.minMoisture) continue;
    let matched = true;
    for (let j = 0; j < rxn.ingredients.length; j++) {
      const req = rxn.ingredients[j];
      if (dna[baseOffset + req.element] < req.min) {
        matched = false;
        break;
      }
    }
    if (matched) return rxn;
  }
  return null;
}

/**
 * Initializes realistic Earth-crust geological DNA for a column based on its biome,
 * elevation, and moisture so every block in the world already has true elemental genetics.
 */
export function writeBaselineColumnDna(
  dna: Float32Array,
  baseOffset: number,
  params: {
    elevation: number;
    waterLevel: number;
    moisture: number;
    biomeName: string;
    isBarren: boolean;
  }
): void {
  const { elevation, waterLevel, moisture, biomeName, isBarren } = params;

  // Baseline Earth crust composition (kept below pure-crystal thresholds until enriched)
  let h = moisture * 0.28 + (elevation < waterLevel ? 0.22 : 0.05);
  let o = 0.26 + moisture * 0.10;
  let c = isBarren ? 0.04 : elevation >= waterLevel && elevation <= 10.2 ? 0.16 + moisture * 0.16 : 0.05;
  let n = isBarren ? 0.02 : elevation >= waterLevel && elevation <= 9.8 ? 0.08 + moisture * 0.14 : 0.03;
  let si = elevation >= 9 ? 0.34 : elevation <= waterLevel + 1 ? 0.32 : 0.24;
  let fe = elevation >= 9.5 ? 0.18 : 0.10;
  let ca = 0.10;
  let s = 0.04;

  if (biomeName === 'Basalt Caldera') {
    s = 0.30;
    fe = 0.28;
    si = 0.26;
    c = 0.05;
    n = 0.03;
  } else if (biomeName === 'Limestone Mesas') {
    ca = 0.32;
    c = 0.18;
    o = 0.28;
  } else if (biomeName === 'Chrono Sanctuary') {
    si = 0.32;
    o = 0.30;
    n = 0.18;
    c = 0.20;
  } else if (biomeName === 'Turquoise Atolls') {
    h = 0.34;
    o = 0.32;
    ca = 0.24;
    si = 0.28;
  }

  dna[baseOffset + EL_H] = clamp01(h);
  dna[baseOffset + EL_O] = clamp01(o);
  dna[baseOffset + EL_C] = clamp01(c);
  dna[baseOffset + EL_N] = clamp01(n);
  dna[baseOffset + EL_SI] = clamp01(si);
  dna[baseOffset + EL_FE] = clamp01(fe);
  dna[baseOffset + EL_CA] = clamp01(ca);
  dna[baseOffset + EL_S] = clamp01(s);
}

/**
 * Returns a human-readable material name & chemical formula for any BlockId (0..18).
 */
export function getBlockMaterialName(blockId: number): string {
  switch (blockId) {
    case 1:
      return 'Living Meadow (CH₂O)';
    case 2:
      return 'Rich Loam Soil';
    case 3:
      return 'Silicate Stone (SiO₂)';
    case 4:
      return 'Silica Sand (SiO₂)';
    case 5:
      return 'Deep Basalt (Fe·SiO₂)';
    case 6:
      return 'Timber Wood (C₆H₁₀O₅)';
    case 7:
      return 'Forest Canopy (CH₂O)';
    case 8:
      return 'Dense Mineral Core';
    case 9:
      return 'Alpine Snow (H₂O solid)';
    case 10:
      return 'Mossy Stone';
    case BLOCK_QUARTZ:
      return 'Quartz Crystal (SiO₂)';
    case BLOCK_IRON_OXIDE:
      return 'Hematite Canyon (Fe₂O₃)';
    case BLOCK_MARBLE:
      return 'Limestone / Marble (CaCO₃)';
    case BLOCK_SULFUR_ASH:
      return 'Volcanic Brimstone (S₈·Si)';
    case BLOCK_MINERAL_SPRING:
      return 'Mineral Aquifer (H₂O·CaS)';
    case BLOCK_GYPSUM:
      return 'Gypsum Crystal (CaSO₄)';
    case BLOCK_PYRITE:
      return 'Pyrite Ore (FeS₂)';
    case BLOCK_OLD_GROWTH_LEAVES:
      return 'Old-Growth Canopy (CH₂O·N)';
    default:
      return 'Air (N₂·O₂)';
  }
}

/**
 * Builds a structured DNA reading for inspecting any terrain column in the UI,
 * including live atomic DNA sequence (e.g. "2H·1O"), real density, and buoyancy.
 */
export function readColumnDna(
  dna: Float32Array,
  baseOffset: number,
  worldX: number,
  worldZ: number,
  blockId: number,
  moisture: number
): BlockDnaReading {
  const dominantCompound = evaluateColumnReaction(dna, baseOffset, moisture);
  const densityGcm3 = dominantCompound?.densityGcm3 ?? getBlockDensityGcm3(blockId);
  const elements = PERIODIC_ELEMENTS.map((el) => {
    const amount = clamp01(dna[baseOffset + el.index]);
    return {
      index: el.index,
      symbol: el.symbol,
      atomicNumber: el.atomicNumber,
      name: el.name,
      color: el.color,
      amount,
      atomUnits: Math.round(amount * 6),
    };
  });

  return {
    worldX,
    worldZ,
    blockId,
    blockName: dominantCompound
      ? `${dominantCompound.name} (${dominantCompound.formula})`
      : getBlockMaterialName(blockId),
    dnaSequence: formatLiveDnaSequence(dna, baseOffset, dominantCompound),
    densityGcm3,
    floatsInWater: densityGcm3 < 1.0,
    dominantCompound,
    elements,
  };
}
