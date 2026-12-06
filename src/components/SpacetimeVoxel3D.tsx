import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  Atom,
  Box,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Compass,
  Eye,
  FastForward,
  FlaskConical,
  Grid3X3,
  Hammer,
  Home,
  Move3d,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
} from 'lucide-react';
import {
  ELEMENT_REACTIONS,
  EL_H,
  PERIODIC_ELEMENTS,
  type BlockDnaReading,
  type ElementIndex,
} from '../game/elementDna';
import {
  BLOCK_CHRONO,
  BLOCK_GRASS,
  BLOCK_SAND,
  BLOCK_SNOW,
  BLOCK_STONE,
  VOXEL_WATER_GRID,
  VOXEL_WATER_SURFACE_Y,
  VOXEL_X,
  VOXEL_Z,
  buildVoxelChunkMesh,
  computeVoxelMetrics,
  createSpacetimeVoxelWorld,
  exportVoxelBitfield,
  inspectBlockDnaAt,
  mineVoxelAt,
  placeVoxelAt,
  sampleMacroBiome,
  seedDnaSequenceAt,
  seedElementAt,
  stepSpacetimeVoxelWorld,
  teleportSpacetimeChunk,
  triggerMonsoonRain,
  updateVoxelGravityWarp,
  type BlockId,
  type SpacetimeVoxelMetrics,
  type SpacetimeVoxelWorld,
  type SpacetimeWorldLaw,
} from '../game/spacetimeVoxel';
import { ElementDnaCodex } from './ElementDnaCodex';

interface SpacetimeVoxel3DProps {
  onProjectBitfield: (bits: Uint8Array, label: string, accentColor: string) => void;
  onClose: () => void;
}

type VoxelTool = 'orbit' | 'seed' | 'mine' | 'place' | 'rain';

const LAW_OPTIONS: ReadonlyArray<{ id: SpacetimeWorldLaw; label: string; short: string }> = [
  { id: 'giant-atlas', label: 'Giant World (9× Chunk)', short: 'Giant ∞' },
  { id: 'earth-sim', label: 'Earth Environment', short: 'Earth Sim' },
  { id: 'world-awakening', label: 'Barren → Life', short: 'Barren → Life' },
  { id: 'causal-tectonics', label: 'Tectonic Uplift', short: 'Tectonics' },
  { id: 'phase-vortex', label: 'Vortex Basin', short: 'Vortex' },
];

const PLACE_MATERIALS: ReadonlyArray<{ id: BlockId; label: string; swatch: string }> = [
  { id: BLOCK_GRASS, label: 'Earth', swatch: '#5E8E4B' },
  { id: BLOCK_STONE, label: 'Stone', swatch: '#9E978A' },
  { id: BLOCK_SAND, label: 'Sand', swatch: '#D6BF8E' },
  { id: BLOCK_SNOW, label: 'Snow', swatch: '#EEF4FA' },
  { id: BLOCK_CHRONO, label: 'Chrono Core', swatch: '#4B7BF5' },
];

const HALF_X = VOXEL_X * 0.5;
const HALF_Z = VOXEL_Z * 0.5;

// Reusable scratch objects (zero GC in render/input loop)
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _dummyMat = new THREE.Matrix4();
const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3();
const _dummyColor = new THREE.Color();
const _worldNormal = new THREE.Vector3();
const _debrisAxis = new THREE.Vector3(1, 1, 0).normalize();
const _camForward = new THREE.Vector3();
const _camRight = new THREE.Vector3();

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function formatExplorerClock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

const VOXEL_EARTH_VERTEX_SHADER = `
  attribute float aAo;
  attribute float aBlockId;
  attribute float aFaceDir;
  attribute float aMoisture;

  uniform sampler2D uFieldTex;
  uniform float uTime;
  uniform float uVoxelX;
  uniform float uVoxelZ;
  uniform vec2 uOrigin;

  varying vec3 vWorldPos;
  varying vec3 vGlobalPos;
  varying vec3 vNormal;
  varying vec2 vFaceUv;
  varying float vAo;
  varying float vBlockId;
  varying float vFaceDir;
  varying float vMoisture;
  varying float vDilation;
  varying float vTectonic;

  void main() {
    vFaceUv = uv;
    vNormal = normalize(normal);
    vAo = aAo;
    vBlockId = aBlockId;
    vFaceDir = aFaceDir;
    vMoisture = aMoisture;

    vec2 fieldUv = clamp(vec2(position.x / uVoxelX, position.z / uVoxelZ), vec2(0.005), vec2(0.995));
    vec4 fieldData = texture2D(uFieldTex, fieldUv);
    float tecWave = (fieldData.b * 2.0 - 1.0);
    float dilation = fieldData.a;
    vDilation = dilation;
    vTectonic = tecWave;

    vec3 displaced = position;
    float anchor = smoothstep(0.05, 1.2, position.y);
    displaced.y += tecWave * 0.42 * anchor;

    vec3 globalCoord = vec3(position.x + uOrigin.x, position.y, position.z + uOrigin.y);
    if (abs(aBlockId - 7.0) < 0.2 || abs(aBlockId - 18.0) < 0.2) {
      displaced.x += sin(uTime * 1.8 + globalCoord.z * 0.7 + position.y) * 0.04;
      displaced.z += cos(uTime * 1.5 + globalCoord.x * 0.65) * 0.035;
    }

    vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = worldPos.xyz;
    vGlobalPos = vec3(globalCoord.x, worldPos.y, globalCoord.z);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const VOXEL_EARTH_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uSeason;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uWaterY;
  uniform float uShowField;

  varying vec3 vWorldPos;
  varying vec3 vGlobalPos;
  varying vec3 vNormal;
  varying vec2 vFaceUv;
  varying float vAo;
  varying float vBlockId;
  varying float vFaceDir;
  varying float vMoisture;
  varying float vDilation;
  varying float vTectonic;

  float hash21(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.53);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  float fbm(vec2 p) {
    return vnoise(p) * 0.56 + vnoise(p * 2.13 + vec2(7.1, 3.4)) * 0.29 + vnoise(p * 4.35 - vec2(2.3, 8.7)) * 0.15;
  }

  void main() {
    vec3 N = normalize(vNormal);
    vec3 L = normalize(uSunDir);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 H = normalize(L + V);

    vec2 triUv = abs(N.y) > 0.5 ? vGlobalPos.xz : (abs(N.x) > 0.5 ? vGlobalPos.zy : vGlobalPos.xy);
    float grain = fbm(triUv * 2.3);
    float fineGrain = vnoise(triUv * 10.5);

    vec2 edgeDist = min(vFaceUv, 1.0 - vFaceUv);
    float minEdge = min(edgeDist.x, edgeDist.y);
    float bevelMask = 1.0 - smoothstep(0.0, 0.055, minEdge);
    float bevelShade = mix(1.0, 0.90, bevelMask);

    float gX = fbm(triUv * 2.8 + vec2(0.12, 0.0)) - grain;
    float gY = fbm(triUv * 2.8 + vec2(0.0, 0.12)) - grain;
    N = normalize(N + vec3(gX * 0.28, 0.0, gY * 0.28));

    int id = int(vBlockId + 0.5);
    vec3 albedo = vec3(0.65, 0.62, 0.56);
    float roughness = 0.85;
    vec3 emissive = vec3(0.0);

    float strataCoord = vGlobalPos.y * 1.95 + (1.0 - vDilation) * 2.6 + sin(vGlobalPos.x * 0.22 + vGlobalPos.z * 0.18) * 0.72;
    float strataBand = sin(strataCoord * 3.14159) * 0.5 + 0.5;
    float autumnAmt = smoothstep(0.45, 0.65, uSeason) * (1.0 - smoothstep(0.75, 0.92, uSeason));
    float winterAmt = smoothstep(0.72, 0.88, uSeason);

    if (id == 1) {
      // Moisture-driven grass: golden steppe in rain-shadow -> emerald meadow in fertile valleys
      vec3 drySteppe = vec3(0.56, 0.57, 0.30);
      vec3 lushMeadow = mix(vec3(0.28, 0.48, 0.22), vec3(0.44, 0.62, 0.28), grain * 0.72 + fineGrain * 0.28);
      vec3 meadowTop = mix(drySteppe, lushMeadow, smoothstep(0.22, 0.72, vMoisture));
      meadowTop = mix(meadowTop, vec3(0.52, 0.50, 0.26), autumnAmt * 0.35);
      meadowTop = mix(meadowTop, vec3(0.44, 0.50, 0.42), winterAmt * 0.28);
      vec3 loamSide = mix(vec3(0.38, 0.27, 0.19), vec3(0.51, 0.37, 0.26), grain);
      if (vFaceDir < 0.5) {
        albedo = meadowTop;
        roughness = 0.86;
      } else {
        float turfLip = smoothstep(0.68 + (fineGrain - 0.5) * 0.14, 0.82, vFaceUv.y);
        albedo = mix(loamSide, meadowTop * 0.92, turfLip);
        roughness = 0.90;
      }
    } else if (id == 2) {
      vec3 drySoil = vec3(0.54, 0.41, 0.29);
      vec3 richLoam = vec3(0.32, 0.22, 0.15);
      albedo = mix(drySoil, richLoam, smoothstep(0.2, 0.8, vMoisture)) * (0.86 + grain * 0.26);
      roughness = 0.92;
    } else if (id == 3) {
      vec3 warmLimestone = vec3(0.69, 0.65, 0.58);
      vec3 coolSlate = vec3(0.47, 0.46, 0.45);
      vec3 ochreVein = vec3(0.64, 0.54, 0.42);
      albedo = mix(coolSlate, warmLimestone, strataBand * 0.72 + grain * 0.28);
      albedo = mix(albedo, ochreVein, smoothstep(0.68, 0.92, grain) * 0.38);
      albedo *= (0.90 + fineGrain * 0.16);
      roughness = 0.78;
    } else if (id == 4) {
      float ripple = sin(vGlobalPos.x * 3.8 + vGlobalPos.z * 3.2 + grain * 2.4) * 0.5 + 0.5;
      albedo = mix(vec3(0.74, 0.65, 0.47), vec3(0.86, 0.78, 0.60), ripple * 0.45 + grain * 0.55);
      roughness = 0.84;
    } else if (id == 5) {
      albedo = mix(vec3(0.20, 0.21, 0.24), vec3(0.33, 0.34, 0.37), strataBand * 0.4 + grain * 0.6);
      roughness = 0.68;
    } else if (id == 6) {
      float bark = vnoise(vec2(triUv.x * 11.0, triUv.y * 2.5));
      albedo = mix(vec3(0.31, 0.21, 0.13), vec3(0.45, 0.32, 0.20), bark);
      roughness = 0.88;
    } else if (id == 7) {
      float leafCluster = vnoise(triUv * 8.0 + vec2(vGlobalPos.y * 2.0));
      vec3 summerLeaf = mix(vec3(0.17, 0.38, 0.18), vec3(0.36, 0.58, 0.24), leafCluster * 0.7 + grain * 0.3);
      vec3 autumnLeaf = mix(vec3(0.66, 0.34, 0.14), vec3(0.84, 0.62, 0.20), leafCluster);
      float treeTint = hash21(floor(vGlobalPos.xz * 0.25));
      albedo = mix(summerLeaf, autumnLeaf, autumnAmt * (0.4 + treeTint * 0.6));
      albedo = mix(albedo, vec3(0.24, 0.38, 0.31), winterAmt * 0.45);
      roughness = 0.76;
    } else if (id == 8) {
      vec2 cUv = abs(vFaceUv - 0.5) * 2.0;
      float frame = max(cUv.x, cUv.y);
      float pulse = 0.75 + 0.25 * sin(uTime * 2.8 - length(cUv) * 4.5);
      if (frame > 0.78) {
        albedo = vec3(0.15, 0.17, 0.21);
        roughness = 0.32;
      } else if (frame > 0.66) {
        albedo = vec3(0.76, 0.58, 0.27);
        roughness = 0.24;
      } else {
        float rings = 0.5 + 0.5 * sin(length(cUv) * 14.0 - uTime * 3.4);
        vec3 coreCol = mix(vec3(0.16, 0.42, 0.94), vec3(0.32, 0.86, 0.92), rings);
        albedo = coreCol * 0.55;
        emissive = coreCol * (0.65 + rings * 0.55) * pulse;
        roughness = 0.16;
      }
    } else if (id == 9) {
      // Alpine Snowpack with subtle glacial blue tint & powder sparkle
      float drift = vnoise(vGlobalPos.xz * 2.8);
      albedo = mix(vec3(0.86, 0.91, 0.96), vec3(0.97, 0.98, 1.0), drift * 0.6 + fineGrain * 0.4);
      roughness = 0.54;
    } else if (id == 10) {
      // Block 10: Weathered Mossy Stone (decades of damp atmospheric aging!)
      vec3 stoneCol = mix(vec3(0.45, 0.45, 0.43), vec3(0.64, 0.61, 0.55), strataBand * 0.6 + grain * 0.4);
      vec3 mossCol = mix(vec3(0.22, 0.41, 0.21), vec3(0.36, 0.52, 0.25), fineGrain);
      float mossPatch = smoothstep(0.32, 0.72, grain + (vFaceDir < 0.5 ? 0.25 : 0.0) * vMoisture);
      albedo = mix(stoneCol, mossCol, clamp(mossPatch * 0.82, 0.0, 0.85));
      roughness = 0.84;
    } else if (id == 11) {
      // Block 11: Quartz Crystal (SiO2) — faceted translucent-sheen milky-rose crystal
      float facet = abs(sin((triUv.x + triUv.y) * 9.0 + grain * 2.5));
      albedo = mix(vec3(0.84, 0.82, 0.88), vec3(0.97, 0.94, 0.98), facet * 0.65 + fineGrain * 0.35);
      emissive = vec3(0.08, 0.07, 0.11) * facet;
      roughness = 0.18;
    } else if (id == 12) {
      // Block 12: Red Iron Canyon (Fe2O3) — rich stratified terracotta & hematite ore
      vec3 rustDark = vec3(0.54, 0.22, 0.14);
      vec3 ochreRed = vec3(0.78, 0.36, 0.20);
      albedo = mix(rustDark, ochreRed, strataBand * 0.7 + grain * 0.3);
      albedo += vec3(0.12, 0.06, 0.03) * smoothstep(0.75, 0.96, fineGrain);
      roughness = 0.70;
    } else if (id == 13) {
      // Block 13: Veined Marble / Limestone (CaCO3) — bright ivory stone with mineral veins
      float vein = 1.0 - smoothstep(0.0, 0.18, abs(sin(triUv.x * 3.8 + triUv.y * 2.6 + grain * 4.5)));
      albedo = mix(vec3(0.91, 0.89, 0.84), vec3(0.66, 0.65, 0.62), vein * 0.55);
      roughness = 0.38;
    } else if (id == 14) {
      // Block 14: Volcanic Brimstone (S·Si) — dark volcanic tuff veined with golden sulfur fissures
      float fissure = smoothstep(0.62, 0.88, grain);
      albedo = mix(vec3(0.20, 0.19, 0.20), vec3(0.85, 0.64, 0.14), fissure);
      emissive = vec3(0.42, 0.26, 0.04) * fissure * (0.7 + 0.3 * sin(uTime * 2.0 + vGlobalPos.x));
      roughness = 0.62;
    } else if (id == 15) {
      // Block 15: Mineral Aquifer Spring (H2O·CaS) — wet karst spring stone with flowing mineral sheen
      float ripple = 0.5 + 0.5 * sin(length(vFaceUv - 0.5) * 16.0 - uTime * 3.2);
      vec3 aqua = mix(vec3(0.10, 0.56, 0.58), vec3(0.24, 0.78, 0.74), ripple * 0.55 + grain * 0.45);
      albedo = aqua * 0.85;
      emissive = aqua * (0.16 + ripple * 0.14);
      roughness = 0.14;
    } else if (id == 16) {
      // Block 16: Gypsum Crystal (CaSO4) — silky translucent alabaster-pearl sulfate mineral
      float silk = 0.5 + 0.5 * sin((triUv.x - triUv.y) * 12.0 + grain * 3.0);
      float fres = pow(1.0 - max(dot(N, V), 0.0), 2.4);
      albedo = mix(vec3(0.86, 0.84, 0.90), vec3(0.97, 0.95, 0.98), silk * 0.55 + fres * 0.45);
      emissive = vec3(0.06, 0.06, 0.09) * fres;
      roughness = 0.22;
    } else if (id == 17) {
      // Block 17: Pyrite Ore (FeS2, Fool's Gold) — metallic brass-gold cubic mineral facets
      float cubicFacet = step(0.46, fract(triUv.x * 3.0)) * step(0.46, fract(triUv.y * 3.0));
      vec3 brassDark = vec3(0.62, 0.49, 0.18);
      vec3 brassBright = vec3(0.92, 0.78, 0.34);
      albedo = mix(brassDark, brassBright, 0.45 + cubicFacet * 0.35 + fineGrain * 0.2);
      emissive = vec3(0.08, 0.06, 0.01) * cubicFacet;
      roughness = 0.18;
    } else {
      // Block 18: Old-Growth Cellulose Canopy (CH2O·N) — lush deep emerald & sunlit canopy foliage
      float cluster = vnoise(triUv * 7.5 + vec2(vGlobalPos.y * 2.0));
      float sunlit = smoothstep(0.68, 0.92, fineGrain);
      vec3 deepEmerald = mix(vec3(0.11, 0.44, 0.26), vec3(0.22, 0.62, 0.32), cluster);
      albedo = mix(deepEmerald, vec3(0.58, 0.76, 0.28), sunlit * 0.55);
      roughness = 0.62;
    }

    float heightAboveWater = vWorldPos.y - uWaterY;
    float wetness = 1.0 - smoothstep(-0.08, 0.62, heightAboveWater);
    if (id != 7 && id != 8 && id != 9 && id != 15 && id != 16 && id != 18) {
      albedo *= mix(1.0, 0.62, wetness);
      roughness = mix(roughness, 0.22, wetness);
    }

    float NdotL = max(dot(N, L), 0.0);
    float skyBounce = N.y * 0.5 + 0.5;
    vec3 skyFill = mix(vec3(0.34, 0.32, 0.29), vec3(0.68, 0.79, 0.93), skyBounce);

    vec3 sss = vec3(0.0);
    if (id == 7 || id == 18) {
      float backLit = pow(clamp(dot(V, -L), 0.0, 1.0), 2.0);
      sss = (id == 18 ? vec3(0.18, 0.42, 0.24) : vec3(0.18, 0.30, 0.08)) * (0.3 + backLit * 0.5);
    }

    float specPow = mix(22.0, 128.0, 1.0 - roughness);
    float specAmt = pow(max(dot(N, H), 0.0), specPow) * mix(0.06, 0.55, 1.0 - roughness);
    vec3 specular = uSunColor * specAmt;
    float aoCurve = pow(clamp(vAo, 0.35, 1.0), 1.15);

    vec3 lit = albedo * (skyFill * 0.56 * aoCurve + uSunColor * NdotL * 0.98 * (0.35 + 0.65 * aoCurve))
             + specular * aoCurve
             + sss
             + emissive;

    lit *= bevelShade;

    if (heightAboveWater < 0.0) {
      float subDepth = clamp(-heightAboveWater, 0.0, 4.5);
      float cA = 1.0 - abs(vnoise(vGlobalPos.xz * 0.95 + vec2(uTime * 0.45, -uTime * 0.32)) * 2.0 - 1.0);
      float cB = 1.0 - abs(vnoise(vGlobalPos.xz * 1.45 - vec2(uTime * 0.34, uTime * 0.42)) * 2.0 - 1.0);
      float caustic = pow(clamp(cA * cB, 0.0, 1.0), 1.85);
      vec3 causticLight = vec3(0.86, 1.0, 0.94) * caustic * 1.52 * max(0.32, N.y) * exp(-subDepth * 0.28);
      vec3 absorption = exp(-subDepth * vec3(0.26, 0.09, 0.052));
      lit = (lit + causticLight) * absorption;
    }

    float quakeGlow = smoothstep(0.18, 0.72, abs(vTectonic));
    lit += vec3(0.24, 0.54, 0.95) * quakeGlow * 0.20;

    if (uShowField > 0.5) {
      float dilIso = 1.0 - smoothstep(0.0, 0.065, abs(fract(vDilation * 10.0) - 0.5));
      float moistIso = 1.0 - smoothstep(0.0, 0.055, abs(fract(vMoisture * 8.0) - 0.5));
      vec3 metricCol = mix(vec3(0.22, 0.48, 0.98), vec3(0.16, 0.78, 0.62), moistIso);
      lit = mix(lit, metricCol, clamp(dilIso * 0.45 + moistIso * 0.22, 0.0, 0.62));
    }

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * 0.0046, 2.0));
    lit = mix(lit, vec3(0.867, 0.910, 0.949), clamp(fogFactor, 0.0, 0.76));

    gl_FragColor = vec4(lit, 1.0);
  }
`;

const VOXEL_WATER_VERTEX_SHADER = `
  uniform sampler2D uFieldTex;
  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vHeight;
  varying float vFoam;
  varying float vDilation;

  void main() {
    vUv = uv;
    vec4 data = texture2D(uFieldTex, uv);
    float pdeH = (data.r * 2.0 - 1.0) * 0.34;
    float micro = (sin(uv.x * 48.0 + uTime * 2.1) + cos(uv.y * 44.0 - uTime * 1.8)) * 0.016;

    float totalH = pdeH + micro;
    vHeight = totalH;
    vFoam = data.g;
    vDilation = data.a;

    vec3 displaced = position;
    displaced.y += totalH;
    vec4 worldPos = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = worldPos.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const VOXEL_WATER_FRAGMENT_SHADER = `
  uniform sampler2D uFieldTex;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uShowField;
  uniform vec2 uOrigin;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vHeight;
  varying float vFoam;
  varying float vDilation;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  vec3 sampleSky(vec3 dir) {
    float up = clamp(dir.y, 0.0, 1.0);
    vec3 sky = mix(vec3(0.87, 0.91, 0.95), vec3(0.42, 0.65, 0.88), smoothstep(0.0, 0.36, up));
    sky = mix(sky, vec3(0.20, 0.43, 0.72), smoothstep(0.34, 0.92, up));
    float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
    sky += uSunColor * pow(sunAmt, 14.0) * 0.35;
    sky += uSunColor * smoothstep(0.995, 0.9994, sunAmt) * 1.45;
    return sky;
  }

  void main() {
    float texel = 1.0 / 84.0;
    float hL = (texture2D(uFieldTex, vUv - vec2(texel, 0.0)).r * 2.0 - 1.0) * 0.34;
    float hR = (texture2D(uFieldTex, vUv + vec2(texel, 0.0)).r * 2.0 - 1.0) * 0.34;
    float hD = (texture2D(uFieldTex, vUv - vec2(0.0, texel)).r * 2.0 - 1.0) * 0.34;
    float hU = (texture2D(uFieldTex, vUv + vec2(0.0, texel)).r * 2.0 - 1.0) * 0.34;

    vec3 N = normalize(vec3((hL - hR) * 0.65, 1.0, (hD - hU) * 0.65));

    vec2 globalWater = vUv * 84.0 + uOrigin;
    vec2 uvA = globalWater * 0.72 + vec2(uTime * 0.22, -uTime * 0.15);
    vec2 uvB = globalWater * 1.15 + vec2(-uTime * 0.19, uTime * 0.21);
    float nA = vnoise(uvA);
    float nB = vnoise(uvB);
    float dAx = vnoise(uvA + vec2(0.2, 0.0)) - nA;
    float dAz = vnoise(uvA + vec2(0.0, 0.2)) - nA;
    float dBx = vnoise(uvB + vec2(0.2, 0.0)) - nB;
    float dBz = vnoise(uvB + vec2(0.0, 0.2)) - nB;
    N = normalize(N + vec3((dAx + dBx * 0.6) * 0.36, 0.0, (dAz + dBz * 0.6) * 0.36));

    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    float NdotV = max(dot(N, V), 0.001);
    float NdotL = max(dot(N, L), 0.0);

    vec3 bodyCol = mix(vec3(0.04, 0.36, 0.48), vec3(0.08, 0.58, 0.65), clamp(vHeight * 2.4 + 0.52, 0.0, 1.0));
    float sssBack = pow(clamp(dot(V, -L + N * 0.45), 0.0, 1.0), 3.0);
    bodyCol += vec3(0.09, 0.66, 0.68) * sssBack * 0.48;

    float fresnel = 0.05 + 0.90 * pow(1.0 - NdotV, 4.2);
    vec3 skyReflect = sampleSky(reflect(-V, N));
    float specSharp = pow(max(dot(N, H), 0.0), 260.0) * 3.4;
    float specBroad = pow(max(dot(N, H), 0.0), 34.0) * 0.28;

    vec3 col = mix(bodyCol, skyReflect, fresnel) + uSunColor * (specSharp + specBroad);

    float foamLace = vnoise(globalWater * 1.4 + vec2(uTime * 0.2, -uTime * 0.15));
    float foamMask = smoothstep(0.36, 0.86, vFoam * 0.90 + foamLace * 0.40);
    col = mix(col, vec3(0.95, 0.98, 0.99) * (0.78 + 0.22 * NdotL), clamp(foamMask * 0.64, 0.0, 0.68));

    if (uShowField > 0.5) {
      float dilIso = 1.0 - smoothstep(0.0, 0.07, abs(fract(vDilation * 10.0) - 0.5));
      col = mix(col, vec3(0.28, 0.62, 1.0), dilIso * 0.44);
    }

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * 0.0046, 2.0));
    col = mix(col, vec3(0.867, 0.910, 0.949), clamp(fogFactor, 0.0, 0.76));

    float alpha = clamp(0.46 + fresnel * 0.44 + foamMask * 0.34, 0.46, 0.95);
    gl_FragColor = vec4(col, alpha);
  }
`;

interface VoxelExplorerRig {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  syncRing: THREE.Mesh;
}

/**
 * Composite articulated explorer + subtle relativistic Time-Sync Bubble ring on the ground.
 */
function createVoxelExplorerRig(): VoxelExplorerRig {
  const root = new THREE.Group();
  const body = new THREE.Group();
  body.scale.setScalar(1.55); // Crisp visual readability across the 9x larger 84x84 landscape
  root.add(body);

  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x2c3d52, roughness: 0.76, metalness: 0.04 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x463225, roughness: 0.58, metalness: 0.08 });
  const coatMat = new THREE.MeshStandardMaterial({ color: 0xc65634, roughness: 0.68, metalness: 0.04 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xdca884, roughness: 0.64, metalness: 0.02 });
  const hatMat = new THREE.MeshStandardMaterial({ color: 0xd8bc82, roughness: 0.84, metalness: 0.02 });
  const brassMat = new THREE.MeshStandardMaterial({ color: 0xc49545, roughness: 0.24, metalness: 0.88 });

  const shadow = new THREE.Mesh(
    new THREE.CircleGeometry(0.68, 16),
    new THREE.MeshBasicMaterial({ color: 0x101820, transparent: true, opacity: 0.34, depthWrite: false })
  );
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = 0.03;
  root.add(shadow);

  // Subtle Relativistic Time-Sync Bubble halo showing where explorer time slows environmental centuries
  const syncRing = new THREE.Mesh(
    new THREE.RingGeometry(6.9, 7.45, 48),
    new THREE.MeshBasicMaterial({
      color: 0x2978d4,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  syncRing.rotation.x = -Math.PI / 2;
  syncRing.position.y = 0.14;
  root.add(syncRing);

  const buildLeg = (sx: number): THREE.Group => {
    const hip = new THREE.Group();
    hip.position.set(sx, 0.70, 0);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.56, 0.2), pantsMat);
    leg.position.y = -0.28;
    hip.add(leg);
    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.14, 0.26), bootMat);
    boot.position.set(0, -0.63, 0.03);
    hip.add(boot);
    body.add(hip);
    return hip;
  };
  const leftLeg = buildLeg(-0.12);
  const rightLeg = buildLeg(0.12);

  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.58, 0.28), coatMat);
  torso.position.y = 0.99;
  body.add(torso);

  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.4, 0.18), bootMat);
  pack.position.set(0, 1.0, -0.22);
  body.add(pack);

  const clasp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.08, 0.04), brassMat);
  clasp.position.set(0, 1.04, -0.32);
  body.add(clasp);

  const buildArm = (sx: number): THREE.Group => {
    const sh = new THREE.Group();
    sh.position.set(sx, 1.24, 0);
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.52, 0.18), coatMat);
    arm.position.y = -0.26;
    sh.add(arm);
    body.add(sh);
    return sh;
  };
  const leftArm = buildArm(-0.31);
  const rightArm = buildArm(0.31);

  const head = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.34), skinMat);
  head.position.y = 1.45;
  body.add(head);

  const brim = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, 0.56), hatMat);
  brim.position.y = 1.63;
  body.add(brim);

  const crown = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.16, 0.36), hatMat);
  crown.position.y = 1.72;
  body.add(crown);

  return { root, body, leftLeg, rightLeg, leftArm, rightArm, syncRing };
}

const DEBRIS_COLORS: Record<number, number> = {
  1: 0x5d8442,
  2: 0x7a573d,
  3: 0x9b9588,
  4: 0xd4be8b,
  5: 0x45494e,
  6: 0x6b4b32,
  7: 0x42753b,
  8: 0x4c88f5,
  9: 0xeaf2fa,
  10: 0x5e7652,
  11: 0xe8dfeb,
  12: 0xc95a36,
  13: 0xece6da,
  14: 0xd49a2a,
  15: 0x1dd3b0,
  16: 0x9b6bff,
  17: 0x7dd3fc,
  18: 0x34d399,
};

export const SpacetimeVoxel3D: React.FC<SpacetimeVoxel3DProps> = ({
  onProjectBitfield,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [law, setLaw] = useState<SpacetimeWorldLaw>('giant-atlas');
  const [tool, setTool] = useState<VoxelTool>('orbit');
  const [placeBlock, setPlaceBlock] = useState<BlockId>(BLOCK_CHRONO);
  const [selectedElement, setSelectedElement] = useState<ElementIndex>(EL_H);
  const [codexOpen, setCodexOpen] = useState<boolean>(false);
  const [inspectedDna, setInspectedDna] = useState<BlockDnaReading | null>(null);
  const [yearsPerSec, setYearsPerSec] = useState<number>(14);
  const [gravityWarp, setGravityWarp] = useState<number>(0.78);
  const [roaming, setRoaming] = useState<boolean>(false);
  const [showField, setShowField] = useState<boolean>(false);
  const [running, setRunning] = useState<boolean>(true);
  const [dockExpanded, setDockExpanded] = useState<boolean>(true);
  const [metrics, setMetrics] = useState<SpacetimeVoxelMetrics>({
    tick: 0,
    epoch: 0,
    worldYears: 0,
    explorerSeconds: 0,
    season: 'Spring',
    seasonPhase: 0,
    solidBlocks: 0,
    exposedFaces: 0,
    culledPct: 0,
    chronoCores: 0,
    avgDilation: 1,
    waterCoveragePct: 0,
    greenCoveragePct: 0,
    snowCoveragePct: 0,
    avgMoisturePct: 0,
    treeCount: 0,
    totalEroded: 0,
    totalDeposited: 0,
    activeTectonicEnergy: 0,
    blocksReshaped: 0,
    worldX: HALF_X,
    worldZ: HALF_Z,
    distanceTraveled: 0,
    macroBiome: 'Emerald Riverlands',
    causalEditCount: 0,
    discoveredCount: 0,
    totalCompounds: ELEMENT_REACTIONS.length,
    discoveredCompounds: [],
    reactionCount: 0,
    lastReactionLabel: null,
    explorerSubmersionPct: 0,
    walkingEntropyJK: 0,
  });

  const worldRef = useRef<SpacetimeVoxelWorld>(
    createSpacetimeVoxelWorld({
      law: 'giant-atlas',
      gravityWarp: 0.78,
      yearsPerSecond: 14,
      evolving: true,
      roaming: false,
    })
  );
  const runningRef = useRef<boolean>(running);
  const toolRef = useRef<VoxelTool>(tool);
  const placeBlockRef = useRef<BlockId>(placeBlock);
  const selectedElementRef = useRef<ElementIndex>(selectedElement);
  const showFieldRef = useRef<boolean>(showField);
  const keysRef = useRef<Set<string>>(new Set());
  const rebuildChunkRef = useRef<(() => void) | null>(null);
  const syncFieldTexRef = useRef<(() => void) | null>(null);
  const syncOriginRef = useRef<(() => void) | null>(null);
  const faceCountRef = useRef<number>(0);

  runningRef.current = running;
  toolRef.current = tool;
  placeBlockRef.current = placeBlock;
  selectedElementRef.current = selectedElement;
  showFieldRef.current = showField;

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(320, container.clientWidth);
    const height = Math.max(300, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.98;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.dataset.testid = 'spacetime-voxel-3d-canvas';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdde8f2);
    scene.fog = new THREE.FogExp2(0xdde8f2, 0.0046);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.45;
    pmrem.dispose();

    // Sweeping panoramic camera framing the full 84x18x84 (9x) living continent!
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.4, 440);
    camera.position.set(66, 52, 72);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 4.2, 0);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 20;
    controls.maxDistance = 165;
    controls.maxPolarAngle = Math.PI * 0.46;
    controls.minPolarAngle = 0.12;
    controls.update();

    const hemi = new THREE.HemisphereLight(0xd4e6fb, 0x8b7e6b, 0.64);
    scene.add(hemi);

    const sunDir = new THREE.Vector3(16, 20, 12).normalize();
    const keyLight = new THREE.DirectionalLight(0xfff1d8, 1.42);
    keyLight.position.copy(sunDir).multiplyScalar(75);
    scene.add(keyLight);

    const skyDome = new THREE.Mesh(
      new THREE.SphereGeometry(280, 24, 14),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        vertexShader: `
          varying vec3 vDir;
          void main() {
            vDir = normalize(position);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec3 vDir;
          void main() {
            float h = clamp(vDir.y, 0.0, 1.0);
            vec3 col = mix(vec3(0.89, 0.925, 0.955), vec3(0.48, 0.70, 0.90), smoothstep(0.0, 0.62, h));
            gl_FragColor = vec4(col, 1.0);
          }
        `,
      })
    );
    scene.add(skyDome);

    const horizonSeaMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: sunDir.clone() },
        uSunColor: { value: new THREE.Color(0xfff5e2) },
        uOrigin: { value: new THREE.Vector2(0, 0) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uSunColor;
        uniform vec2 uOrigin;
        varying vec3 vWorldPos;
        void main() {
          if (abs(vWorldPos.x) < 41.95 && abs(vWorldPos.z) < 41.95) discard;
          vec2 gxz = vWorldPos.xz + uOrigin;
          float rip = sin(gxz.x * 0.42 + uTime * 1.0) * cos(gxz.y * 0.38 - uTime * 0.85) * 0.04;
          vec3 N = normalize(vec3(rip, 1.0, rip * 0.8));
          vec3 V = normalize(cameraPosition - vWorldPos);
          vec3 L = normalize(uSunDir);
          float fresnel = 0.08 + 0.86 * pow(1.0 - max(dot(N, V), 0.001), 4.0);
          vec3 body = vec3(0.14, 0.44, 0.54);
          vec3 sky = vec3(0.74, 0.85, 0.93);
          vec3 col = mix(body, sky, fresnel);
          vec3 H = normalize(L + V);
          col += uSunColor * pow(max(dot(N, H), 0.0), 140.0) * 0.55;
          float dist = length(cameraPosition - vWorldPos);
          float fogFactor = 1.0 - exp(-pow(dist * 0.0046, 2.0));
          col = mix(col, vec3(0.867, 0.910, 0.949), clamp(fogFactor, 0.0, 0.92));
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const horizonSea = new THREE.Mesh(new THREE.PlaneGeometry(660, 660), horizonSeaMat);
    horizonSea.rotation.x = -Math.PI / 2;
    horizonSea.position.y = VOXEL_WATER_SURFACE_Y - 0.02;
    scene.add(horizonSea);

    const plinth = new THREE.Mesh(
      new THREE.BoxGeometry(VOXEL_X + 0.8, 1.8, VOXEL_Z + 0.8),
      new THREE.MeshStandardMaterial({ color: 0x2a2d32, roughness: 0.84, metalness: 0.06 })
    );
    plinth.position.set(0, -0.91, 0);
    scene.add(plinth);

    const initWorld = worldRef.current;
    const savedRoam = initWorld.roaming;
    initWorld.roaming = false;
    for (let i = 0; i < 6; i++) {
      stepSpacetimeVoxelWorld(initWorld, 1 / 30);
    }
    initWorld.roaming = savedRoam;

    const fieldTex = new THREE.DataTexture(
      initWorld.fieldRgba,
      VOXEL_WATER_GRID,
      VOXEL_WATER_GRID,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    fieldTex.minFilter = THREE.LinearFilter;
    fieldTex.magFilter = THREE.LinearFilter;
    fieldTex.wrapS = THREE.ClampToEdgeWrapping;
    fieldTex.wrapT = THREE.ClampToEdgeWrapping;
    fieldTex.needsUpdate = true;

    syncFieldTexRef.current = () => {
      fieldTex.image.data = worldRef.current.fieldRgba;
      fieldTex.needsUpdate = true;
    };

    const chunkGroup = new THREE.Group();
    chunkGroup.position.set(-HALF_X, 0, -HALF_Z);
    scene.add(chunkGroup);

    const earthMat = new THREE.ShaderMaterial({
      uniforms: {
        uFieldTex: { value: fieldTex },
        uTime: { value: 0 },
        uSeason: { value: 0 },
        uVoxelX: { value: VOXEL_X },
        uVoxelZ: { value: VOXEL_Z },
        uOrigin: { value: new THREE.Vector2(initWorld.originX, initWorld.originZ) },
        uSunDir: { value: sunDir.clone() },
        uSunColor: { value: new THREE.Color(0xfff5e2) },
        uWaterY: { value: VOXEL_WATER_SURFACE_Y },
        uShowField: { value: showFieldRef.current ? 1.0 : 0.0 },
      },
      vertexShader: VOXEL_EARTH_VERTEX_SHADER,
      fragmentShader: VOXEL_EARTH_FRAGMENT_SHADER,
    });

    const earthMesh = new THREE.Mesh(new THREE.BufferGeometry(), earthMat);
    chunkGroup.add(earthMesh);

    const waterGeo = new THREE.PlaneGeometry(VOXEL_X - 0.08, VOXEL_Z - 0.08, 84, 84);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uFieldTex: { value: fieldTex },
        uTime: { value: 0 },
        uSunDir: { value: sunDir.clone() },
        uSunColor: { value: new THREE.Color(0xfff5e2) },
        uShowField: { value: showFieldRef.current ? 1.0 : 0.0 },
        uOrigin: { value: new THREE.Vector2(initWorld.originX, initWorld.originZ) },
      },
      vertexShader: VOXEL_WATER_VERTEX_SHADER,
      fragmentShader: VOXEL_WATER_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
    });
    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.set(HALF_X, VOXEL_WATER_SURFACE_Y, HALF_Z);
    waterMesh.renderOrder = 3;
    chunkGroup.add(waterMesh);

    syncOriginRef.current = () => {
      const w = worldRef.current;
      earthMat.uniforms.uOrigin.value.set(w.originX, w.originZ);
      waterMat.uniforms.uOrigin.value.set(w.originX, w.originZ);
      horizonSeaMat.uniforms.uOrigin.value.set(w.originX, w.originZ);
    };

    const explorerRig = createVoxelExplorerRig();
    chunkGroup.add(explorerRig.root);

    const cursorGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.04, 1.04, 1.04));
    const cursorMat = new THREE.LineBasicMaterial({ color: 0x181c22 });
    const hoverCursor = new THREE.LineSegments(cursorGeo, cursorMat);
    hoverCursor.visible = false;
    hoverCursor.renderOrder = 6;
    chunkGroup.add(hoverCursor);

    const debrisGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    const debrisMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.82,
      metalness: 0.05,
    });
    const debrisMesh = new THREE.InstancedMesh(debrisGeo, debrisMat, 48);
    debrisMesh.frustumCulled = false;
    for (let i = 0; i < 48; i++) {
      _dummyPos.set(0, -40, 0);
      _dummyScale.set(0.001, 0.001, 0.001);
      _dummyQuat.identity();
      _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
      debrisMesh.setMatrixAt(i, _dummyMat);
      debrisMesh.setColorAt(i, _dummyColor.setHex(0x9b9588));
    }
    debrisMesh.instanceMatrix.needsUpdate = true;
    if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
    chunkGroup.add(debrisMesh);

    const rebuildChunkGeometry = () => {
      const w = worldRef.current;
      const meshData = buildVoxelChunkMesh(w);
      faceCountRef.current = meshData.faceCount;

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(meshData.positions, 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(meshData.normals, 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(meshData.uvs, 2));
      geo.setAttribute('aAo', new THREE.BufferAttribute(meshData.ao, 1));
      geo.setAttribute('aBlockId', new THREE.BufferAttribute(meshData.blockIds, 1));
      geo.setAttribute('aFaceDir', new THREE.BufferAttribute(meshData.faceDirs, 1));
      geo.setAttribute('aMoisture', new THREE.BufferAttribute(meshData.moistureAttr, 1));
      geo.setIndex(new THREE.BufferAttribute(meshData.indices, 1));
      geo.computeBoundingSphere();

      earthMesh.geometry.dispose();
      earthMesh.geometry = geo;
      w.dirtyMesh = false;
    };

    rebuildChunkGeometry();
    rebuildChunkRef.current = rebuildChunkGeometry;
    setMetrics(computeVoxelMetrics(worldRef.current, faceCountRef.current));
    setInspectedDna(
      inspectBlockDnaAt(worldRef.current, worldRef.current.explorer.x, worldRef.current.explorer.z)
    );

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const raycastVoxel = (
      clientX: number,
      clientY: number
    ): { hitVoxel: [number, number, number]; placeVoxel: [number, number, number] } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _ndc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      _raycaster.setFromCamera(_ndc, camera);
      const hits = _raycaster.intersectObject(earthMesh, false);
      const hit = hits[0];
      const hitFace = hit?.face;
      if (!hit || !hitFace) return null;
      _worldNormal.copy(hitFace.normal).round();

      const lx = hit.point.x + HALF_X;
      const ly = hit.point.y;
      const lz = hit.point.z + HALF_Z;

      const hx = Math.floor(lx - _worldNormal.x * 0.08);
      const hy = Math.floor(ly - _worldNormal.y * 0.08);
      const hz = Math.floor(lz - _worldNormal.z * 0.08);

      const px = Math.floor(lx + _worldNormal.x * 0.08);
      const py = Math.floor(ly + _worldNormal.y * 0.08);
      const pz = Math.floor(lz + _worldNormal.z * 0.08);

      return { hitVoxel: [hx, hy, hz], placeVoxel: [px, py, pz] };
    };

    let lastHoverMs = 0;
    const onPointerMove = (e: PointerEvent) => {
      if (toolRef.current === 'orbit') {
        hoverCursor.visible = false;
        return;
      }
      const now = performance.now();
      if (now - lastHoverMs < 40) return;
      lastHoverMs = now;

      const res = raycastVoxel(e.clientX, e.clientY);
      if (!res) {
        hoverCursor.visible = false;
        return;
      }
      const [cx, cy, cz] = toolRef.current === 'place' ? res.placeVoxel : res.hitVoxel;
      hoverCursor.position.set(cx + 0.5, cy + 0.5, cz + 0.5);
      cursorMat.color.setHex(
        toolRef.current === 'mine'
          ? 0xd94732
          : toolRef.current === 'place'
            ? 0x295ce0
            : toolRef.current === 'seed'
              ? 0x8b5cf6
              : 0x128567
      );
      hoverCursor.visible = true;
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      if (toolRef.current === 'orbit') {
        controls.enabled = true;
        return;
      }
      const res = raycastVoxel(e.clientX, e.clientY);
      if (!res) return;
      controls.enabled = false;
      const w = worldRef.current;

      if (toolRef.current === 'seed') {
        const [hx, , hz] = res.hitVoxel;
        const seeded = seedElementAt(w, hx, hz, selectedElementRef.current, 0.65, 6);
        if (w.dirtyMesh) {
          rebuildChunkGeometry();
        }
        syncFieldTexRef.current?.();
        setInspectedDna(seeded.reading);
        setMetrics(computeVoxelMetrics(w, faceCountRef.current));
      } else if (toolRef.current === 'mine') {
        const [hx, hy, hz] = res.hitVoxel;
        if (mineVoxelAt(w, hx, hy, hz)) {
          rebuildChunkGeometry();
          syncFieldTexRef.current?.();
          setMetrics(computeVoxelMetrics(w, faceCountRef.current));
        }
      } else if (toolRef.current === 'place') {
        const [px, py, pz] = res.placeVoxel;
        if (placeVoxelAt(w, px, py, pz, placeBlockRef.current)) {
          rebuildChunkGeometry();
          syncFieldTexRef.current?.();
          setMetrics(computeVoxelMetrics(w, faceCountRef.current));
        }
      } else if (toolRef.current === 'rain') {
        const [hx, , hz] = res.hitVoxel;
        triggerMonsoonRain(w, hx + 0.5, hz + 0.5, 1.35);
        syncFieldTexRef.current?.();
      }
    };

    const onPointerUp = () => {
      controls.enabled = toolRef.current === 'orbit';
    };

    const MOVE_KEYS = new Set([
      'KeyW',
      'KeyA',
      'KeyS',
      'KeyD',
      'ArrowUp',
      'ArrowDown',
      'ArrowLeft',
      'ArrowRight',
    ]);

    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (MOVE_KEYS.has(e.code)) {
        if (e.code.startsWith('Arrow')) e.preventDefault();
        keysRef.current.add(e.code);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);

    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(300, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    let disposed = false;
    let frameId = 0;
    let lastTimeMs = performance.now();
    let frameCounter = 0;

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      if (!sync) {
        frameId = window.setTimeout(cb, 85);
        return;
      }
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 6);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 6);
    }

    const syncDynamicActors = (w: SpacetimeVoxelWorld) => {
      const ex = w.explorer;
      explorerRig.root.position.set(ex.x, ex.y, ex.z);
      explorerRig.root.rotation.y = ex.yaw;
      const s = Math.sin(ex.stridePhase);
      explorerRig.leftLeg.rotation.x = s * 0.55;
      explorerRig.rightLeg.rotation.x = -s * 0.55;
      explorerRig.leftArm.rotation.x = -s * 0.42;
      explorerRig.rightArm.rotation.x = s * 0.42;
      explorerRig.body.position.y = Math.abs(Math.cos(ex.stridePhase)) * 0.06;
      explorerRig.syncRing.visible = w.gravityWarp > 0.05;

      for (let i = 0; i < 48; i++) {
        const d = w.debris[i];
        if (!d) {
          _dummyPos.set(0, -40, 0);
          _dummyScale.set(0.001, 0.001, 0.001);
          _dummyQuat.identity();
        } else {
          const sc = Math.max(0.25, 1 - d.life / d.maxLife);
          _dummyPos.set(d.x, d.y, d.z);
          _dummyScale.setScalar(sc);
          _dummyQuat.setFromAxisAngle(_debrisAxis, d.life * 8.0);
          debrisMesh.setColorAt(i, _dummyColor.setHex(DEBRIS_COLORS[d.blockId] ?? 0x9b9588));
        }
        _dummyMat.compose(_dummyPos, _dummyQuat, _dummyScale);
        debrisMesh.setMatrixAt(i, _dummyMat);
      }
      debrisMesh.instanceMatrix.needsUpdate = true;
      if (debrisMesh.instanceColor) debrisMesh.instanceColor.needsUpdate = true;
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTimeMs) * 0.001));
      lastTimeMs = now;

      const w = worldRef.current;

      let moveX = 0;
      let moveZ = 0;
      const keys = keysRef.current;
      if (keys.size > 0) {
        const fwd =
          (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) -
          (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
        const side =
          (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) -
          (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0);
        if (fwd !== 0 || side !== 0) {
          camera.getWorldDirection(_camForward);
          _camForward.y = 0;
          if (_camForward.lengthSq() > 0.0001) _camForward.normalize();
          else _camForward.set(0, 0, -1);
          _camRight.set(-_camForward.z, 0, _camForward.x);
          moveX = _camForward.x * fwd + _camRight.x * side;
          moveZ = _camForward.z * fwd + _camRight.z * side;
        }
      }

      if (runningRef.current || moveX !== 0 || moveZ !== 0) {
        const substeps = isSoftwareGl ? 3 : 1;
        for (let s = 0; s < substeps; s++) {
          stepSpacetimeVoxelWorld(w, 1 / 28, moveX, moveZ);
        }
        syncFieldTexRef.current?.();
      }
      if (w.dirtyMesh) {
        rebuildChunkGeometry();
      }
      syncDynamicActors(w);

      const seasonPhase = (((w.worldYears % 40) + 40) % 40) / 40;
      earthMat.uniforms.uTime.value += dt;
      earthMat.uniforms.uSeason.value = seasonPhase;
      earthMat.uniforms.uShowField.value = showFieldRef.current ? 1.0 : 0.0;
      earthMat.uniforms.uOrigin.value.set(w.originX, w.originZ);
      waterMat.uniforms.uTime.value += dt;
      waterMat.uniforms.uShowField.value = showFieldRef.current ? 1.0 : 0.0;
      waterMat.uniforms.uOrigin.value.set(w.originX, w.originZ);
      horizonSeaMat.uniforms.uTime.value += dt;
      horizonSeaMat.uniforms.uOrigin.value.set(w.originX, w.originZ);

      controls.enabled = toolRef.current === 'orbit';
      controls.update();
      renderer.render(scene, camera);

      frameCounter++;
      if (frameCounter % 6 === 0) {
        setMetrics(computeVoxelMetrics(w, faceCountRef.current));
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      controls.dispose();
      fieldTex.dispose();
      envRT.dispose();
      scene.traverse((obj) => {
        if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const handleLawChange = (nextLaw: SpacetimeWorldLaw) => {
    setLaw(nextLaw);
    const nextRoam = false;
    setRoaming(nextRoam);
    const nextWorld = createSpacetimeVoxelWorld({
      law: nextLaw,
      gravityWarp,
      yearsPerSecond: yearsPerSec,
      evolving: true,
      roaming: false,
    });
    for (let i = 0; i < 6; i++) stepSpacetimeVoxelWorld(nextWorld, 1 / 30);
    nextWorld.roaming = nextRoam;
    worldRef.current = nextWorld;
    syncOriginRef.current?.();
    syncFieldTexRef.current?.();
    rebuildChunkRef.current?.();
    setInspectedDna(inspectBlockDnaAt(nextWorld, nextWorld.explorer.x, nextWorld.explorer.z));
    setMetrics(computeVoxelMetrics(nextWorld, faceCountRef.current));
  };

  const handleInfuseAtExplorer = () => {
    const w = worldRef.current;
    const seeded = seedElementAt(
      w,
      Math.round(w.explorer.x),
      Math.round(w.explorer.z),
      selectedElement,
      0.68,
      7
    );
    if (w.dirtyMesh) {
      rebuildChunkRef.current?.();
    }
    syncFieldTexRef.current?.();
    setInspectedDna(seeded.reading);
    setMetrics(computeVoxelMetrics(w, faceCountRef.current));
  };

  const handleSynthesizeSequence = (sequence: string) => {
    const w = worldRef.current;
    const seeded = seedDnaSequenceAt(
      w,
      Math.round(w.explorer.x),
      Math.round(w.explorer.z),
      sequence,
      7
    );
    if (w.dirtyMesh) {
      rebuildChunkRef.current?.();
    }
    syncFieldTexRef.current?.();
    setInspectedDna(seeded.reading);
    setMetrics(computeVoxelMetrics(w, faceCountRef.current));
  };

  const handleToggleRoam = () => {
    setRoaming((prev) => {
      const next = !prev;
      worldRef.current.roaming = next;
      return next;
    });
  };

  const handleJumpFar = () => {
    const w = worldRef.current;
    const currentBiome = sampleMacroBiome(w.originX + HALF_X, w.originZ + HALF_Z).name;
    let targetX = w.originX + 180;
    let targetZ = w.originZ - 140;
    for (let step = 1; step <= 24; step++) {
      const cx = w.originX + step * 86 + 110;
      const cz = w.originZ - step * 68 - 55;
      if (sampleMacroBiome(cx + HALF_X, cz + HALF_Z).name !== currentBiome) {
        targetX = cx;
        targetZ = cz;
        break;
      }
    }
    teleportSpacetimeChunk(w, targetX, targetZ);
    syncOriginRef.current?.();
    syncFieldTexRef.current?.();
    rebuildChunkRef.current?.();
    setInspectedDna(inspectBlockDnaAt(w, w.explorer.x, w.explorer.z));
    setMetrics(computeVoxelMetrics(w, faceCountRef.current));
  };

  const handleReturnHome = () => {
    const w = worldRef.current;
    teleportSpacetimeChunk(w, 0, 0);
    syncOriginRef.current?.();
    syncFieldTexRef.current?.();
    rebuildChunkRef.current?.();
    setInspectedDna(inspectBlockDnaAt(w, w.explorer.x, w.explorer.z));
    setMetrics(computeVoxelMetrics(w, faceCountRef.current));
  };

  const activeElementDef = PERIODIC_ELEMENTS[selectedElement];

  return (
    <div className="relative w-full h-[calc(97dvh-96px)] sm:h-[76vh] min-h-[460px] sm:min-h-[600px] max-h-[820px] bg-[#DDE8F2] overflow-hidden select-none">
      {/* Dedicated WebGL Mount */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {/* Top-Left Environmental, Block DNA & Relativistic Dual-Clock Badge */}
      <div
        className="absolute top-2 left-2 right-2 sm:right-auto sm:top-3 sm:left-3 z-10 pointer-events-none flex items-center gap-2 sm:gap-2.5 px-2.5 py-1 sm:px-3 sm:py-1.5 rounded-lg border border-[#D5CFC2] bg-[rgba(247,245,240,0.94)] text-[#181C22] shadow-xs"
        data-testid="voxel-spec-badge"
      >
        <Box className="w-4 h-4 text-[#128567] shrink-0" />
        <div className="flex flex-col leading-tight min-w-0">
          <span className="text-[11px] sm:text-xs font-bold tracking-tight truncate">
            Year {Math.floor(metrics.worldYears).toLocaleString()} ({metrics.season}) · Explorer{' '}
            {formatExplorerClock(metrics.explorerSeconds)} · {metrics.macroBiome}
            <span className="hidden sm:inline"> (84×84 · 9×)</span>
          </span>
          <span className="text-[9px] sm:text-[10px] font-mono text-[#5B574E] tabular-nums truncate">
            DNA {metrics.discoveredCount}/{metrics.totalCompounds}
            {metrics.lastReactionLabel ? ` · ${metrics.lastReactionLabel}` : ''} ·{' '}
            {metrics.treeCount} trees
            {metrics.explorerSubmersionPct > 0
              ? ` · Sub ${metrics.explorerSubmersionPct}% · ΔS ${metrics.walkingEntropyJK.toFixed(1)} J/K`
              : ` · ${Math.round(metrics.greenCoveragePct)}% green`}
          </span>
        </div>
      </div>

      {/* Collapsible Floating Block DNA & Periodic Reaction Codex */}
      {codexOpen && (
        <ElementDnaCodex
          discovered={metrics.discoveredCompounds}
          inspectedDna={inspectedDna}
          onSynthesizeSequence={handleSynthesizeSequence}
          onClose={() => setCodexOpen(false)}
        />
      )}

      {/* Collapsible Unified 2-Row Bottom Control Dock */}
      <div
        className={`absolute bottom-2 sm:bottom-3 left-1/2 -translate-x-1/2 z-10 flex-col items-center w-[min(1080px,97%)] pointer-events-none ${
          codexOpen ? 'hidden sm:flex' : 'flex'
        }`}
      >
        <button
          type="button"
          data-testid="voxel-dock-toggle"
          onClick={() => setDockExpanded((v) => !v)}
          className="pointer-events-auto flex items-center gap-1 px-2.5 py-1 sm:py-0.5 text-[10px] font-semibold text-[#3F3C36] bg-[rgba(247,245,240,0.94)] hover:bg-[#FFFFFF] border border-b-0 border-[#D5CFC2] rounded-t-md cursor-pointer transition-colors"
        >
          {dockExpanded ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
          <span>{dockExpanded ? 'Hide Controls' : 'Show Controls'}</span>
        </button>

        {dockExpanded && (
          <div className="pointer-events-auto w-full bg-[rgba(247,245,240,0.96)] border border-[#D5CFC2] rounded-xl shadow-lg px-2 py-1.5 sm:px-3 sm:py-1.5 flex flex-col gap-1.5 max-h-[38vh] overflow-y-auto sm:max-h-none sm:overflow-visible">
            {/* Row 1: 5 World Modes + Travel Controls + Interactive Tools + DNA Codex */}
            <div className="flex items-center justify-between gap-1.5 flex-wrap">
              <div
                className="flex items-center gap-1 flex-wrap max-w-full"
                role="group"
                aria-label="Environmental simulation world mode"
              >
                {LAW_OPTIONS.map((opt) => {
                  const active = law === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`voxel-law-${opt.id}`}
                      aria-pressed={active}
                      onClick={() => handleLawChange(opt.id)}
                      className={`px-2 py-1 sm:py-0.5 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                        active
                          ? 'bg-[#181C22] text-[#F7F5F0] border-[#181C22]'
                          : 'bg-[#EFECE4] text-[#4E4A42] border-[#D5CFC2] hover:bg-[#E4E0D5]'
                      }`}
                    >
                      {opt.short}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1 flex-wrap max-w-full" role="group" aria-label="World travel controls">
                <button
                  type="button"
                  data-testid="voxel-roam-toggle"
                  aria-pressed={roaming}
                  onClick={handleToggleRoam}
                  title="Auto-stream the Giant World (or steer explorer with WASD / Arrows)"
                  className={`flex items-center gap-1 px-2 py-1 sm:py-0.5 text-[11px] font-semibold rounded-md border cursor-pointer transition-colors ${
                    roaming
                      ? 'bg-[#128567] text-[#F7F5F0] border-[#128567]'
                      : 'bg-[#EFECE4] text-[#4E4A42] border-[#D5CFC2] hover:bg-[#E4E0D5]'
                  }`}
                >
                  <Compass className="w-3 h-3" />
                  <span>Roam</span>
                </button>
                <button
                  type="button"
                  data-testid="voxel-jump-btn"
                  onClick={handleJumpFar}
                  title="Jump to a distant biome inside the same 84×84 chunk"
                  className="flex items-center gap-1 px-2 py-1 sm:py-0.5 text-[11px] font-semibold text-[#181C22] bg-[#FFFFFF] hover:bg-[#EFECE4] border border-[#C8C1B2] rounded-md cursor-pointer transition-colors"
                >
                  <FastForward className="w-3 h-3 text-[#295CE0]" />
                  <span>Jump</span>
                </button>
                <button
                  type="button"
                  data-testid="voxel-home-btn"
                  onClick={handleReturnHome}
                  title="Return to origin (0, 0)"
                  className="flex items-center gap-1 px-2 py-1 sm:py-0.5 text-[11px] font-semibold text-[#181C22] bg-[#FFFFFF] hover:bg-[#EFECE4] border border-[#C8C1B2] rounded-md cursor-pointer transition-colors"
                >
                  <Home className="w-3 h-3 text-[#128567]" />
                  <span>Home</span>
                </button>
              </div>

              <div className="flex items-center gap-1 flex-wrap max-w-full">
                <div
                  className="flex items-center p-0.5 bg-[#E6E2D7] rounded-md border border-[#D0C9BA] max-w-full overflow-x-auto"
                  role="group"
                  aria-label="Voxel interaction tool"
                >
                  <button
                    type="button"
                    data-testid="voxel-tool-orbit"
                    aria-pressed={tool === 'orbit'}
                    onClick={() => setTool('orbit')}
                    className={`flex items-center gap-1 px-1.5 py-1 sm:py-0.5 text-[10px] font-semibold rounded-xs cursor-pointer whitespace-nowrap ${
                      tool === 'orbit' ? 'bg-[#181C22] text-[#F7F5F0]' : 'text-[#545047]'
                    }`}
                  >
                    <Move3d className="w-3 h-3" />
                    <span>Orbit</span>
                  </button>
                  <button
                    type="button"
                    data-testid="voxel-tool-seed"
                    aria-pressed={tool === 'seed'}
                    onClick={() => setTool('seed')}
                    className={`flex items-center gap-1 px-1.5 py-1 sm:py-0.5 text-[10px] font-semibold rounded-xs cursor-pointer whitespace-nowrap ${
                      tool === 'seed' ? 'bg-[#7A3EC4] text-[#F7F5F0]' : 'text-[#545047]'
                    }`}
                  >
                    <Atom className="w-3 h-3" />
                    <span>Seed DNA</span>
                  </button>
                  <button
                    type="button"
                    data-testid="voxel-tool-mine"
                    aria-pressed={tool === 'mine'}
                    onClick={() => setTool('mine')}
                    className={`flex items-center gap-1 px-1.5 py-1 sm:py-0.5 text-[10px] font-semibold rounded-xs cursor-pointer whitespace-nowrap ${
                      tool === 'mine' ? 'bg-[#D94732] text-[#F7F5F0]' : 'text-[#545047]'
                    }`}
                  >
                    <Hammer className="w-3 h-3" />
                    <span>Carve</span>
                  </button>
                  <button
                    type="button"
                    data-testid="voxel-tool-place"
                    aria-pressed={tool === 'place'}
                    onClick={() => setTool('place')}
                    className={`flex items-center gap-1 px-1.5 py-1 sm:py-0.5 text-[10px] font-semibold rounded-xs cursor-pointer whitespace-nowrap ${
                      tool === 'place' ? 'bg-[#295CE0] text-[#F7F5F0]' : 'text-[#545047]'
                    }`}
                  >
                    <Box className="w-3 h-3" />
                    <span>Place</span>
                  </button>
                  <button
                    type="button"
                    data-testid="voxel-tool-rain"
                    aria-pressed={tool === 'rain'}
                    onClick={() => setTool('rain')}
                    className={`flex items-center gap-1 px-1.5 py-1 sm:py-0.5 text-[10px] font-semibold rounded-xs cursor-pointer whitespace-nowrap ${
                      tool === 'rain' ? 'bg-[#128567] text-[#F7F5F0]' : 'text-[#545047]'
                    }`}
                  >
                    <CloudRain className="w-3 h-3" />
                    <span>Rain</span>
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="voxel-monsoon-btn"
                  onClick={() => {
                    const w = worldRef.current;
                    triggerMonsoonRain(w, HALF_X - 8, HALF_Z - 6, 1.5);
                    triggerMonsoonRain(w, HALF_X + 8, HALF_Z + 4, 1.5);
                    syncFieldTexRef.current?.();
                  }}
                  title="Unleash a watershed monsoon storm to boost moisture, river carving, and forest growth"
                  className="flex items-center gap-1 px-2 py-1 sm:py-0.5 text-[10px] font-semibold text-[#128567] bg-[#FFFFFF] hover:bg-[#EFECE4] border border-[#128567] rounded-md cursor-pointer whitespace-nowrap"
                >
                  <CloudRain className="w-3 h-3" />
                  <span>Monsoon</span>
                </button>

                <button
                  type="button"
                  data-testid="voxel-codex-toggle"
                  aria-pressed={codexOpen}
                  onClick={() => setCodexOpen((v) => !v)}
                  title="Inspect Block DNA & Periodic Reaction Table"
                  className={`flex items-center gap-1 px-2 py-1 sm:py-0.5 text-[10px] font-semibold rounded-md border cursor-pointer whitespace-nowrap ${
                    codexOpen
                      ? 'bg-[#7A3EC4] text-[#F7F5F0] border-[#7A3EC4]'
                      : 'bg-[#FFFFFF] text-[#7A3EC4] border-[#7A3EC4] hover:bg-[#F4EEFB]'
                  }`}
                >
                  <FlaskConical className="w-3 h-3" />
                  <span>
                    DNA {metrics.discoveredCount}/{metrics.totalCompounds}
                  </span>
                </button>
              </div>
            </div>

            {/* Row 2: Periodic Element DNA Palette (or Place Block Swatches) + Sliders + Actions */}
            <div className="flex items-center justify-between gap-2 flex-wrap pt-1 border-t border-[#E3DDD1]">
              {tool === 'place' ? (
                <div className="flex items-center gap-1 flex-wrap max-w-full" role="group" aria-label="Block material to place">
                  {PLACE_MATERIALS.map((mat) => {
                    const active = placeBlock === mat.id;
                    return (
                      <button
                        key={mat.id}
                        type="button"
                        data-testid={`voxel-mat-${mat.id}`}
                        aria-pressed={active}
                        onClick={() => {
                          setPlaceBlock(mat.id);
                          setTool('place');
                        }}
                        className={`flex items-center gap-1 px-2 py-1 sm:py-0.5 text-[10px] font-semibold rounded-sm border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#FFFFFF] text-[#181C22] border-[#181C22]'
                            : 'bg-[#EFECE4] text-[#5B574E] border-[#D5CFC2] hover:bg-[#E4E0D5]'
                        }`}
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-xs shrink-0 border border-black/20"
                          style={{ backgroundColor: mat.swatch }}
                        />
                        <span>{mat.label}</span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div
                  className="flex items-center gap-1 flex-wrap max-w-full"
                  role="group"
                  aria-label="Periodic element DNA palette"
                >
                  {PERIODIC_ELEMENTS.map((el) => {
                    const active = selectedElement === el.index;
                    return (
                      <button
                        key={el.symbol}
                        type="button"
                        data-testid={`voxel-el-${el.symbol}`}
                        aria-pressed={active}
                        title={`${el.name} (${el.symbol}) — ${el.role}`}
                        onClick={() => {
                          setSelectedElement(el.index);
                          setTool('seed');
                        }}
                        className={`flex items-center gap-1 px-1.5 py-1 sm:py-0.5 text-[10px] font-mono font-bold rounded-sm border transition-colors cursor-pointer whitespace-nowrap ${
                          active
                            ? 'bg-[#181C22] text-[#F7F5F0] border-[#181C22]'
                            : 'bg-[#FFFFFF] text-[#181C22] border-[#D5CFC2] hover:bg-[#EFECE4]'
                        }`}
                      >
                        <span
                          className="w-2 h-2 rounded-xs shrink-0"
                          style={{ backgroundColor: el.color }}
                        />
                        <span>{el.symbol}</span>
                        <span className="text-[8px] opacity-65">{el.atomicNumber}</span>
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    data-testid="voxel-infuse-btn"
                    onClick={handleInfuseAtExplorer}
                    title={`Infuse ${activeElementDef.name} (${activeElementDef.symbol}) right into the valley around the explorer`}
                    className="flex items-center gap-1 px-2 py-1 sm:py-0.5 text-[10px] font-semibold text-[#F7F5F0] bg-[#7A3EC4] hover:bg-[#642FA8] rounded-sm cursor-pointer whitespace-nowrap"
                  >
                    <Sparkles className="w-3 h-3" />
                    <span>Infuse {activeElementDef.symbol}</span>
                  </button>
                </div>
              )}

              <div className="flex items-center gap-2.5 flex-wrap max-w-full">
                <label className="flex items-center gap-1 text-[10px] text-[#3F3C36]">
                  <span className="font-semibold">Years/s</span>
                  <input
                    type="range"
                    data-testid="voxel-years-slider"
                    min={1}
                    max={40}
                    step={1}
                    value={yearsPerSec}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setYearsPerSec(v);
                      worldRef.current.yearsPerSecond = v;
                    }}
                    className="w-16 accent-[#128567] cursor-pointer"
                  />
                  <span className="font-mono text-[10px] w-9 tabular-nums">{yearsPerSec}y/s</span>
                </label>

                <label className="flex items-center gap-1 text-[10px] text-[#3F3C36]">
                  <span className="font-semibold">Sync Bubble</span>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={gravityWarp}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setGravityWarp(v);
                      updateVoxelGravityWarp(worldRef.current, v);
                      syncFieldTexRef.current?.();
                    }}
                    className="w-14 accent-[#295CE0] cursor-pointer"
                  />
                </label>
              </div>

              <div className="flex items-center gap-1 flex-wrap max-w-full">
                <button
                  type="button"
                  data-testid="voxel-field-toggle"
                  aria-pressed={showField}
                  onClick={() => setShowField((v) => !v)}
                  className={`flex items-center gap-1 px-1.5 py-1 text-[10px] font-semibold rounded-md border cursor-pointer ${
                    showField
                      ? 'bg-[#295CE0] text-[#F7F5F0] border-[#295CE0]'
                      : 'bg-[#EFECE4] text-[#4E4A42] border-[#D5CFC2]'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  <span>Field</span>
                </button>
                <button
                  type="button"
                  data-testid="voxel-play-btn"
                  onClick={() => setRunning((r) => !r)}
                  className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-md cursor-pointer"
                >
                  {running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{running ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  data-testid="voxel-reset-btn"
                  aria-label="Reset environmental simulation"
                  onClick={() => handleLawChange(law)}
                  className="p-1 text-[#4E4A42] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-md cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  data-testid="voxel-project-btn"
                  onClick={() => {
                    const bits = exportVoxelBitfield(worldRef.current);
                    const lLabel = LAW_OPTIONS.find((l) => l.id === law)?.label ?? law;
                    onProjectBitfield(
                      bits,
                      `9× Earth Sim (${lLabel} · Yr ${Math.floor(metrics.worldYears)})`,
                      '#128567'
                    );
                    onClose();
                  }}
                  className="flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#F7F5F0] bg-[#128567] hover:bg-[#0D6B53] rounded-md cursor-pointer whitespace-nowrap"
                >
                  <Grid3X3 className="w-3 h-3" />
                  <span>World → Grid</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
