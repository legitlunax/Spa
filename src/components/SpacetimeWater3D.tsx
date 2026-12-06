import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowDownToLine,
  Box,
  ChevronDown,
  ChevronUp,
  CircleDot,
  Eye,
  Fish,
  Footprints,
  Grid3X3,
  Layers,
  Move3d,
  Pause,
  Play,
  RotateCcw,
  Waves,
} from 'lucide-react';
import {
  WATER_FLOOR_Y,
  WATER_GRID,
  WATER_LEVEL_MAX,
  WATER_LEVEL_MIN,
  WATER_MAX_DEPTH_M,
  computeWaterMetrics,
  createSpacetimeWater,
  exportWaterBitfield,
  injectWaterImpulse,
  setWalkerDiving,
  setWalkerTarget,
  setWaterLevel,
  spawnFallingRock,
  stampWaterWake,
  stepSpacetimeWater,
  type SpacetimeWaterState,
  type WaterMetrics,
  type WaterPatternKind,
} from '../game/spacetimeWater';
import {
  TRACER_COUNT,
  WORLDLINE_MAX,
  createSpacetimeWaterInterior,
  resetInteriorForPattern,
  stepSpacetimeWaterInterior,
  type InteriorEngineeringMode,
  type SpacetimeWaterInteriorState,
} from '../game/spacetimeWaterInterior';
import {
  FISH_COUNT,
  createSpacetimeWaterFish,
  stepSpacetimeWaterFish,
  type SpacetimeWaterFishState,
} from '../game/spacetimeWaterFish';
import {
  FISH_FRAGMENT_SHADER,
  FISH_VERTEX_SHADER,
  createSculptedFishGeometry,
} from '../game/spacetimeWaterFishMesh';

interface SpacetimeWater3DProps {
  onProjectBitfield: (bits: Uint8Array, label: string, accentColor: string) => void;
  onClose: () => void;
}

type CameraPreset = 'angle' | 'horizon' | 'top';
type WaterTool = 'orbit' | 'rock' | 'wake';

const POOL_SIZE = 10.0;
const POOL_HALF = POOL_SIZE * 0.5;
const WATER_SEGS = 80;

const PATTERN_OPTIONS: ReadonlyArray<{
  id: WaterPatternKind;
  label: string;
  short: string;
}> = [
  { id: 'minkowski-ripples', label: 'Light-Cone Ripples', short: 'Light Cones' },
  { id: 'phase-vortex', label: 'Phase-Space Vortex', short: 'Vortex' },
  { id: 'trabecular-channel', label: 'Bone-Strut Channels', short: 'Bone Flow' },
  { id: 'ricci-harmonics', label: 'Curvature Harmonics', short: 'Harmonics' },
];

const CAMERA_PRESETS: Record<
  CameraPreset,
  { label: string; pos: [number, number, number]; target: [number, number, number] }
> = {
  angle: { label: '3/4 Cuboid', pos: [10.8, 4.9, 11.2], target: [0, -0.35, 0] },
  horizon: { label: 'Side Cutaway', pos: [12.4, 0.65, 5.4], target: [0, -0.35, 0] },
  top: { label: 'Top-Down', pos: [0.01, 14.8, 1.5], target: [0, -0.4, 0] },
};

// Reusable math scratch objects (zero GC in render/pointer loop)
const _raycaster = new THREE.Raycaster();
const _ndc = new THREE.Vector2();
const _waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _hitPoint = new THREE.Vector3();
const _targetCamPos = new THREE.Vector3();
const _targetLook = new THREE.Vector3();
const _dummyMatrix = new THREE.Matrix4();
const _dummyPos = new THREE.Vector3();
const _dummyQuat = new THREE.Quaternion();
const _dummyScale = new THREE.Vector3();
const _upAxis = new THREE.Vector3(0, 1, 0);
const _velDir = new THREE.Vector3();
const _tmpColor = new THREE.Color();
const _fishEuler = new THREE.Euler(0, 0, 0, 'YZX');

const INTERIOR_MODE_CYCLE: ReadonlyArray<{ id: InteriorEngineeringMode; label: string }> = [
  { id: 'full', label: 'Currents: Full' },
  { id: 'streams', label: 'Currents: Streams' },
  { id: 'strata', label: 'Currents: Layers' },
  { id: 'off', label: 'Currents: Off' },
];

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

/**
 * Generates procedural tileable sunlit travertine stone albedo + bump maps in-memory (zero external 404s).
 */
function createTravertineTextures(maxAniso: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cCtx = colorCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  cCtx.fillStyle = '#C4B9A7';
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  // Subtle sedimentary limestone veining
  let seed = 1337;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };

  for (let i = 0; i < 420; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const w = 14 + rand() * 52;
    const h = 2 + rand() * 5;
    const tone = Math.round(176 + (rand() - 0.5) * 32);
    cCtx.fillStyle = `rgba(${tone}, ${tone - 8}, ${tone - 18}, 0.28)`;
    cCtx.fillRect(x, y, w, h);

    const bTone = Math.round(128 + (rand() - 0.5) * 48);
    bCtx.fillStyle = `rgba(${bTone}, ${bTone}, ${bTone}, 0.34)`;
    bCtx.fillRect(x, y, w, h);
  }

  // Crisp architectural stone tile joints (4x4 grid)
  const step = size / 4;
  cCtx.strokeStyle = 'rgba(104, 96, 84, 0.45)';
  cCtx.lineWidth = 2;
  bCtx.strokeStyle = '#383838';
  bCtx.lineWidth = 2;
  for (let k = 0; k <= 4; k++) {
    const p = k * step;
    cCtx.beginPath();
    cCtx.moveTo(p, 0);
    cCtx.lineTo(p, size);
    cCtx.moveTo(0, p);
    cCtx.lineTo(size, p);
    cCtx.stroke();

    bCtx.beginPath();
    bCtx.moveTo(p, 0);
    bCtx.lineTo(p, size);
    bCtx.moveTo(0, p);
    bCtx.lineTo(size, p);
    bCtx.stroke();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.anisotropy = maxAniso;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = maxAniso;

  return { map, bumpMap };
}

interface ArticulatedWalkerRig {
  root: THREE.Group;
  bodyPivot: THREE.Group;
  leftHip: THREE.Group;
  rightHip: THREE.Group;
  leftKnee: THREE.Group;
  rightKnee: THREE.Group;
  leftShoulder: THREE.Group;
  rightShoulder: THREE.Group;
}

/**
 * Builds a composite 11-part articulated 3D explorer figure grounded at feet-center (y = 0)
 * so knees & shins wade visibly underwater while terracotta jacket, satchel & sun hat read crisply above.
 */
function createWadingPerson(brassMat: THREE.MeshStandardMaterial): ArticulatedWalkerRig {
  const root = new THREE.Group();

  const pantsMat = new THREE.MeshStandardMaterial({ color: 0x2a3b4e, roughness: 0.72, metalness: 0.04 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x453226, roughness: 0.56, metalness: 0.08 });
  const jacketMat = new THREE.MeshStandardMaterial({ color: 0xc65634, roughness: 0.66, metalness: 0.04 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xede6d8, roughness: 0.78, metalness: 0.02 });
  const skinMat = new THREE.MeshStandardMaterial({ color: 0xdca884, roughness: 0.62, metalness: 0.02 });
  const hatMat = new THREE.MeshStandardMaterial({ color: 0xd6ba82, roughness: 0.84, metalness: 0.02 });
  const bandMat = new THREE.MeshStandardMaterial({ color: 0x292d34, roughness: 0.7, metalness: 0.06 });
  const satchelMat = new THREE.MeshStandardMaterial({ color: 0x6b4b32, roughness: 0.64, metalness: 0.05 });

  // Soft contact shadow disc resting flush on the submerged pool floor
  const shadowDisc = new THREE.Mesh(
    new THREE.CircleGeometry(0.36, 20),
    new THREE.MeshBasicMaterial({
      color: 0x091c26,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    })
  );
  shadowDisc.rotation.x = -Math.PI / 2;
  shadowDisc.position.y = 0.015;
  root.add(shadowDisc);

  const bodyPivot = new THREE.Group();
  root.add(bodyPivot);

  const buildLeg = (sideX: number): { hip: THREE.Group; knee: THREE.Group } => {
    const hip = new THREE.Group();
    hip.position.set(sideX, 0.86, 0);

    const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.082, 0.068, 0.42, 12), pantsMat);
    thigh.position.y = -0.21;
    thigh.castShadow = true;
    hip.add(thigh);

    const knee = new THREE.Group();
    knee.position.y = -0.42;
    hip.add(knee);

    const shin = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.054, 0.36, 12), pantsMat);
    shin.position.y = -0.18;
    shin.castShadow = true;
    knee.add(shin);

    const boot = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.1, 0.21), bootMat);
    boot.position.set(0, -0.39, 0.035);
    boot.castShadow = true;
    knee.add(boot);

    bodyPivot.add(hip);
    return { hip, knee };
  };

  const leftLeg = buildLeg(-0.11);
  const rightLeg = buildLeg(0.11);

  // Pelvis / waist belt with brushed brass buckle
  const pelvis = new THREE.Mesh(new THREE.CylinderGeometry(0.165, 0.175, 0.14, 14), pantsMat);
  pelvis.position.y = 0.88;
  pelvis.castShadow = true;
  bodyPivot.add(pelvis);

  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.174, 0.174, 0.05, 14), bootMat);
  belt.position.y = 0.94;
  bodyPivot.add(belt);

  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.065, 0.055, 0.03), brassMat);
  buckle.position.set(0, 0.94, 0.168);
  bodyPivot.add(buckle);

  // Sculpted terracotta rain-jacket torso + cream collar
  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.155, 0.48, 16), jacketMat);
  torso.position.y = 1.18;
  torso.scale.set(1.06, 1, 0.78);
  torso.castShadow = true;
  bodyPivot.add(torso);

  const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 0.08, 14), shirtMat);
  collar.position.y = 1.44;
  bodyPivot.add(collar);

  // Expedition leather backpack with brass clasp
  const pack = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.3, 0.14), satchelMat);
  pack.position.set(0, 1.2, -0.17);
  pack.castShadow = true;
  bodyPivot.add(pack);

  const packClasp = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.03), brassMat);
  packClasp.position.set(0, 1.24, -0.245);
  bodyPivot.add(packClasp);

  // Articulated swinging arms + hands
  const buildArm = (sideX: number): THREE.Group => {
    const shoulder = new THREE.Group();
    shoulder.position.set(sideX, 1.37, 0);

    const upperArm = new THREE.Mesh(new THREE.CylinderGeometry(0.058, 0.048, 0.42, 10), jacketMat);
    upperArm.position.y = -0.21;
    upperArm.castShadow = true;
    shoulder.add(upperArm);

    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.052, 10, 8), skinMat);
    hand.position.y = -0.44;
    shoulder.add(hand);

    bodyPivot.add(shoulder);
    return shoulder;
  };

  const leftShoulder = buildArm(-0.23);
  const rightShoulder = buildArm(0.23);

  // Head + wide-brim sunlit expedition hat (instantly legible silhouette from all angles)
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.135, 16, 12), skinMat);
  head.position.y = 1.59;
  head.castShadow = true;
  bodyPivot.add(head);

  const hatBrim = new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.285, 0.024, 22), hatMat);
  hatBrim.position.y = 1.68;
  hatBrim.rotation.x = -0.05;
  hatBrim.castShadow = true;
  bodyPivot.add(hatBrim);

  const hatBand = new THREE.Mesh(new THREE.CylinderGeometry(0.142, 0.146, 0.036, 18), bandMat);
  hatBand.position.y = 1.705;
  bodyPivot.add(hatBand);

  const hatCrown = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.14, 0.11, 18), hatMat);
  hatCrown.position.y = 1.76;
  hatCrown.castShadow = true;
  bodyPivot.add(hatCrown);

  return {
    root,
    bodyPivot,
    leftHip: leftLeg.hip,
    rightHip: rightLeg.hip,
    leftKnee: leftLeg.knee,
    rightKnee: rightLeg.knee,
    leftShoulder,
    rightShoulder,
  };
}

/**
 * Generates deterministically sculpted angular river-stone geometries (cached once per variant).
 */
function createRockGeometry(variant: number): THREE.BufferGeometry {
  const geo = new THREE.IcosahedronGeometry(1.0, 2);
  const pos = geo.attributes.position;
  const phase = variant * 1.73 + 0.5;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const n1 = Math.sin(x * 3.1 + phase) * Math.cos(y * 2.7 - phase) * 0.18;
    const n2 = Math.cos(z * 3.8 + x * 2.1 + phase) * 0.11;
    const scale = 0.88 + n1 + n2;
    // Slightly flatten bottom/top like a natural river boulder
    pos.setXYZ(i, x * scale * 1.06, y * scale * 0.82, z * scale);
  }
  geo.computeVertexNormals();
  return geo;
}

/**
 * Builds composite 3-12 part submerged/emergent architectural sculptures corresponding to the active
 * Spacetime Water Pattern so the 3D geometry physically matches the fluid PDE obstacles & lensing wells.
 */
function buildPatternSculptures(
  pattern: WaterPatternKind,
  stoneMat: THREE.MeshStandardMaterial,
  darkStoneMat: THREE.MeshStandardMaterial,
  brassMat: THREE.MeshStandardMaterial
): THREE.Group {
  const group = new THREE.Group();
  const floorY = WATER_FLOOR_Y;

  const addMonolith = (worldX: number, worldZ: number, radius: number, height: number) => {
    const pillar = new THREE.Group();
    pillar.position.set(worldX, floorY, worldZ);

    // 1. Primary stepped plinth base
    const base = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 1.24, radius * 1.42, 0.24, 24),
      darkStoneMat
    );
    base.position.y = 0.12;
    base.castShadow = true;
    base.receiveShadow = true;
    pillar.add(base);

    // 2. Main travertine fluted drum rising through the water line
    const shaft = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.92, radius * 1.06, height, 24),
      stoneMat
    );
    shaft.position.y = 0.24 + height * 0.5;
    shaft.castShadow = true;
    shaft.receiveShadow = true;
    pillar.add(shaft);

    // 3. Brushed brass spacetime meridian ring mid-column inside the 3D water cuboid
    const collar = new THREE.Mesh(
      new THREE.TorusGeometry(radius * 0.98, 0.045, 12, 28),
      brassMat
    );
    collar.rotation.x = Math.PI / 2;
    collar.position.y = Math.abs(floorY) * 0.92;
    pillar.add(collar);

    // 4. Tapered architectural cap
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(radius * 0.62, radius * 0.95, 0.12, 24),
      stoneMat
    );
    cap.position.y = 0.24 + height + 0.06;
    cap.castShadow = true;
    pillar.add(cap);

    group.add(pillar);
  };

  if (pattern === 'minkowski-ripples') {
    // Matches exact obstacle coordinates (-0.38, -0.12) & (+0.36, +0.16) in normalized [-1, 1]
    addMonolith(-0.38 * POOL_HALF, -0.12 * POOL_HALF, 0.46, 2.38);
    addMonolith(0.36 * POOL_HALF, 0.16 * POOL_HALF, 0.46, 2.26);
  } else if (pattern === 'phase-vortex') {
    // Concentric submerged stepped vortex rings + dark basalt eye at bottom center
    const ringRadii = [3.6, 2.35, 1.2];
    ringRadii.forEach((r, idx) => {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(r, 0.075, 12, 48),
        idx === 1 ? brassMat : darkStoneMat
      );
      ring.rotation.x = Math.PI / 2;
      ring.position.y = floorY + 0.08 + idx * 0.03;
      group.add(ring);
    });
    const eye = new THREE.Mesh(new THREE.CylinderGeometry(0.62, 0.78, 0.18, 28), darkStoneMat);
    eye.position.y = floorY + 0.09;
    group.add(eye);
  } else if (pattern === 'trabecular-channel') {
    // Matches exact emergent bone-arch piers at UV (0.36, 0.44) & (0.64, 0.58)
    const x1 = (0.36 - 0.5) * POOL_SIZE;
    const z1 = (0.44 - 0.5) * POOL_SIZE;
    const x2 = (0.64 - 0.5) * POOL_SIZE;
    const z2 = (0.58 - 0.5) * POOL_SIZE;
    addMonolith(x1, z1, 0.54, 2.48);
    addMonolith(x2, z2, 0.48, 2.32);

    // Submerged curved travertine rib connecting the two bone piers underwater
    const curve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(x1, floorY + 0.42, z1),
      new THREE.Vector3((x1 + x2) * 0.5, floorY + 1.05, (z1 + z2) * 0.5 - 0.55),
      new THREE.Vector3(x2, floorY + 0.42, z2),
    ]);
    const archRib = new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.14, 10, false), stoneMat);
    group.add(archRib);
  } else {
    // 'ricci-harmonics': central harmonic obelisk + submerged 5-fold Gielis brass star ring
    addMonolith(0, 0, 0.44, 2.44);
    const starPts: THREE.Vector3[] = [];
    for (let i = 0; i <= 60; i++) {
      const a = (i / 60) * Math.PI * 2;
      const r = (0.48 + 0.14 * Math.cos(5 * a)) * POOL_HALF;
      starPts.push(new THREE.Vector3(Math.cos(a) * r, floorY + 0.18, Math.sin(a) * r));
    }
    const starCurve = new THREE.CatmullRomCurve3(starPts, true);
    const starMesh = new THREE.Mesh(
      new THREE.TubeGeometry(starCurve, 80, 0.08, 8, true),
      brassMat
    );
    group.add(starMesh);
  }

  return group;
}

/**
 * Builds watertight indexed BufferGeometry for the 4 vertical faces of the 3D water cuboid.
 * Each top vertex shares the exact pool UV (`aPoolUv`) of the 80x80 top water surface mesh
 * so live wave crests and troughs lock seamlessly along all 4 cutaway edges.
 */
function buildWaterCuboidSideGeometry(poolSize: number, segs: number): THREE.BufferGeometry {
  const half = poolSize * 0.5;
  const faces: ReadonlyArray<{
    startX: number;
    startZ: number;
    endX: number;
    endZ: number;
    nx: number;
    nz: number;
  }> = [
    // South (+Z) front face
    { startX: -half, startZ: half, endX: half, endZ: half, nx: 0, nz: 1 },
    // North (-Z) back face
    { startX: half, startZ: -half, endX: -half, endZ: -half, nx: 0, nz: -1 },
    // East (+X) right face
    { startX: half, startZ: half, endX: half, endZ: -half, nx: 1, nz: 0 },
    // West (-X) left face
    { startX: -half, startZ: -half, endX: -half, endZ: half, nx: -1, nz: 0 },
  ];

  const vertsPerFace = (segs + 1) * 2;
  const totalVerts = faces.length * vertsPerFace;
  const positions = new Float32Array(totalVerts * 3);
  const normals = new Float32Array(totalVerts * 3);
  const uvs = new Float32Array(totalVerts * 2);
  const poolUvs = new Float32Array(totalVerts * 2);
  const indices: number[] = [];

  let vCursor = 0;
  for (const f of faces) {
    const baseVert = vCursor;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const x = f.startX + (f.endX - f.startX) * t;
      const z = f.startZ + (f.endZ - f.startZ) * t;
      // Exact UV match for PlaneGeometry rotated -PI/2 around X:
      const pu = (x + half) / poolSize;
      const pv = 0.5 - z / poolSize;

      // Bottom vertex (heightFrac = 0 -> rests flush on WATER_FLOOR_Y)
      positions[vCursor * 3] = x;
      positions[vCursor * 3 + 1] = 0.0;
      positions[vCursor * 3 + 2] = z;
      normals[vCursor * 3] = f.nx;
      normals[vCursor * 3 + 1] = 0.0;
      normals[vCursor * 3 + 2] = f.nz;
      uvs[vCursor * 2] = t;
      uvs[vCursor * 2 + 1] = 0.0;
      poolUvs[vCursor * 2] = pu;
      poolUvs[vCursor * 2 + 1] = pv;
      vCursor++;

      // Top vertex (heightFrac = 1 -> tracks uWaterLevel + live wave displacement)
      positions[vCursor * 3] = x;
      positions[vCursor * 3 + 1] = 1.0;
      positions[vCursor * 3 + 2] = z;
      normals[vCursor * 3] = f.nx;
      normals[vCursor * 3 + 1] = 0.0;
      normals[vCursor * 3 + 2] = f.nz;
      uvs[vCursor * 2] = t;
      uvs[vCursor * 2 + 1] = 1.0;
      poolUvs[vCursor * 2] = pu;
      poolUvs[vCursor * 2 + 1] = pv;
      vCursor++;
    }

    for (let i = 0; i < segs; i++) {
      const b0 = baseVert + i * 2;
      const t0 = b0 + 1;
      const b1 = b0 + 2;
      const t1 = b0 + 3;
      // Outward CCW winding
      indices.push(b0, b1, t1);
      indices.push(b0, t1, t0);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aPoolUv', new THREE.BufferAttribute(poolUvs, 2));
  geo.setIndex(indices);
  return geo;
}

const GLSL_WAVE_DISP_FN = `
  float computeWaveDisp(vec2 pUv, float pdeR, float uTime, float uWaveScale, float uFlowDrive, int uPatternId) {
    float pdeH = (pdeR * 2.0 - 1.0) * uWaveScale;
    vec2 centered = pUv * 2.0 - 1.0;
    float r = length(centered);
    float micro = 0.0;
    if (uPatternId == 1) {
      float theta = atan(centered.y, centered.x);
      micro = sin(r * 18.0 - theta * 3.0 - uTime * 2.8) * 0.022 * uFlowDrive;
    } else if (uPatternId == 2) {
      micro = sin(pUv.x * 26.0 - uTime * 3.2) * cos(pUv.y * 16.0 + uTime * 1.4) * 0.020 * uFlowDrive;
    } else {
      micro = (sin(pUv.x * 22.0 + uTime * 2.1) + cos(pUv.y * 24.0 - uTime * 1.9)) * 0.015 * uFlowDrive;
    }
    return pdeH + micro;
  }
`;

const WATER_VERTEX_SHADER = `
  uniform sampler2D uWaterTex;
  uniform float uTime;
  uniform float uWaveScale;
  uniform float uFlowDrive;
  uniform int uPatternId;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vHeight;
  varying float vFoam;
  varying float vCaustic;
  varying float vDilation;

  ${GLSL_WAVE_DISP_FN}

  void main() {
    vUv = uv;
    vec4 data = texture2D(uWaterTex, uv);
    float totalH = computeWaveDisp(uv, data.r, uTime, uWaveScale, uFlowDrive, uPatternId);

    vHeight = totalH;
    vFoam = data.g;
    vCaustic = data.b;
    vDilation = data.a;

    vec3 displaced = position;
    displaced.y += totalH;
    vec4 worldPosition = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = worldPosition.xyz;
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const WATER_SIDE_VERTEX_SHADER = `
  attribute vec2 aPoolUv;

  uniform sampler2D uWaterTex;
  uniform float uTime;
  uniform float uWaveScale;
  uniform float uFlowDrive;
  uniform int uPatternId;
  uniform float uFloorY;
  uniform float uWaterLevel;

  varying vec2 vWallUv;
  varying vec2 vPoolUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vHeightFrac;
  varying float vColumnHeight;
  varying float vCaustic;
  varying float vFoam;
  varying float vDilation;

  ${GLSL_WAVE_DISP_FN}

  void main() {
    vWallUv = uv;
    vPoolUv = aPoolUv;
    vHeightFrac = position.y;

    vec4 data = texture2D(uWaterTex, aPoolUv);
    float waveH = computeWaveDisp(aPoolUv, data.r, uTime, uWaveScale, uFlowDrive, uPatternId);
    float topY = max(uFloorY + 0.12, uWaterLevel + waveH);
    vColumnHeight = topY - uFloorY;
    vFoam = data.g;
    vCaustic = data.b;
    vDilation = data.a;

    vec3 displaced = vec3(position.x, mix(uFloorY, topY, position.y), position.z);
    vec4 worldPosition = modelMatrix * vec4(displaced, 1.0);
    vWorldPos = worldPosition.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const WATER_SIDE_FRAGMENT_SHADER = `
  uniform sampler2D uPhysicsTex;
  uniform float uTime;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uShowField;
  uniform float uIsFrontPass;
  uniform float uWarp;

  varying vec2 vWallUv;
  varying vec2 vPoolUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying float vHeightFrac;
  varying float vColumnHeight;
  varying float vCaustic;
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
    float a = hash21(i);
    float b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0));
    float d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }

  void main() {
    vec3 N = normalize(gl_FrontFacing ? vWorldNormal : -vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);
    float NdotV = max(dot(N, V), 0.001);
    float NdotL = max(dot(N, L), 0.0);

    vec4 phys = texture2D(uPhysicsTex, vPoolUv);
    float turbidity = phys.r;
    float walkingEntropy = phys.g;

    // 1. Real Beer-Lambert vertical depth gradient inside the 3D water cuboid
    float depthBelowTop = (1.0 - vHeightFrac) * max(0.35, vColumnHeight);
    vec3 topAqua = vec3(0.24, 0.72, 0.80);
    vec3 midTeal = vec3(0.055, 0.44, 0.59);
    vec3 deepSapphire = vec3(0.018, 0.20, 0.36);

    vec3 bodyCol = mix(topAqua, midTeal, smoothstep(0.0, 0.95, depthBelowTop));
    bodyCol = mix(bodyCol, deepSapphire, smoothstep(0.75, 2.85, depthBelowTop));

    // 2. URP Snell-Refracted Volumetric Crepuscular God-Rays descending through the cuboid
    float rayCoordA = vWallUv.x * 15.0 - vHeightFrac * 4.2 + uTime * 0.36;
    float rayCoordB = vWallUv.x * 24.0 - vHeightFrac * 5.6 - uTime * 0.27;
    float rayCoordC = vWallUv.x * 9.5 - vHeightFrac * 2.8 + uTime * 0.19;
    float rayA = pow(0.5 + 0.5 * sin(rayCoordA), 5.0);
    float rayB = pow(0.5 + 0.5 * sin(rayCoordB), 4.0);
    float rayC = pow(0.5 + 0.5 * sin(rayCoordC), 3.0);
    float godRay = (rayA * 0.52 + rayB * 0.28 + rayC * 0.20) * smoothstep(0.04, 0.96, vHeightFrac) * (0.55 + vCaustic * 1.05);
    bodyCol += mix(vec3(0.42, 0.92, 0.96), uSunColor, 0.28) * godRay * 0.38;

    // 2b. Diffused Stratified Ocean Current Streamlines & Internal Baroclinic Thermocline Bands
    // Upper ocean flows forward while deep abyssal layer returns smoothly in opposite shear!
    float currentDir = mix(-0.55, 0.95, smoothstep(0.18, 0.76, vHeightFrac));
    float internalWave = sin(vWallUv.x * 11.0 - uTime * 1.25 + vHeightFrac * 5.2) * 0.052 * (0.55 + uWarp * 0.55);
    float warpedY = vHeightFrac + internalWave;
    float streamA = vnoise(vec2(vWallUv.x * 8.0 - uTime * 0.95 * currentDir, warpedY * 13.0));
    float streamB = vnoise(vec2(vWallUv.x * 15.0 - uTime * 1.45 * currentDir + 3.1, warpedY * 21.0 - uTime * 0.16));
    float filament = smoothstep(0.50, 0.84, streamA * 0.60 + streamB * 0.40);
    float thermoclineBand = exp(-pow((warpedY - 0.48) * 5.8, 2.0)) * (0.48 + 0.52 * streamB);
    float dilGlow = clamp((1.0 - vDilation) * 1.95, 0.0, 1.0);
    vec3 currentCol = mix(vec3(0.42, 0.94, 0.98), vec3(0.98, 0.74, 0.30), dilGlow * clamp(uWarp, 0.0, 1.0) * 0.72);
    bodyCol += currentCol * (filament * 0.28 + thermoclineBand * 0.21) * (0.48 + 0.52 * smoothstep(0.04, 0.92, vHeightFrac));

    // Subtle shimmering interior water caustics near the seabed
    float subCaustic = vnoise(vec2(vWallUv.x * 24.0 + uTime * 0.28, vHeightFrac * 9.0 - uTime * 0.18));
    bodyCol += vec3(0.26, 0.72, 0.78) * pow(subCaustic, 2.2) * 0.17;

    // 3. Suspended seabed silt/turbidity cloud hugging the lower half of the 3D water column
    float siltLayer = (1.0 - smoothstep(0.0, 0.56, vHeightFrac)) * clamp(turbidity * 1.15, 0.0, 1.0);
    vec3 siltCol = vec3(0.56, 0.50, 0.36) * (0.65 + 0.35 * NdotL);
    bodyCol = mix(bodyCol, siltCol, siltLayer * 0.62);

    // 4. Walking entropy aerated micro-bubbles & optional Entropy field cross-section
    float eddyWisp = vnoise(vec2(vWallUv.x * 38.0 - uTime * 0.65, vHeightFrac * 14.0 + uTime * 0.45));
    bodyCol = mix(bodyCol, vec3(0.86, 0.97, 0.99), walkingEntropy * eddyWisp * smoothstep(0.25, 0.98, vHeightFrac) * 0.34);

    if (uShowField > 0.5) {
      float depthIso = abs(fract(depthBelowTop * 2.0) - 0.5);
      float isoLine = 1.0 - smoothstep(0.0, 0.06, depthIso);
      float entGlow = smoothstep(0.08, 0.62, walkingEntropy);
      vec3 metricTint = mix(vec3(0.20, 0.52, 0.98), vec3(0.96, 0.58, 0.16), entGlow);
      bodyCol = mix(bodyCol, metricTint, clamp(isoLine * 0.32 + entGlow * 0.45, 0.0, 0.64));
    }

    // 5. Crisp optical glass-cutaway meniscus line along undulating top edge + URP prism corner dispersion
    float meniscusBright = smoothstep(0.962, 0.997, vHeightFrac);
    float meniscusShadow = smoothstep(0.915, 0.962, vHeightFrac) * (1.0 - meniscusBright);
    float edgeCorner = smoothstep(0.478, 0.4995, abs(vWallUv.x - 0.5));
    float prismBand = smoothstep(0.464, 0.492, abs(vWallUv.x - 0.5)) * (1.0 - edgeCorner);
    float baseSeam = smoothstep(0.032, 0.0, vHeightFrac);

    bodyCol *= (1.0 - meniscusShadow * 0.18);
    bodyCol = mix(bodyCol, vec3(0.92, 0.99, 1.0), meniscusBright * (0.72 + vFoam * 0.25));
    bodyCol += vec3(0.70, 0.94, 1.0) * edgeCorner * 0.42;
    bodyCol += vec3(0.18, 0.44, 0.68) * prismBand * 0.24;
    bodyCol = mix(bodyCol, vec3(0.04, 0.24, 0.36), baseSeam * 0.35);

    // 6. Optical Fresnel sheen & URP sunlit GGX specular on the outer vertical glass-like water walls
    float fresnel = 0.04 + 0.74 * pow(1.0 - NdotV, 3.6);
    float spec = (pow(max(dot(N, H), 0.0), 210.0) * 1.15 + pow(max(dot(N, H), 0.0), 38.0) * 0.14);
    vec3 skyReflect = mix(vec3(0.76, 0.88, 0.95), vec3(0.96, 0.98, 1.0), fresnel);
    vec3 finalCol = mix(bodyCol, skyReflect, fresnel * 0.42 * uIsFrontPass) + uSunColor * spec * uIsFrontPass;

    // Atmospheric distance blend
    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * 0.020, 2.0));
    finalCol = mix(finalCol, vec3(0.875, 0.91, 0.941), clamp(fogFactor, 0.0, 0.62));

    // Back-face inner volume is softly tinted so interior submerged objects remain crystal clear
    float baseAlpha = uIsFrontPass > 0.5
      ? clamp(0.32 + (1.0 - vHeightFrac) * 0.14 + fresnel * 0.26 + meniscusBright * 0.46 + edgeCorner * 0.24 + siltLayer * 0.18, 0.30, 0.92)
      : clamp(0.20 + (1.0 - vHeightFrac) * 0.10 + siltLayer * 0.12, 0.18, 0.36);

    gl_FragColor = vec4(finalCol, baseAlpha);
  }
`;

const WATER_FRAGMENT_SHADER = `
  uniform sampler2D uWaterTex;
  uniform sampler2D uPhysicsTex;
  uniform float uTime;
  uniform float uWaveScale;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform float uShowField;
  uniform int uPatternId;

  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying float vHeight;
  varying float vFoam;
  varying float vCaustic;
  varying float vDilation;

  // Lightweight procedural value noise for fine capillary shimmer & frothy foam
  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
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

  vec3 sampleSky(vec3 dir) {
    float up = clamp(dir.y, 0.0, 1.0);
    vec3 horizon = vec3(0.86, 0.91, 0.95);
    vec3 midSky = vec3(0.45, 0.67, 0.88);
    vec3 zenith = vec3(0.22, 0.44, 0.72);
    vec3 sky = mix(horizon, midSky, smoothstep(0.0, 0.35, up));
    sky = mix(sky, zenith, smoothstep(0.32, 0.92, up));

    // Warm sunlit halo & solar disc
    float sunAmt = max(dot(dir, normalize(uSunDir)), 0.0);
    sky += uSunColor * pow(sunAmt, 14.0) * 0.38;
    sky += uSunColor * smoothstep(0.996, 0.9995, sunAmt) * 1.4;
    return sky;
  }

  void main() {
    float texel = 1.0 / 128.0;

    // 1. Analytic surface normal from live Spacetime PDE heightfield
    float hL = (texture2D(uWaterTex, vUv - vec2(texel, 0.0)).r * 2.0 - 1.0) * uWaveScale;
    float hR = (texture2D(uWaterTex, vUv + vec2(texel, 0.0)).r * 2.0 - 1.0) * uWaveScale;
    float hD = (texture2D(uWaterTex, vUv - vec2(0.0, texel)).r * 2.0 - 1.0) * uWaveScale;
    float hU = (texture2D(uWaterTex, vUv + vec2(0.0, texel)).r * 2.0 - 1.0) * uWaveScale;

    float cellWorld = 10.0 / 128.0;
    vec3 N = normalize(vec3((hL - hR) / (2.0 * cellWorld), 1.0, (hD - hU) / (2.0 * cellWorld)));

    // 2. Dual-scrolling high-frequency capillary ripple normals advected along pattern flow
    vec2 flowShift = uPatternId == 2
      ? vec2(-uTime * 0.42, uTime * 0.08)
      : vec2(uTime * 0.16, -uTime * 0.13);
    vec2 uvA = vUv * 24.0 + flowShift;
    vec2 uvB = vUv * 38.0 - flowShift * 0.85 + vec2(4.2, 1.7);
    float nA = vnoise(uvA);
    float nB = vnoise(uvB);
    float nAx = vnoise(uvA + vec2(0.18, 0.0)) - nA;
    float nAz = vnoise(uvA + vec2(0.0, 0.18)) - nA;
    float nBx = vnoise(uvB + vec2(0.18, 0.0)) - nB;
    float nBz = vnoise(uvB + vec2(0.0, 0.18)) - nB;
    vec4 phys = texture2D(uPhysicsTex, vUv);
    float turbidity = phys.r;
    float walkingEntropy = phys.g;
    float physDepth = phys.b * 3.30;

    // Turbulent walking entropy adds fine swirling micro-ripple jitter in the walker's wake!
    float eddyNoise = vnoise(vUv * 54.0 + vec2(uTime * 1.1, -uTime * 0.9));
    float eddyBoost = walkingEntropy * 0.42;
    N = normalize(N + vec3((nAx + nBx * 0.65) * (0.34 + eddyBoost) + (eddyNoise - 0.5) * eddyBoost, 0.0, (nAz + nBz * 0.65) * (0.34 + eddyBoost) + (eddyNoise - 0.5) * eddyBoost));

    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    if (!gl_FrontFacing) {
      // Shimmering Snell's Window underside when peering up through the 3D water cuboid side walls
      vec3 underN = -N;
      float uFres = 0.2 + 0.75 * pow(1.0 - max(dot(underN, V), 0.0), 3.0);
      vec3 underCol = mix(vec3(0.45, 0.85, 0.94), vec3(0.06, 0.34, 0.50), uFres);
      gl_FragColor = vec4(underCol, 0.46);
      return;
    }

    vec3 H = normalize(L + V);
    float NdotV = max(dot(N, V), 0.001);
    float NdotL = max(dot(N, L), 0.0);

    // 3. Snell-Refracted underwater travertine tile seabed + vivid RGB chromatic caustics
    vec2 refractUv = clamp(vUv + N.xz * 0.068, vec2(0.004), vec2(0.996));
    vec2 tileCoord = fract(refractUv * 12.0);
    float grout = smoothstep(0.025, 0.055, tileCoord.x) * smoothstep(0.025, 0.055, 1.0 - tileCoord.x) *
                  smoothstep(0.025, 0.055, tileCoord.y) * smoothstep(0.025, 0.055, 1.0 - tileCoord.y);
    float stoneGrain = vnoise(refractUv * 42.0);
    vec3 floorBase = mix(vec3(0.48, 0.46, 0.41), vec3(0.74, 0.71, 0.63), grout * 0.85 + stoneGrain * 0.15);

    // Chromatic RGB caustic network: live PDE optical convergence + URP animated sunlit ripple web
    float cR = texture2D(uWaterTex, clamp(refractUv + vec2(0.0055, 0.0024), 0.0, 1.0)).b;
    float cG = texture2D(uWaterTex, refractUv).b;
    float cB = texture2D(uWaterTex, clamp(refractUv - vec2(0.0055, 0.0028), 0.0, 1.0)).b;
    float caustWebA = 1.0 - abs(vnoise(refractUv * 15.0 + vec2(uTime * 0.32, -uTime * 0.24) + N.xz * 1.55) * 2.0 - 1.0);
    float caustWebB = 1.0 - abs(vnoise(refractUv * 22.0 + vec2(-uTime * 0.26, uTime * 0.31) - N.xz * 1.35) * 2.0 - 1.0);
    float causticNet = pow(clamp(caustWebA * caustWebB, 0.0, 1.0), 2.15);
    float siltAtten = 1.0 - clamp(turbidity * 0.72, 0.0, 0.72);
    vec3 causticRGB = (vec3(cR * 1.06, cG * 1.02, cB * 0.98) * 1.25 + vec3(0.98, 1.0, 0.88) * causticNet * 1.15) * siltAtten;
    vec3 litFloor = floorBase * (0.58 + 0.52 * NdotL) + causticRGB * uSunColor * 1.02;

    // 4. Real Beer-Lambert exponential depth absorption (shallow clear turquoise -> deep ocean teal)
    float localDepth = max(0.22, physDepth * 0.75 + vHeight * 0.45);
    vec3 absorption = exp(-localDepth * vec3(0.46, 0.14, 0.072));
    vec3 deepTint = vec3(0.024, 0.21, 0.35);
    vec3 refractedColor = mix(deepTint, litFloor * absorption, clamp(absorption.g * 0.95, 0.22, 0.96));

    // Suspended seabed silt / turbidity plume kicked up by footsteps & sinking stones
    vec3 siltCloud = vec3(0.54, 0.49, 0.37) * (0.68 + 0.32 * NdotL);
    refractedColor = mix(refractedColor, siltCloud, clamp(turbidity * 0.58, 0.0, 0.62));

    // 5. Subsurface Scattering (SSS) emerald-turquoise translucency through thin backlit crests
    float sssBack = pow(clamp(dot(V, -L + N * 0.50), 0.0, 1.0), 2.8);
    float crestMask = smoothstep(0.008, 0.25, vHeight + 0.055);
    vec3 sssColor = vec3(0.05, 0.70, 0.74) * (sssBack * 0.54 + crestMask * 0.24) * (0.48 + 0.52 * NdotL);

    // 6. Schlick Fresnel Reflection + URP GGX Sun Specular Glints & Optical Glare Halo
    float fresnel = 0.025 + 0.92 * pow(1.0 - NdotV, 4.6);
    vec3 R = reflect(-V, N);
    vec3 skyReflect = sampleSky(R);

    float NdotH = max(dot(N, H), 0.0);
    float specCore = pow(NdotH, 420.0) * 3.85;
    float specHalo = pow(NdotH, 36.0) * 0.32;
    vec3 specular = uSunColor * (specCore + specHalo);

    vec3 waterColor = mix(refractedColor + sssColor, skyReflect, fresnel) + specular;

    // 7. Delicate lacy whitewater foam + stone-pillar shoreline contact foam + walking-entropy wake streaks
    float foamLace = vnoise(vUv * 68.0 + flowShift * 1.3) * vnoise(vUv * 36.0 - flowShift * 0.8);
    float obstacleContact = smoothstep(0.76, 0.96, phys.a) * (0.55 + 0.45 * foamLace);
    float foamMask = smoothstep(0.39, 0.89, vFoam * 0.84 + walkingEntropy * 0.46 + foamLace * 0.46 + obstacleContact * 0.65);
    vec3 foamColor = vec3(0.96, 0.99, 1.0) * (0.78 + 0.22 * NdotL);
    waterColor = mix(waterColor, foamColor, clamp(foamMask * 0.60, 0.0, 0.68));

    // 8. Crisp outer rim glint where the top water plane meets the 4 vertical cuboid walls
    float borderDist = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
    float rimGlint = 1.0 - smoothstep(0.0, 0.014, borderDist);
    waterColor = mix(waterColor, vec3(0.90, 0.99, 1.0), rimGlint * 0.58);

    // 9. Optional Physics & Walking Entropy Field Overlay (visualizes turbulent wake entropy + dilation)
    if (uShowField > 0.5) {
      float dilIso = abs(fract(vDilation * 10.0) - 0.5);
      float dilLine = 1.0 - smoothstep(0.0, 0.065, dilIso);
      float entGlow = smoothstep(0.08, 0.65, walkingEntropy);
      vec3 metricTint = mix(vec3(0.22, 0.45, 0.98), vec3(0.96, 0.58, 0.16), entGlow);
      waterColor = mix(waterColor, metricTint, clamp(dilLine * 0.36 + entGlow * 0.48, 0.0, 0.65));
    }

    float dist = length(cameraPosition - vWorldPos);
    float fogFactor = 1.0 - exp(-pow(dist * 0.020, 2.0));
    waterColor = mix(waterColor, vec3(0.875, 0.91, 0.941), clamp(fogFactor, 0.0, 0.62));

    float waterAlpha = clamp(0.46 + clamp(physDepth * 0.06, 0.0, 0.14) + fresnel * 0.30 + foamMask * 0.34 + turbidity * 0.14 + rimGlint * 0.26, 0.46, 0.94);
    gl_FragColor = vec4(waterColor, waterAlpha);
  }
`;

const SEABED_CAUSTIC_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SEABED_CAUSTIC_FRAGMENT_SHADER = `
  uniform sampler2D uWaterTex;
  uniform sampler2D uPhysicsTex;
  uniform float uTime;
  uniform vec3 uSunColor;
  varying vec2 vUv;

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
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

  void main() {
    vec4 phys = texture2D(uPhysicsTex, vUv);
    float turbidity = phys.r;
    float cR = texture2D(uWaterTex, clamp(vUv + vec2(0.006, 0.003), 0.0, 1.0)).b;
    float cG = texture2D(uWaterTex, vUv).b;
    float cB = texture2D(uWaterTex, clamp(vUv - vec2(0.006, 0.003), 0.0, 1.0)).b;

    float wA = 1.0 - abs(vnoise(vUv * 15.0 + vec2(uTime * 0.34, -uTime * 0.25)) * 2.0 - 1.0);
    float wB = 1.0 - abs(vnoise(vUv * 22.0 + vec2(-uTime * 0.27, uTime * 0.32)) * 2.0 - 1.0);
    float net = pow(clamp(wA * wB, 0.0, 1.0), 2.1);

    float edgeFade = smoothstep(0.0, 0.04, min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y)));
    float siltAtten = (1.0 - clamp(turbidity * 0.72, 0.0, 0.72)) * edgeFade;
    vec3 col = (vec3(cR * 1.08, cG * 1.04, cB * 0.98) * 0.42 + vec3(0.68, 0.96, 0.98) * net * 0.62) * uSunColor * siltAtten;
    gl_FragColor = vec4(col, 1.0);
  }
`;

const CURRENT_STRATUM_VERTEX_SHADER = `
  uniform sampler2D uWaterTex;
  uniform float uTime;
  uniform float uPhaseXW;
  uniform float uPhaseZW;
  uniform float uLayerFrac;
  uniform float uWarp;

  varying vec2 vUv;
  varying float vDilation;
  varying float vInternalWave;

  void main() {
    vUv = uv;
    vec4 wData = texture2D(uWaterTex, uv);
    vDilation = wData.a;

    // Smooth internal baroclinic ocean waves undulating inside the water cuboid
    vec2 c = uv * 2.0 - 1.0;
    float edgeSoft = smoothstep(1.02, 0.55, max(abs(c.x), abs(c.y)));
    float waveA = sin(c.x * 4.4 + uPhaseXW * 1.1 + uLayerFrac * 3.1) * cos(c.y * 3.8 - uPhaseZW * 0.9);
    float waveB = sin((c.x - c.y) * 5.6 - uTime * 1.3 + uLayerFrac * 4.2) * 0.5;
    float dispY = (waveA + waveB) * (0.06 + uWarp * 0.09) * edgeSoft + (wData.r * 2.0 - 1.0) * 0.08 * uLayerFrac;
    vInternalWave = waveA * 0.5 + 0.5;

    vec3 pos = position;
    pos.y += dispY;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const CURRENT_STRATUM_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uPhaseXW;
  uniform float uPhaseZW;
  uniform float uLayerFrac;
  uniform float uWarp;
  uniform int uPatternId;

  varying vec2 vUv;
  varying float vDilation;
  varying float vInternalWave;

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

  vec2 rot2(vec2 p, float a) {
    float ca = cos(a);
    float sa = sin(a);
    return vec2(p.x * ca - p.y * sa, p.x * sa + p.y * ca);
  }

  void main() {
    vec2 c = vUv * 2.0 - 1.0;
    float borderDist = 1.0 - max(abs(c.x), abs(c.y));
    float edgeMask = smoothstep(0.0, 0.16, borderDist);

    // Ekman spiral rotation: each internal ocean depth layer flows at a naturally shifted bearing
    float ekmanAng = (1.0 - uLayerFrac) * (0.95 + uWarp * 0.45);
    vec2 flowUv = rot2(c, ekmanAng);

    // Domain-warped flowing 4D ocean current wisps (no rigid grid, purely fluid diffusion!)
    float swirlDir = uPatternId == 1 ? 1.55 : 0.85;
    float r = length(c) + 0.001;
    float ang = atan(c.y, c.x) + (0.65 * swirlDir) / (r + 0.45) - uTime * 0.28 * (0.55 + uLayerFrac * 0.7);
    vec2 gyreUv = vec2(cos(ang), sin(ang)) * r;

    vec2 p1 = mix(flowUv, gyreUv, uPatternId == 1 ? 0.72 : 0.42) * 3.6 + vec2(-uTime * (0.34 + uLayerFrac * 0.28), uPhaseZW * 0.35);
    float w1 = vnoise(p1);
    float w2 = vnoise(p1 * 1.9 + vec2(w1 * 1.8 - uPhaseXW * 0.45, -w1 * 1.4 + uTime * 0.24));
    float currentRibbon = smoothstep(0.46, 0.84, w1 * 0.48 + w2 * 0.52);

    // Soft glowing internal caustic veins along fast current shear lines
    float shearCrest = 1.0 - abs(w2 * 2.0 - 1.0);
    float causticVein = pow(clamp(shearCrest, 0.0, 1.0), 3.0);

    // Color diffuses seamlessly from sunlit surface turquoise -> mid cyan -> deep sapphire,
    // with warm golden proper-time refraction only where local spacetime dilation slows the eddy!
    vec3 deepCurrent = vec3(0.08, 0.52, 0.72);
    vec3 upperCurrent = vec3(0.38, 0.90, 0.96);
    vec3 baseCol = mix(deepCurrent, upperCurrent, uLayerFrac);

    float dilT = clamp((1.0 - vDilation) / 0.48, 0.0, 1.0);
    vec3 timeWarpTint = vec3(0.95, 0.72, 0.32);
    vec3 finalCol = mix(baseCol, timeWarpTint, dilT * clamp(0.25 + uWarp * 0.55, 0.0, 0.78));
    finalCol += vec3(0.24, 0.66, 0.72) * causticVein * 0.42 + vec3(0.10, 0.22, 0.26) * vInternalWave;

    float alpha = (currentRibbon * 0.22 + causticVein * 0.20) * edgeMask * clamp(0.75 + uWarp * 0.42, 0.5, 1.25);
    gl_FragColor = vec4(finalCol, clamp(alpha, 0.0, 0.44));
  }
`;

const CURRENT_RIBBON_VERTEX_SHADER = `
  attribute vec3 aColor;
  attribute float aAlpha;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    vUv = uv;
    vColor = aColor;
    vAlpha = aAlpha;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const CURRENT_RIBBON_FRAGMENT_SHADER = `
  uniform float uTime;

  varying vec2 vUv;
  varying vec3 vColor;
  varying float vAlpha;

  void main() {
    // Soft Gaussian cross-section feathering so ribbons look like diffused liquid current streams
    float across = sin(clamp(vUv.y, 0.0, 1.0) * 3.14159265);
    float coreFeather = pow(max(0.0, across), 1.35);

    // Subtle luminous hydrodynamic velocity pulse traveling smoothly from tail toward leading tip
    float flowPulse = 0.76 + 0.24 * sin(vUv.x * 12.0 + uTime * 5.2);
    float headBoost = smoothstep(0.65, 0.0, vUv.x) * 0.28;

    vec3 col = vColor * flowPulse + vec3(0.24, 0.36, 0.38) * headBoost * coreFeather;
    float alpha = clamp(vAlpha * coreFeather * 0.88, 0.0, 0.86);
    if (alpha < 0.015) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

export const SpacetimeWater3D: React.FC<SpacetimeWater3DProps> = ({
  onProjectBitfield,
  onClose,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);

  const [pattern, setPattern] = useState<WaterPatternKind>('minkowski-ripples');
  const [tool, setTool] = useState<WaterTool>('orbit');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('angle');
  const [waveSpeedC, setWaveSpeedC] = useState<number>(1.0);
  const gravityLensing = 0.68;
  const [flowDrive, setFlowDrive] = useState<number>(0.95);
  const [waterLevel, setWaterLevelState] = useState<number>(0.65);
  const [walkerDiving, setWalkerDivingState] = useState<boolean>(false);
  const [showField, setShowField] = useState<boolean>(false);
  const [interiorMode, setInteriorMode] = useState<InteriorEngineeringMode>('full');
  const [dimWarp, setDimWarp] = useState<number>(0.85);
  const [interiorDiag, setInteriorDiag] = useState<{ tauRate: number; currentSpeedMs: number }>({
    tauRate: 0.84,
    currentSpeedMs: 0.54,
  });
  const [walkerEnabled, setWalkerEnabled] = useState<boolean>(true);
  const [fishEnabled, setFishEnabled] = useState<boolean>(true);
  const [running, setRunning] = useState<boolean>(true);
  const [dockExpanded, setDockExpanded] = useState<boolean>(true);
  const [metrics, setMetrics] = useState<WaterMetrics>({
    tick: 0,
    avgWaveAmp: 0,
    peakWaveAmp: 0,
    avgFlowSpeed: 0,
    causticEnergy: 0,
    foamCoveragePct: 0,
    avgDilation: 1,
    rockCount: 0,
    waterLevelM: 2.30,
    avgDepthM: 2.12,
    walkerSubmersionPct: 80,
    walkerPosture: 'swimming',
    walkerBuoyancyN: 564,
    walkingEntropyJK: 0,
    avgTurbidityPct: 0,
    avgTurbulence: 0,
  });

  // Stable refs so React state changes NEVER tear down the WebGL renderer or reset camera
  const waterSimRef = useRef<SpacetimeWaterState>(
    createSpacetimeWater({
      pattern: 'minkowski-ripples',
      waveSpeedC: 1.0,
      gravityLensing: 0.68,
      flowDrive: 0.95,
      waterLevel: 0.65,
    })
  );
  const interiorRef = useRef<SpacetimeWaterInteriorState>(
    createSpacetimeWaterInterior(waterSimRef.current, { mode: 'full', dimWarp: 0.85 })
  );
  const fishSimRef = useRef<SpacetimeWaterFishState>(
    createSpacetimeWaterFish(waterSimRef.current, true)
  );
  const runningRef = useRef<boolean>(running);
  const toolRef = useRef<WaterTool>(tool);
  const showFieldRef = useRef<boolean>(showField);
  const rebuildSculptureRef = useRef<((pat: WaterPatternKind) => void) | null>(null);
  const setPresetTargetRef = useRef<((preset: CameraPreset) => void) | null>(null);
  const syncTexRef = useRef<(() => void) | null>(null);

  runningRef.current = running;
  toolRef.current = tool;
  showFieldRef.current = showField;

  // Initialize Three.js scene ONCE
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    const width = Math.max(320, container.clientWidth);
    const height = Math.max(260, container.clientHeight);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: false,
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.04;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.touchAction = 'none';
    renderer.domElement.dataset.testid = 'spacetime-water-3d-canvas';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0xdfe8f0);
    scene.fog = new THREE.FogExp2(0xdfe8f0, 0.022);

    // Mandatory Studio PBR environment map on every device (URP calibrated specular response)
    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envRT.texture;
    scene.environmentIntensity = 0.56;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 140);
    camera.position.set(...CAMERA_PRESETS.angle.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(...CAMERA_PRESETS.angle.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.08;
    controls.minDistance = 6.0;
    controls.maxDistance = 26.0;
    controls.maxPolarAngle = Math.PI * 0.56;
    controls.minPolarAngle = 0.08;
    controls.update();

    let cameraTransitionActive = false;
    controls.addEventListener('start', () => {
      cameraTransitionActive = false;
    });

    setPresetTargetRef.current = (preset: CameraPreset) => {
      const cfg = CAMERA_PRESETS[preset];
      _targetCamPos.set(...cfg.pos);
      _targetLook.set(...cfg.target);
      if (isSoftwareGl) {
        camera.position.copy(_targetCamPos);
        controls.target.copy(_targetLook);
        controls.update();
        cameraTransitionActive = false;
      } else {
        cameraTransitionActive = true;
      }
    };

    // Warm / Cool Architectural Studio Daylight Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xd2e5fa, 0x8d8270, 0.58);
    scene.add(hemiLight);

    const sunDir = new THREE.Vector3(10, 12, 6).normalize();
    const keyLight = new THREE.DirectionalLight(0xfff1d6, 1.48);
    keyLight.position.copy(sunDir).multiplyScalar(18);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 42;
    keyLight.shadow.camera.left = -9;
    keyLight.shadow.camera.right = 9;
    keyLight.shadow.camera.top = 9;
    keyLight.shadow.camera.bottom = -9;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x88b4e8, 0.56);
    rimLight.position.set(-10, 7, -9);
    scene.add(rimLight);

    // URP Physically-Inspired Rayleigh/Mie Atmospheric Sky Dome with Solar Corona & High Cirrus
    const skyGeo = new THREE.SphereGeometry(68, 28, 18);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uSunDir: { value: sunDir.clone() },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uSunDir;
        varying vec3 vDir;
        float hash21(vec2 p) {
          p = fract(p * vec2(127.1, 311.7));
          p += dot(p, p + 34.53);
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
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 horizon = vec3(0.91, 0.935, 0.956);
          vec3 mid = vec3(0.56, 0.76, 0.93);
          vec3 zenith = vec3(0.28, 0.54, 0.82);
          vec3 col = mix(horizon, mid, smoothstep(0.0, 0.34, h));
          col = mix(col, zenith, smoothstep(0.30, 0.92, h));

          // Mie forward-scatter solar corona & warm horizon scatter
          float sunAmt = max(dot(d, normalize(uSunDir)), 0.0);
          col += vec3(1.0, 0.95, 0.85) * (pow(sunAmt, 12.0) * 0.24 + pow(sunAmt, 96.0) * 0.52);

          // Soft sunlit high-altitude cirrus wisps
          if (d.y > 0.06) {
            vec2 cloudUv = d.xz / (d.y + 0.24) * 1.4;
            float c1 = vnoise(cloudUv * 2.1);
            float c2 = vnoise(cloudUv * 4.7 + vec2(3.1, 1.7));
            float cirrus = smoothstep(0.54, 0.86, c1 * 0.62 + c2 * 0.38) * smoothstep(0.06, 0.32, d.y);
            col = mix(col, vec3(0.98, 0.985, 0.995), cirrus * 0.26);
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    scene.add(skyDome);

    // Procedural travertine & brushed brass materials (varied roughness >= 0.25)
    const maxAniso = renderer.capabilities.getMaxAnisotropy();
    const stoneTextures = createTravertineTextures(maxAniso);
    stoneTextures.map.repeat.set(8, 8);
    stoneTextures.bumpMap.repeat.set(8, 8);

    const plazaMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: stoneTextures.map,
      bumpMap: stoneTextures.bumpMap,
      bumpScale: 0.03,
      roughness: 0.84,
      metalness: 0.02,
    });

    const copingMat = new THREE.MeshStandardMaterial({
      color: 0xc2b6a2,
      bumpMap: stoneTextures.bumpMap,
      bumpScale: 0.028,
      roughness: 0.76,
      metalness: 0.04,
    });

    const darkStoneMat = new THREE.MeshStandardMaterial({
      color: 0x58544d,
      bumpMap: stoneTextures.bumpMap,
      bumpScale: 0.03,
      roughness: 0.8,
      metalness: 0.08,
    });

    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xb88940,
      roughness: 0.24,
      metalness: 0.88,
    });

    // Sunlit Travertine Studio Terrace beneath the open 3D Water Cuboid plinth
    const floorY = WATER_FLOOR_Y;
    const courtyardY = floorY - 0.54;
    const courtyardFloor = new THREE.Mesh(new THREE.BoxGeometry(74, 0.36, 74), plazaMat);
    courtyardFloor.position.set(0, courtyardY - 0.18, 0);
    courtyardFloor.receiveShadow = true;
    scene.add(courtyardFloor);

    // Sculpted Open Architectural Plinth + Slim Brushed-Brass 3D Water Cuboid Frame
    // (Leaves all 4 vertical water faces completely glass-clear & unobstructed for side cutaway viewing!)
    const basinGroup = new THREE.Group();

    // 1. Recessed dark basalt shadow-reveal base resting flush on courtyard
    const revealPlinth = new THREE.Mesh(
      new THREE.BoxGeometry(POOL_SIZE + 0.12, 0.22, POOL_SIZE + 0.12),
      darkStoneMat
    );
    revealPlinth.position.set(0, courtyardY + 0.11, 0);
    revealPlinth.castShadow = true;
    revealPlinth.receiveShadow = true;
    basinGroup.add(revealPlinth);

    // 2. Main travertine seabed plinth slab flush with WATER_FLOOR_Y
    const seabedTextures = createTravertineTextures(maxAniso);
    seabedTextures.map.repeat.set(3, 3);
    seabedTextures.bumpMap.repeat.set(3, 3);
    const seabedMat = new THREE.MeshStandardMaterial({
      color: 0xd8d1c2,
      map: seabedTextures.map,
      bumpMap: seabedTextures.bumpMap,
      bumpScale: 0.025,
      roughness: 0.78,
      metalness: 0.03,
    });
    const basinFloor = new THREE.Mesh(
      new THREE.BoxGeometry(POOL_SIZE + 0.44, 0.32, POOL_SIZE + 0.44),
      seabedMat
    );
    basinFloor.position.set(0, floorY - 0.16, 0);
    basinFloor.castShadow = true;
    basinFloor.receiveShadow = true;
    basinGroup.add(basinFloor);

    // 3. Slim brushed-brass bottom perimeter datum rails hugging the 3D water cuboid base
    const railThick = 0.065;
    const railOff = POOL_HALF + 0.04;
    const bottomRails: Array<{ pos: [number, number, number]; size: [number, number, number] }> = [
      { pos: [0, floorY + 0.02, -railOff], size: [POOL_SIZE + 0.14, railThick, railThick] },
      { pos: [0, floorY + 0.02, railOff], size: [POOL_SIZE + 0.14, railThick, railThick] },
      { pos: [-railOff, floorY + 0.02, 0], size: [railThick, railThick, POOL_SIZE + 0.14] },
      { pos: [railOff, floorY + 0.02, 0], size: [railThick, railThick, POOL_SIZE + 0.14] },
    ];
    for (const r of bottomRails) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(...r.size), brassMat);
      rail.position.set(...r.pos);
      basinGroup.add(rail);
    }

    // 4. Four ultra-slim brushed-brass vertical corner tension posts with 0.5m depth-gauge rings
    const postHeight = WATER_MAX_DEPTH_M + 0.12;
    const cornerOff = POOL_HALF + 0.045;
    const corners: Array<[number, number]> = [
      [-cornerOff, -cornerOff],
      [cornerOff, -cornerOff],
      [-cornerOff, cornerOff],
      [cornerOff, cornerOff],
    ];
    for (const [cx, cz] of corners) {
      const postGroup = new THREE.Group();
      postGroup.position.set(cx, floorY, cz);

      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.08, 0.18), darkStoneMat);
      foot.position.y = 0.04;
      postGroup.add(foot);

      const rod = new THREE.Mesh(
        new THREE.CylinderGeometry(0.036, 0.042, postHeight, 12),
        brassMat
      );
      rod.position.y = postHeight * 0.5;
      rod.castShadow = true;
      postGroup.add(rod);

      // Meter graduation collars every 0.5m along the cuboid's vertical depth gauge
      for (let dm = 0.5; dm <= 3.0; dm += 0.5) {
        const tickRing = new THREE.Mesh(
          new THREE.CylinderGeometry(0.062, 0.062, 0.024, 12),
          dm % 1.0 === 0 ? brassMat : darkStoneMat
        );
        tickRing.position.y = dm;
        postGroup.add(tickRing);
      }

      const finial = new THREE.Mesh(new THREE.SphereGeometry(0.062, 12, 10), brassMat);
      finial.position.y = postHeight + 0.03;
      postGroup.add(finial);

      basinGroup.add(postGroup);
    }
    scene.add(basinGroup);

    // Dynamic Pattern Sculptures container
    let sculptureGroup: THREE.Group | null = null;
    const mountSculptures = (pat: WaterPatternKind) => {
      if (sculptureGroup) {
        sculptureGroup.traverse((child) => {
          if (child instanceof THREE.Mesh) {
            child.geometry.dispose();
          }
        });
        scene.remove(sculptureGroup);
      }
      sculptureGroup = buildPatternSculptures(pat, copingMat, darkStoneMat, brassMat);
      scene.add(sculptureGroup);
    };
    mountSculptures(waterSimRef.current.pattern);
    rebuildSculptureRef.current = mountSculptures;

    // Live 128x128 Spacetime Water DataTexture
    const simInit = waterSimRef.current;
    // Warm up 22 ticks so the initial frame displays lush interference ripples & caustics
    for (let i = 0; i < 22; i++) {
      stepSpacetimeWater(simInit);
    }

    const waterTex = new THREE.DataTexture(
      simInit.rgbaBuffer,
      WATER_GRID,
      WATER_GRID,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    waterTex.minFilter = THREE.LinearFilter;
    waterTex.magFilter = THREE.LinearFilter;
    waterTex.wrapS = THREE.ClampToEdgeWrapping;
    waterTex.wrapT = THREE.ClampToEdgeWrapping;
    waterTex.needsUpdate = true;

    const physicsTex = new THREE.DataTexture(
      simInit.physicsRgbaBuffer,
      WATER_GRID,
      WATER_GRID,
      THREE.RGBAFormat,
      THREE.UnsignedByteType
    );
    physicsTex.minFilter = THREE.LinearFilter;
    physicsTex.magFilter = THREE.LinearFilter;
    physicsTex.wrapS = THREE.ClampToEdgeWrapping;
    physicsTex.wrapT = THREE.ClampToEdgeWrapping;
    physicsTex.needsUpdate = true;

    syncTexRef.current = () => {
      waterTex.image.data = waterSimRef.current.rgbaBuffer;
      waterTex.needsUpdate = true;
      physicsTex.image.data = waterSimRef.current.physicsRgbaBuffer;
      physicsTex.needsUpdate = true;
    };

    const patternToInt = (pat: WaterPatternKind): number =>
      pat === 'minkowski-ripples' ? 0 : pat === 'phase-vortex' ? 1 : pat === 'trabecular-channel' ? 2 : 3;

    // --- Volumetric 3D Water Cuboid (Top Wave Surface + 4 Watertight Wave-Synced Vertical Walls) ---
    const waterGeo = new THREE.PlaneGeometry(POOL_SIZE, POOL_SIZE, WATER_SEGS, WATER_SEGS);
    waterGeo.rotateX(-Math.PI / 2);

    const waterMat = new THREE.ShaderMaterial({
      uniforms: {
        uWaterTex: { value: waterTex },
        uPhysicsTex: { value: physicsTex },
        uTime: { value: 0 },
        uWaveScale: { value: 0.34 },
        uFlowDrive: { value: simInit.flowDrive },
        uSunDir: { value: sunDir.clone() },
        uSunColor: { value: new THREE.Color(0xfff5e2) },
        uShowField: { value: showFieldRef.current ? 1.0 : 0.0 },
        uPatternId: { value: patternToInt(simInit.pattern) },
      },
      vertexShader: WATER_VERTEX_SHADER,
      fragmentShader: WATER_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });

    const waterMesh = new THREE.Mesh(waterGeo, waterMat);
    waterMesh.position.y = simInit.waterLevel;
    waterMesh.renderOrder = 4;
    scene.add(waterMesh);

    // URP Live Projected Underwater RGB Caustic Shimmer directly on the travertine seabed
    const seabedCausticGeo = new THREE.PlaneGeometry(POOL_SIZE * 0.994, POOL_SIZE * 0.994);
    seabedCausticGeo.rotateX(-Math.PI / 2);
    const seabedCausticMat = new THREE.ShaderMaterial({
      uniforms: {
        uWaterTex: { value: waterTex },
        uPhysicsTex: { value: physicsTex },
        uTime: { value: 0 },
        uSunColor: { value: new THREE.Color(0xfff5e2) },
      },
      vertexShader: SEABED_CAUSTIC_VERTEX_SHADER,
      fragmentShader: SEABED_CAUSTIC_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const seabedCausticMesh = new THREE.Mesh(seabedCausticGeo, seabedCausticMat);
    seabedCausticMesh.position.y = floorY + 0.014;
    seabedCausticMesh.renderOrder = 0;
    scene.add(seabedCausticMesh);

    // 4 Vertical Water Cuboid Side Walls (Back inner volume + Front optical cutaway shell)
    const waterSideGeo = buildWaterCuboidSideGeometry(POOL_SIZE, WATER_SEGS);
    const makeSideMat = (isFrontPass: boolean) =>
      new THREE.ShaderMaterial({
        uniforms: {
          uWaterTex: { value: waterTex },
          uPhysicsTex: { value: physicsTex },
          uTime: { value: 0 },
          uWaveScale: { value: 0.34 },
          uFlowDrive: { value: simInit.flowDrive },
          uSunDir: { value: sunDir.clone() },
          uSunColor: { value: new THREE.Color(0xfff5e2) },
          uShowField: { value: showFieldRef.current ? 1.0 : 0.0 },
          uPatternId: { value: patternToInt(simInit.pattern) },
          uFloorY: { value: WATER_FLOOR_Y },
          uWaterLevel: { value: simInit.waterLevel },
          uIsFrontPass: { value: isFrontPass ? 1.0 : 0.0 },
          uWarp: { value: interiorRef.current.dimWarp },
        },
        vertexShader: WATER_SIDE_VERTEX_SHADER,
        fragmentShader: WATER_SIDE_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: isFrontPass ? THREE.FrontSide : THREE.BackSide,
      });

    const waterSideBackMat = makeSideMat(false);
    const waterSideFrontMat = makeSideMat(true);

    const waterSideBackMesh = new THREE.Mesh(waterSideGeo, waterSideBackMat);
    waterSideBackMesh.renderOrder = 2;
    scene.add(waterSideBackMesh);

    const waterSideFrontMesh = new THREE.Mesh(waterSideGeo, waterSideFrontMat);
    waterSideFrontMesh.renderOrder = 3;
    scene.add(waterSideFrontMesh);

    // --- Interactive Physical 3D Entities: Submergible Walker, Sinking Stones, Floating Wood & Droplets/Bubbles ---
    const walkerRig = createWadingPerson(brassMat);
    scene.add(walkerRig.root);

    const rockGeos = [0, 1, 2, 3].map((v) => createRockGeometry(v));
    const woodCrateGeo = new THREE.BoxGeometry(1.55, 1.15, 1.55);
    const dryRockMat = new THREE.MeshStandardMaterial({
      color: 0x7d766b,
      bumpMap: stoneTextures.bumpMap,
      bumpScale: 0.035,
      roughness: 0.86,
      metalness: 0.04,
    });
    const wetRockMat = new THREE.MeshStandardMaterial({
      color: 0x45494c,
      bumpMap: stoneTextures.bumpMap,
      bumpScale: 0.025,
      roughness: 0.34,
      metalness: 0.12,
    });
    const woodFloatMat = new THREE.MeshStandardMaterial({
      color: 0xb67b43,
      roughness: 0.72,
      metalness: 0.02,
    });

    const rockMeshes: THREE.Mesh[] = [];
    const splashRings: THREE.Mesh[] = [];
    const ringGeo = new THREE.RingGeometry(0.18, 0.34, 24);
    ringGeo.rotateX(-Math.PI / 2);

    for (let i = 0; i < 14; i++) {
      const rMesh = new THREE.Mesh(rockGeos[i % 4], dryRockMat);
      rMesh.castShadow = true;
      rMesh.receiveShadow = true;
      rMesh.visible = false;
      scene.add(rMesh);
      rockMeshes.push(rMesh);

      const sMat = new THREE.MeshBasicMaterial({
        color: 0xf4f9fb,
        transparent: true,
        opacity: 0,
        depthWrite: false,
      });
      const sRing = new THREE.Mesh(ringGeo, sMat);
      sRing.position.y = simInit.waterLevel + 0.035;
      sRing.renderOrder = 4;
      sRing.visible = false;
      scene.add(sRing);
      splashRings.push(sRing);
    }

    // Instanced 3D glistening liquid crown splash droplets & rising underwater air bubbles (96 pooled instances)
    const dropletGeo = new THREE.SphereGeometry(0.055, 8, 6);
    const dropletMat = new THREE.MeshStandardMaterial({
      color: 0xdff4fa,
      roughness: 0.1,
      metalness: 0.12,
      transparent: true,
      opacity: 0.86,
    });
    const dropletInstanced = new THREE.InstancedMesh(dropletGeo, dropletMat, 96);
    dropletInstanced.frustumCulled = false;
    dropletInstanced.renderOrder = 5;
    for (let i = 0; i < 96; i++) {
      _dummyPos.set(0, -20, 0);
      _dummyScale.set(0.001, 0.001, 0.001);
      _dummyQuat.identity();
      _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
      dropletInstanced.setMatrixAt(i, _dummyMatrix);
    }
    dropletInstanced.instanceMatrix.needsUpdate = true;
    scene.add(dropletInstanced);

    // --- Diffused Spatio-Temporal 3D Oceanic Currents INSIDE the 3D Water Cuboid ---
    // No rigid metal cages: the 4D metric & proper-time phase diffuse organically into perpetual ocean flow!
    const interiorInit = interiorRef.current;
    const interiorGroup = new THREE.Group();
    scene.add(interiorGroup);

    // Layer A: 44 Continuous Flowing Volumetric 3D Ocean Current Stream-Ribbons (feathered liquid ribbons)
    const ribbonGeo = new THREE.BufferGeometry();
    const ribbonPosAttr = new THREE.BufferAttribute(interiorInit.ribbonMeshPositions, 3);
    const ribbonColAttr = new THREE.BufferAttribute(interiorInit.ribbonMeshColors, 3);
    const ribbonUvAttr = new THREE.BufferAttribute(interiorInit.ribbonMeshUvs, 2);
    const ribbonAlphaAttr = new THREE.BufferAttribute(interiorInit.ribbonMeshAlphas, 1);
    ribbonGeo.setAttribute('position', ribbonPosAttr);
    ribbonGeo.setAttribute('aColor', ribbonColAttr);
    ribbonGeo.setAttribute('uv', ribbonUvAttr);
    ribbonGeo.setAttribute('aAlpha', ribbonAlphaAttr);
    ribbonGeo.setIndex(new THREE.BufferAttribute(interiorInit.ribbonMeshIndices, 1));
    const ribbonMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
      },
      vertexShader: CURRENT_RIBBON_VERTEX_SHADER,
      fragmentShader: CURRENT_RIBBON_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ribbonMesh = new THREE.Mesh(ribbonGeo, ribbonMat);
    ribbonMesh.frustumCulled = false;
    ribbonMesh.renderOrder = 1;
    interiorGroup.add(ribbonMesh);

    // Layer B: 3 Stratified Undulating Internal Ocean Current & Thermocline Shear Veils
    const strataGroup = new THREE.Group();
    interiorGroup.add(strataGroup);
    const stratumFracs = [0.24, 0.52, 0.78];
    const stratumGeo = new THREE.PlaneGeometry(POOL_SIZE * 0.96, POOL_SIZE * 0.96, 36, 36);
    stratumGeo.rotateX(-Math.PI / 2);
    const stratumMats: THREE.ShaderMaterial[] = [];
    const stratumMeshes: THREE.Mesh[] = [];

    for (let sIdx = 0; sIdx < stratumFracs.length; sIdx++) {
      const frac = stratumFracs[sIdx];
      const sMat = new THREE.ShaderMaterial({
        uniforms: {
          uWaterTex: { value: waterTex },
          uTime: { value: 0 },
          uPhaseXW: { value: interiorInit.phaseXW },
          uPhaseZW: { value: interiorInit.phaseZW },
          uLayerFrac: { value: frac },
          uWarp: { value: interiorInit.dimWarp },
          uPatternId: { value: patternToInt(simInit.pattern) },
        },
        vertexShader: CURRENT_STRATUM_VERTEX_SHADER,
        fragmentShader: CURRENT_STRATUM_FRAGMENT_SHADER,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const sMesh = new THREE.Mesh(stratumGeo, sMat);
      sMesh.renderOrder = 1;
      strataGroup.add(sMesh);
      stratumMats.push(sMat);
      stratumMeshes.push(sMesh);
    }

    // Hook pattern rebuild so internal current ribbons re-seed smoothly for the new ocean regime
    const origMountSculptures = mountSculptures;
    rebuildSculptureRef.current = (pat: WaterPatternKind) => {
      origMountSculptures(pat);
      resetInteriorForPattern(interiorRef.current, waterSimRef.current);
    };

    // Layer C: 240 Suspended 3D Oceanic Drift Motes / Micro-Current Filaments
    const tracerGeo = new THREE.CapsuleGeometry(0.025, 0.115, 4, 6);
    const tracerMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.90,
      depthWrite: false,
    });
    const tracerInstanced = new THREE.InstancedMesh(tracerGeo, tracerMat, TRACER_COUNT);
    tracerInstanced.frustumCulled = false;
    tracerInstanced.renderOrder = 1;
    for (let i = 0; i < TRACER_COUNT; i++) {
      _tmpColor.setRGB(0.45, 0.90, 0.96);
      tracerInstanced.setColorAt(i, _tmpColor);
    }
    if (tracerInstanced.instanceColor) tracerInstanced.instanceColor.needsUpdate = true;
    interiorGroup.add(tracerInstanced);

    // Layer D: Current-Advected 3D Submerged Explorer Turbulent Wake Trail
    const worldlinePositions = new Float32Array(WORLDLINE_MAX * 3);
    const worldlineGeo = new THREE.BufferGeometry();
    const worldlinePosAttr = new THREE.BufferAttribute(worldlinePositions, 3);
    worldlineGeo.setAttribute('position', worldlinePosAttr);
    worldlineGeo.setDrawRange(0, 0);
    const worldlineMat = new THREE.LineBasicMaterial({
      color: 0xa4eef4,
      transparent: true,
      opacity: 0.64,
      depthWrite: false,
    });
    const worldlineLine = new THREE.Line(worldlineGeo, worldlineMat);
    worldlineLine.frustumCulled = false;
    worldlineLine.renderOrder = 1;
    interiorGroup.add(worldlineLine);

    // --- 38 GPU-Instanced Sculpted 3D Marine Fish (1 Single Draw Call, GPU S-Curve Swim Shader) ---
    const fishInit = fishSimRef.current;
    const fishGeo = createSculptedFishGeometry();
    const fishPhases = new Float32Array(FISH_COUNT);
    const fishSpeciesArr = new Float32Array(FISH_COUNT);
    const fishSeeds = new Float32Array(FISH_COUNT);
    for (let i = 0; i < FISH_COUNT; i++) {
      fishPhases[i] = fishInit.fishes[i]?.swimPhase ?? 0;
      fishSpeciesArr[i] = fishInit.fishes[i]?.speciesIndex ?? 0;
      fishSeeds[i] = (i * 0.6180339887) % 1;
    }
    const fishPhaseAttr = new THREE.InstancedBufferAttribute(fishPhases, 1);
    fishPhaseAttr.setUsage(THREE.DynamicDrawUsage);
    fishGeo.setAttribute('aSwimPhase', fishPhaseAttr);
    fishGeo.setAttribute('aSpecies', new THREE.InstancedBufferAttribute(fishSpeciesArr, 1));
    fishGeo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(fishSeeds, 1));

    const fishMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uWaterLevel: { value: simInit.waterLevel },
        uSunDir: { value: sunDir.clone() },
        uSunColor: { value: new THREE.Color(0xfff5e2) },
      },
      vertexShader: FISH_VERTEX_SHADER,
      fragmentShader: FISH_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: true,
      side: THREE.DoubleSide,
    });

    const fishInstanced = new THREE.InstancedMesh(fishGeo, fishMat, FISH_COUNT);
    fishInstanced.frustumCulled = false;
    fishInstanced.renderOrder = 1;
    scene.add(fishInstanced);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    // Raycast Pointer Interaction (Orbit click = Ripple/Walk, Drop Rock tool = Drop falling stone, Draw Wake = Freehand wake)
    let pointerDown = false;
    let pointerMoved = false;
    let lastWakeUv: { u: number; v: number } | null = null;

    const getWaterUv = (clientX: number, clientY: number): { u: number; v: number } | null => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return null;
      _ndc.set(
        ((clientX - rect.left) / rect.width) * 2 - 1,
        -((clientY - rect.top) / rect.height) * 2 + 1
      );
      _raycaster.setFromCamera(_ndc, camera);
      if (!_raycaster.ray.intersectPlane(_waterPlane, _hitPoint)) return null;
      const u = (_hitPoint.x + POOL_HALF) / POOL_SIZE;
      const v = (_hitPoint.z + POOL_HALF) / POOL_SIZE;
      if (u < 0.01 || u > 0.99 || v < 0.01 || v > 0.99) return null;
      return { u, v };
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.button !== 0) return;
      pointerDown = true;
      pointerMoved = false;
      const uv = getWaterUv(e.clientX, e.clientY);
      if (toolRef.current === 'wake' && uv) {
        controls.enabled = false;
        lastWakeUv = uv;
        injectWaterImpulse(waterSimRef.current, uv.u, uv.v, 0.04, 0.72);
        syncTexRef.current?.();
      } else if (toolRef.current === 'rock' && uv) {
        controls.enabled = false;
        spawnFallingRock(waterSimRef.current, uv.u, uv.v);
        setMetrics(computeWaterMetrics(waterSimRef.current));
      } else {
        controls.enabled = true;
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!pointerDown) return;
      pointerMoved = true;
      if (toolRef.current !== 'wake') return;
      const uv = getWaterUv(e.clientX, e.clientY);
      if (uv && lastWakeUv) {
        stampWaterWake(waterSimRef.current, lastWakeUv.u, lastWakeUv.v, uv.u, uv.v, 0.78);
        lastWakeUv = uv;
        syncTexRef.current?.();
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (!pointerDown) return;
      pointerDown = false;
      lastWakeUv = null;
      controls.enabled = toolRef.current === 'orbit';
      // Quick click in Orbit mode drops a tactile circular ripple & gently beckons the walker!
      if (!pointerMoved && toolRef.current === 'orbit') {
        const uv = getWaterUv(e.clientX, e.clientY);
        if (uv) {
          injectWaterImpulse(waterSimRef.current, uv.u, uv.v, 0.05, 0.85);
          if (waterSimRef.current.walker.enabled) {
            setWalkerTarget(waterSimRef.current, uv.u, uv.v);
          }
          syncTexRef.current?.();
        }
      }
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    // ResizeObserver keeps 3D viewport sharp inside the modal
    const resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(260, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      }
    });
    resizeObserver.observe(container);

    // Simulation + Render Loop (Software-WebGL uses WebGL2 fenceSync afterDraw, GPU uses rAF)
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

    const syncEntitiesToScene = (sim: SpacetimeWaterState) => {
      // Sync dynamic water surface level & raycast plane
      waterMesh.position.y = sim.waterLevel;
      _waterPlane.constant = -sim.waterLevel;

      // 1. Update articulated submergible walker pose, buoyancy & swimming kinematics
      const w = sim.walker;
      walkerRig.root.visible = w.enabled;
      if (w.enabled) {
        const wx = (w.u - 0.5) * POOL_SIZE;
        const wz = (w.v - 0.5) * POOL_SIZE;
        walkerRig.root.position.set(wx, w.footY, wz);
        walkerRig.root.rotation.y = Math.PI / 2 - w.yaw;

        const stride = Math.sin(w.stridePhase);
        const swimBlend =
          w.posture === 'submerged' ? 1.0 : w.posture === 'swimming' ? 0.68 : w.submersionRatio * 0.25;
        walkerRig.bodyPivot.position.y = w.bobY;
        walkerRig.bodyPivot.rotation.x = 0.08 + swimBlend * 0.82;
        walkerRig.bodyPivot.rotation.z = stride * (0.045 + swimBlend * 0.06);

        // Articulated legs: high-knee wading against drag -> flutter kick when swimming/submerged
        const kickAmp = 0.46 + swimBlend * 0.22;
        walkerRig.leftHip.rotation.x = stride * kickAmp;
        walkerRig.rightHip.rotation.x = -stride * kickAmp;
        walkerRig.leftKnee.rotation.x = Math.max(0, -stride) * (0.58 - swimBlend * 0.22);
        walkerRig.rightKnee.rotation.x = Math.max(0, stride) * (0.58 - swimBlend * 0.22);

        // Arms: wide balance when wading -> breaststroke / treading sweep when swimming or diving!
        const armAmp = 0.36 + swimBlend * 0.55;
        walkerRig.leftShoulder.rotation.x = -stride * armAmp - swimBlend * 0.45;
        walkerRig.rightShoulder.rotation.x = stride * armAmp - swimBlend * 0.45;
        walkerRig.leftShoulder.rotation.z = -0.18 - swimBlend * 0.36;
        walkerRig.rightShoulder.rotation.z = 0.18 + swimBlend * 0.36;
      }

      // 2. Update pooled sinking stones & buoyant floating wood blocks + surface splash rings
      for (let i = 0; i < rockMeshes.length; i++) {
        const mesh = rockMeshes[i];
        const ring = splashRings[i];
        const rock = sim.rocks[i];
        if (!rock) {
          mesh.visible = false;
          ring.visible = false;
          continue;
        }
        mesh.visible = true;
        if (rock.material === 'wood') {
          mesh.geometry = woodCrateGeo;
          mesh.material = woodFloatMat;
        } else {
          mesh.geometry = rockGeos[rock.variant % 4];
          mesh.material = rock.phase === 'falling' ? dryRockMat : wetRockMat;
        }
        mesh.position.set(rock.x, rock.y, rock.z);
        mesh.rotation.set(rock.rotX, rock.rotY, rock.rotZ);
        mesh.scale.setScalar(rock.radius);

        if (rock.splashTimer > 0) {
          ring.visible = true;
          const progress = 1.0 - rock.splashTimer / 0.65;
          const s = 0.65 + progress * 3.8;
          ring.position.set(rock.x, sim.waterLevel + 0.035, rock.z);
          ring.scale.set(s, 1, s);
          (ring.material as THREE.MeshBasicMaterial).opacity = (1.0 - progress) * 0.65;
        } else {
          ring.visible = false;
        }
      }

      // 3. Update instanced 3D crown splash droplets & rising underwater air bubbles
      let anyDropChanged = false;
      for (let i = 0; i < sim.droplets.length; i++) {
        const d = sim.droplets[i];
        if (!d.active) {
          _dummyPos.set(0, -20, 0);
          _dummyScale.set(0.001, 0.001, 0.001);
          _dummyQuat.identity();
        } else {
          anyDropChanged = true;
          _dummyPos.set(d.x, d.y, d.z);
          const speed = Math.hypot(d.vx, d.vy, d.vz);
          if (d.kind === 'bubble') {
            _dummyQuat.identity();
            _dummyScale.setScalar(d.scale * 1.15);
          } else {
            if (speed > 0.1) {
              _velDir.set(d.vx / speed, d.vy / speed, d.vz / speed);
              _dummyQuat.setFromUnitVectors(_upAxis, _velDir);
            } else {
              _dummyQuat.identity();
            }
            const stretch = Math.min(2.4, 1.0 + speed * 0.22);
            _dummyScale.set(d.scale, d.scale * stretch, d.scale);
          }
        }
        _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
        dropletInstanced.setMatrixAt(i, _dummyMatrix);
      }
      if (anyDropChanged || sim.rocks.length > 0 || w.submersionRatio > 0.7) {
        dropletInstanced.instanceMatrix.needsUpdate = true;
      }

      // 4. Sync Diffused 4D-Coupled 3D Ocean Currents INSIDE the 3D Water Cuboid
      const interior = interiorRef.current;
      const isOff = interior.mode === 'off';
      interiorGroup.visible = !isOff;
      if (!isOff) {
        const showStreams = interior.mode === 'full' || interior.mode === 'streams';
        const showStrata = interior.mode === 'full' || interior.mode === 'strata';
        ribbonMesh.visible = showStreams;
        strataGroup.visible = showStrata;

        if (showStreams) {
          ribbonPosAttr.needsUpdate = true;
          ribbonColAttr.needsUpdate = true;
          ribbonAlphaAttr.needsUpdate = true;
          ribbonMat.uniforms.uTime.value = sim.simTime;
        }

        if (showStrata) {
          const colHeight = Math.max(0.35, sim.waterLevel - WATER_FLOOR_Y);
          const patId = patternToInt(sim.pattern);
          for (let sIdx = 0; sIdx < stratumMeshes.length; sIdx++) {
            const frac = stratumFracs[sIdx];
            stratumMeshes[sIdx].position.y = WATER_FLOOR_Y + colHeight * frac;
            const u = stratumMats[sIdx].uniforms;
            u.uTime.value = sim.simTime;
            u.uPhaseXW.value = interior.phaseXW;
            u.uPhaseZW.value = interior.phaseZW;
            u.uWarp.value = interior.dimWarp;
            u.uPatternId.value = patId;
          }
        }

        // Update 240 suspended 3D oceanic drift motes oriented along local 3D current velocity
        for (let i = 0; i < interior.tracers.length; i++) {
          const tr = interior.tracers[i];
          _dummyPos.set(tr.x, tr.y, tr.z);
          const spd = Math.hypot(tr.vx, tr.vy, tr.vz);
          if (spd > 0.03) {
            _velDir.set(tr.vx / spd, tr.vy / spd, tr.vz / spd);
            _dummyQuat.setFromUnitVectors(_upAxis, _velDir);
          } else {
            _dummyQuat.identity();
          }
          const stretch = Math.min(2.8, 0.8 + spd * 0.78);
          _dummyScale.set(0.85, stretch, 0.85);
          _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
          tracerInstanced.setMatrixAt(i, _dummyMatrix);

          // Depth + Proper-Time diffused oceanic tint: bright sunlit aqua near surface, sea-teal deep, warm gold hint where τ slows
          const tDil = Math.min(1, Math.max(0, (1.0 - tr.properTimeRate) / 0.52));
          const depthLift = 0.72 + tr.depthFrac * 0.28;
          _tmpColor.setRGB(
            (0.36 + tDil * 0.58) * depthLift,
            (0.88 - tDil * 0.16) * depthLift,
            (0.95 - tDil * 0.58) * depthLift
          );
          tracerInstanced.setColorAt(i, _tmpColor);
        }
        tracerInstanced.instanceMatrix.needsUpdate = true;
        if (tracerInstanced.instanceColor) tracerInstanced.instanceColor.needsUpdate = true;

        // Update current-advected 3D submerged explorer turbulent wake ribbon
        const wlCount = interior.worldlineCount;
        worldlineLine.visible = sim.walker.enabled && wlCount >= 2;
        if (worldlineLine.visible) {
          const startIdx = (interior.worldlineHead - wlCount + WORLDLINE_MAX) % WORLDLINE_MAX;
          for (let k = 0; k < wlCount; k++) {
            const sample = interior.worldline[(startIdx + k) % WORLDLINE_MAX];
            worldlinePositions[k * 3] = sample.x;
            worldlinePositions[k * 3 + 1] = sample.y;
            worldlinePositions[k * 3 + 2] = sample.z;
          }
          worldlinePosAttr.needsUpdate = true;
          worldlineGeo.setDrawRange(0, wlCount);
        }
      }

      // 5. Sync 38 GPU-Instanced Schooling 3D Marine Fish inside the water cuboid
      const fishSim = fishSimRef.current;
      fishInstanced.visible = fishSim.enabled;
      if (fishSim.enabled) {
        for (let i = 0; i < fishSim.fishes.length; i++) {
          const f = fishSim.fishes[i];
          _dummyPos.set(f.x, f.y, f.z);
          _fishEuler.set(f.roll, -f.yaw, f.pitch, 'YZX');
          _dummyQuat.setFromEuler(_fishEuler);
          _dummyScale.setScalar(f.scale);
          _dummyMatrix.compose(_dummyPos, _dummyQuat, _dummyScale);
          fishInstanced.setMatrixAt(i, _dummyMatrix);
          fishPhases[i] = f.swimPhase;
        }
        fishInstanced.instanceMatrix.needsUpdate = true;
        fishPhaseAttr.needsUpdate = true;
      }
    };

    const tick = () => {
      if (disposed) return;
      const now = performance.now();
      const dt = Math.min(0.05, Math.max(0.004, (now - lastTimeMs) / 1000));
      lastTimeMs = now;

      const sim = waterSimRef.current;
      const interior = interiorRef.current;
      const fishSim = fishSimRef.current;
      if (runningRef.current) {
        const substeps = isSoftwareGl ? 3 : 1;
        for (let s = 0; s < substeps; s++) {
          stepSpacetimeWater(sim, 1 / 60);
          stepSpacetimeWaterInterior(interior, sim, 1 / 60);
          stepSpacetimeWaterFish(fishSim, sim, interior, 1 / 60);
        }
        waterTex.image.data = sim.rgbaBuffer;
        waterTex.needsUpdate = true;
        physicsTex.image.data = sim.physicsRgbaBuffer;
        physicsTex.needsUpdate = true;
      }

      syncEntitiesToScene(sim);

      waterMat.uniforms.uTime.value = sim.simTime;
      waterMat.uniforms.uFlowDrive.value = sim.flowDrive;
      waterMat.uniforms.uShowField.value = showFieldRef.current ? 1.0 : 0.0;
      waterMat.uniforms.uPatternId.value = patternToInt(sim.pattern);

      seabedCausticMat.uniforms.uTime.value = sim.simTime;
      fishMat.uniforms.uTime.value = sim.simTime;
      fishMat.uniforms.uWaterLevel.value = sim.waterLevel;

      for (const sMat of [waterSideBackMat, waterSideFrontMat]) {
        sMat.uniforms.uTime.value = sim.simTime;
        sMat.uniforms.uFlowDrive.value = sim.flowDrive;
        sMat.uniforms.uShowField.value = showFieldRef.current ? 1.0 : 0.0;
        sMat.uniforms.uPatternId.value = patternToInt(sim.pattern);
        sMat.uniforms.uWaterLevel.value = sim.waterLevel;
        sMat.uniforms.uWarp.value = interior.mode === 'off' ? 0.0 : interior.dimWarp;
      }

      // Exponentially damped camera preset glide
      if (cameraTransitionActive) {
        camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, 6.5, dt);
        camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, 6.5, dt);
        camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, 6.5, dt);
        controls.target.x = THREE.MathUtils.damp(controls.target.x, _targetLook.x, 6.5, dt);
        controls.target.y = THREE.MathUtils.damp(controls.target.y, _targetLook.y, 6.5, dt);
        controls.target.z = THREE.MathUtils.damp(controls.target.z, _targetLook.z, 6.5, dt);
        if (
          camera.position.distanceTo(_targetCamPos) < 0.04 &&
          controls.target.distanceTo(_targetLook) < 0.04
        ) {
          cameraTransitionActive = false;
        }
      }

      controls.enabled = toolRef.current === 'orbit';
      controls.update();
      renderer.render(scene, camera);

      frameCounter++;
      if (frameCounter >= (isSoftwareGl ? 2 : 8)) {
        frameCounter = 0;
        setMetrics(computeWaterMetrics(sim));
        setInteriorDiag({
          tauRate: interior.meanProperTimeRate,
          currentSpeedMs: interior.meanCurrentSpeedMs,
        });
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }
    };

    // Push initial metrics and kick off loop
    syncEntitiesToScene(simInit);
    setMetrics(computeWaterMetrics(simInit));
    setInteriorDiag({
      tauRate: interiorInit.meanProperTimeRate,
      currentSpeedMs: interiorInit.meanCurrentSpeedMs,
    });
    tick();

    return () => {
      disposed = true;
      window.cancelAnimationFrame(frameId);
      window.clearTimeout(frameId);
      resizeObserver.disconnect();
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      controls.dispose();

      scene.traverse((obj) => {
        if (
          obj instanceof THREE.Mesh ||
          obj instanceof THREE.Line ||
          obj instanceof THREE.LineSegments
        ) {
          obj.geometry.dispose();
          if (Array.isArray(obj.material)) obj.material.forEach((m) => m.dispose());
          else obj.material.dispose();
        }
      });
      stoneTextures.map.dispose();
      stoneTextures.bumpMap.dispose();
      seabedTextures.map.dispose();
      seabedTextures.bumpMap.dispose();
      waterTex.dispose();
      physicsTex.dispose();
      envRT.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, []);

  const handlePatternChange = (nextPattern: WaterPatternKind) => {
    setPattern(nextPattern);
    const nextSim = createSpacetimeWater({
      pattern: nextPattern,
      waveSpeedC,
      gravityLensing,
      flowDrive,
      waterLevel,
    });
    nextSim.walker.enabled = walkerEnabled;
    nextSim.walker.diving = walkerDiving;
    for (let i = 0; i < 18; i++) {
      stepSpacetimeWater(nextSim);
    }
    waterSimRef.current = nextSim;
    fishSimRef.current = createSpacetimeWaterFish(nextSim, fishEnabled);
    rebuildSculptureRef.current?.(nextPattern);
    syncTexRef.current?.();
    setMetrics(computeWaterMetrics(nextSim));
  };

  const handleToggleWalker = () => {
    const next = !walkerEnabled;
    setWalkerEnabled(next);
    waterSimRef.current.walker.enabled = next;
  };

  const handleToggleFish = () => {
    const next = !fishEnabled;
    setFishEnabled(next);
    fishSimRef.current.enabled = next;
  };

  const handleToggleDive = () => {
    const next = !walkerDiving;
    setWalkerDivingState(next);
    setWalkerDiving(waterSimRef.current, next);
    // Automatically ensure deep enough water cuboid column to visibly submerge when Dive is tapped!
    if (next && waterLevel < 0.35) {
      setWaterLevelState(0.65);
      setWaterLevel(waterSimRef.current, 0.65);
    }
  };

  const handleDropRock = () => {
    spawnFallingRock(waterSimRef.current, undefined, undefined, undefined, 'stone');
    setMetrics(computeWaterMetrics(waterSimRef.current));
  };

  const handleDropWood = () => {
    spawnFallingRock(waterSimRef.current, undefined, undefined, undefined, 'wood');
    setMetrics(computeWaterMetrics(waterSimRef.current));
  };

  const handleResetWater = () => {
    handlePatternChange(pattern);
  };

  const handleCycleInteriorMode = () => {
    const idx = INTERIOR_MODE_CYCLE.findIndex((m) => m.id === interiorMode);
    const next = INTERIOR_MODE_CYCLE[(idx + 1) % INTERIOR_MODE_CYCLE.length].id;
    setInteriorMode(next);
    interiorRef.current.mode = next;
  };

  const handleCameraPreset = (nextPreset: CameraPreset) => {
    setCameraPreset(nextPreset);
    setPresetTargetRef.current?.(nextPreset);
  };

  const activePatternLabel =
    PATTERN_OPTIONS.find((p) => p.id === pattern)?.label ?? 'Light-Cone Ripples';
  const activeInteriorLabel =
    INTERIOR_MODE_CYCLE.find((m) => m.id === interiorMode)?.label ?? 'Currents: Full';

  return (
    <div className="relative w-full h-[calc(97dvh-96px)] sm:h-[580px] min-h-[460px] max-h-[760px] bg-[#E8EEF3] overflow-hidden select-none">
      {/* Isolated WebGL Mount Container (never mixes sibling React HUD elements inside) */}
      <div
        ref={mountRef}
        className={`w-full h-full ${
          tool === 'orbit' ? 'cursor-grab active:cursor-grabbing' : 'cursor-crosshair'
        }`}
      />

      {/* Minimal Top-Left Real-Water Physics Badge (Submersion, Buoyancy & Walking Entropy) */}
      <div className="pointer-events-none absolute top-2 left-2 right-2 sm:right-auto sm:max-w-[calc(100%-290px)] sm:top-3 sm:left-3 flex items-center gap-2 px-2.5 py-1 sm:px-3 sm:py-1.5 bg-[rgba(247,245,240,0.92)] border border-[#D5CFC2] rounded-lg shadow-sm overflow-hidden">
        <Waves className="w-3.5 h-3.5 text-[#1B7F9B] shrink-0" />
        <span className="text-[11px] sm:text-xs font-bold text-[#181C22] truncate">{activePatternLabel}</span>
        <span className="text-[#C4BEB0]">|</span>
        <span
          data-testid="water-3d-submersion"
          className="text-[10px] sm:text-[11px] font-mono tabular-nums font-semibold text-[#1B7F9B] shrink-0"
        >
          Sub {metrics.walkerSubmersionPct}% ({metrics.walkerPosture})
        </span>
        <span
          data-testid="water-3d-entropy"
          className="text-[10px] sm:text-[11px] font-mono tabular-nums font-semibold text-[#B45309] shrink-0"
        >
          ΔS {metrics.walkingEntropyJK.toFixed(2)} J/K
        </span>
        <span
          data-testid="water-3d-interior-tau"
          className="hidden lg:inline text-[11px] font-mono tabular-nums font-semibold text-[#156C86] shrink-0"
        >
          · {interiorDiag.currentSpeedMs.toFixed(2)} m/s · τ {interiorDiag.tauRate.toFixed(2)}×
        </span>
        <span data-testid="water-3d-tick" className="sr-only">
          t={metrics.tick}
        </span>
      </div>

      {/* Minimal Top-Right Camera Preset Switcher (Zero occlusion of center 3D basin) */}
      <div className="absolute top-11 right-2 sm:top-3 sm:right-3 flex items-center gap-1 p-0.5 bg-[rgba(247,245,240,0.92)] border border-[#D5CFC2] rounded-lg shadow-sm">
        {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => {
          const active = cameraPreset === key;
          return (
            <button
              key={key}
              type="button"
              data-testid={`water-cam-${key}`}
              aria-pressed={active}
              onClick={() => handleCameraPreset(key)}
              className={`px-2 py-1 text-[11px] font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'bg-[#181C22] text-[#F7F5F0]'
                  : 'text-[#545047] hover:text-[#181C22] hover:bg-[#EFECE4]'
              }`}
            >
              {CAMERA_PRESETS[key].label}
            </button>
          );
        })}
      </div>

      {/* Unified Collapsible Bottom Control Dock (Zero Viewport Occlusion, solid Swiss surface) */}
      <div className="absolute bottom-2 sm:bottom-3 left-1/2 -translate-x-1/2 w-[min(860px,97%)] flex flex-col items-center">
        <button
          type="button"
          data-testid="water-dock-toggle"
          onClick={() => setDockExpanded((v) => !v)}
          className="flex items-center gap-1 px-2.5 py-1 sm:py-0.5 text-[10px] font-semibold text-[#4B473F] bg-[rgba(247,245,240,0.94)] hover:bg-[#EFECE4] border border-b-0 border-[#D5CFC2] rounded-t-md cursor-pointer"
        >
          {dockExpanded ? (
            <>
              <ChevronDown className="w-3 h-3" />
              <span>Hide Controls</span>
            </>
          ) : (
            <>
              <ChevronUp className="w-3 h-3" />
              <span>Show Controls</span>
            </>
          )}
        </button>

        {dockExpanded && (
          <div className="w-full bg-[rgba(247,245,240,0.95)] border border-[#D5CFC2] rounded-xl shadow-lg px-2.5 py-2 sm:px-3.5 sm:py-2.5 flex flex-col gap-2 max-h-[38vh] overflow-y-auto sm:max-h-none sm:overflow-visible">
            {/* Row 1: Spacetime Flow Patterns + Interaction Tool + Field Overlay */}
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-1 flex-wrap">
                {PATTERN_OPTIONS.map((opt) => {
                  const active = pattern === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      data-testid={`water-pattern-${opt.id}`}
                      aria-pressed={active}
                      onClick={() => handlePatternChange(opt.id)}
                      className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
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

              <div className="flex items-center gap-1.5 flex-wrap">
                <div
                  role="group"
                  aria-label="3D water interaction tool"
                  className="flex items-center p-0.5 bg-[#E6E2D7] rounded-md border border-[#D0C9BA]"
                >
                  <button
                    type="button"
                    data-testid="water-tool-orbit"
                    aria-pressed={tool === 'orbit'}
                    onClick={() => setTool('orbit')}
                    className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-xs transition-colors cursor-pointer ${
                      tool === 'orbit'
                        ? 'bg-[#181C22] text-[#F7F5F0]'
                        : 'text-[#5A564D] hover:text-[#181C22]'
                    }`}
                  >
                    <Move3d className="w-3 h-3" />
                    <span>Orbit</span>
                  </button>
                  <button
                    type="button"
                    data-testid="water-tool-rock"
                    aria-pressed={tool === 'rock'}
                    onClick={() => setTool('rock')}
                    className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-xs transition-colors cursor-pointer ${
                      tool === 'rock'
                        ? 'bg-[#C65634] text-[#F7F5F0]'
                        : 'text-[#5A564D] hover:text-[#181C22]'
                    }`}
                  >
                    <CircleDot className="w-3 h-3" />
                    <span>Drop Rock</span>
                  </button>
                  <button
                    type="button"
                    data-testid="water-tool-wake"
                    aria-pressed={tool === 'wake'}
                    onClick={() => setTool('wake')}
                    className={`flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold rounded-xs transition-colors cursor-pointer ${
                      tool === 'wake'
                        ? 'bg-[#1B7F9B] text-[#F7F5F0]'
                        : 'text-[#5A564D] hover:text-[#181C22]'
                    }`}
                  >
                    <Waves className="w-3 h-3" />
                    <span>Wake</span>
                  </button>
                </div>

                <button
                  type="button"
                  data-testid="water-walker-toggle"
                  aria-pressed={walkerEnabled}
                  onClick={handleToggleWalker}
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                    walkerEnabled
                      ? 'bg-[#FFFFFF] text-[#C65634] border-[#C65634]'
                      : 'bg-[#EFECE4] text-[#545047] border-[#D5CFC2]'
                  }`}
                >
                  <Footprints className="w-3 h-3" />
                  <span>Walker</span>
                </button>

                <button
                  type="button"
                  data-testid="water-fish-toggle"
                  aria-pressed={fishEnabled}
                  onClick={handleToggleFish}
                  title="Toggle 38 schooling 3D marine fish coupled to ocean currents"
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                    fishEnabled
                      ? 'bg-[#FFFFFF] text-[#156C86] border-[#156C86]'
                      : 'bg-[#EFECE4] text-[#545047] border-[#D5CFC2]'
                  }`}
                >
                  <Fish className="w-3 h-3" />
                  <span>Fish</span>
                </button>

                <button
                  type="button"
                  data-testid="water-dive-toggle"
                  aria-pressed={walkerDiving}
                  onClick={handleToggleDive}
                  title="Submerge walker underwater to observe buoyancy, drag & rising air bubbles"
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                    walkerDiving
                      ? 'bg-[#1B7F9B] text-[#F7F5F0] border-[#1B7F9B]'
                      : 'bg-[#FFFFFF] text-[#1B7F9B] border-[#1B7F9B]'
                  }`}
                >
                  <ArrowDownToLine className="w-3 h-3" />
                  <span>{walkerDiving ? 'Surface' : 'Dive'}</span>
                </button>

                <button
                  type="button"
                  data-testid="water-drop-rock-btn"
                  onClick={handleDropRock}
                  title="Drop dense stone (ρ = 2.65 g/cm³ — sinks & kicks up seabed silt)"
                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#F7F5F0] bg-[#C65634] hover:bg-[#AA4627] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <CircleDot className="w-3 h-3" />
                  <span>+ Rock</span>
                </button>

                <button
                  type="button"
                  data-testid="water-drop-wood-btn"
                  onClick={handleDropWood}
                  title="Drop buoyant wood block (ρ = 0.62 g/cm³ — floats via Archimedes buoyancy)"
                  className="flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#F7F5F0] bg-[#9E6B38] hover:bg-[#82552B] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Box className="w-3 h-3" />
                  <span>+ Wood</span>
                </button>

                <button
                  type="button"
                  data-testid="water-field-toggle"
                  aria-pressed={showField}
                  onClick={() => setShowField((v) => !v)}
                  title="Visualize Walking Entropy wake field & depth contours"
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] font-mono font-semibold rounded-md border transition-colors cursor-pointer ${
                    showField
                      ? 'bg-[#FFFFFF] text-[#B45309] border-[#B45309]'
                      : 'bg-[#EFECE4] text-[#545047] border-[#D5CFC2]'
                  }`}
                >
                  <Eye className="w-3 h-3" />
                  <span>Entropy</span>
                </button>

                <button
                  type="button"
                  data-testid="water-interior-mode-btn"
                  aria-pressed={interiorMode !== 'off'}
                  onClick={handleCycleInteriorMode}
                  title="Cycle diffused 4D ocean current layers inside the water cuboid (Full, Streams, Layers, Off)"
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] font-mono font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                    interiorMode !== 'off'
                      ? 'bg-[#FFFFFF] text-[#156C86] border-[#156C86]'
                      : 'bg-[#EFECE4] text-[#545047] border-[#D5CFC2]'
                  }`}
                >
                  <Layers className="w-3 h-3" />
                  <span>{activeInteriorLabel}</span>
                </button>
              </div>
            </div>

            {/* Row 2: Compact Sliders (Depth, 4D Current, Speed, Flow Drive) + Playback + Project to Grid */}
            <div className="flex items-center justify-between gap-2 sm:gap-3 flex-wrap pt-1 border-t border-[#E2DDD1]">
              <div className="flex items-center gap-2 sm:gap-2.5 flex-1 min-w-0 sm:min-w-[280px] flex-wrap sm:flex-nowrap">
                <label className="flex items-center gap-1 text-[11px] flex-1 min-w-[96px]">
                  <span className="font-semibold text-[#4E4A42] whitespace-nowrap">Depth</span>
                  <input
                    type="range"
                    data-testid="water-depth-slider"
                    min={WATER_LEVEL_MIN}
                    max={WATER_LEVEL_MAX}
                    step={0.05}
                    value={waterLevel}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setWaterLevelState(v);
                      setWaterLevel(waterSimRef.current, v);
                    }}
                    className="w-full accent-[#1B7F9B] cursor-pointer"
                  />
                </label>

                <label className="flex items-center gap-1 text-[11px] flex-1 min-w-[104px]">
                  <span className="font-semibold text-[#156C86] whitespace-nowrap">4D Current</span>
                  <input
                    type="range"
                    data-testid="water-warp-slider"
                    min={0}
                    max={1.4}
                    step={0.05}
                    value={dimWarp}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setDimWarp(v);
                      interiorRef.current.dimWarp = v;
                    }}
                    className="w-full accent-[#156C86] cursor-pointer"
                  />
                </label>

                <label className="flex items-center gap-1 text-[11px] flex-1 min-w-[96px]">
                  <span className="font-semibold text-[#4E4A42] whitespace-nowrap">Speed c</span>
                  <input
                    type="range"
                    min={0.55}
                    max={1.45}
                    step={0.05}
                    value={waveSpeedC}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setWaveSpeedC(v);
                      waterSimRef.current.waveSpeedC = v;
                    }}
                    className="w-full accent-[#295CE0] cursor-pointer"
                  />
                </label>

                <label className="flex items-center gap-1 text-[11px] flex-1 min-w-[92px]">
                  <span className="font-semibold text-[#4E4A42] whitespace-nowrap">Drive</span>
                  <input
                    type="range"
                    min={0}
                    max={1.4}
                    step={0.05}
                    value={flowDrive}
                    onChange={(e) => {
                      const v = parseFloat(e.target.value);
                      setFlowDrive(v);
                      waterSimRef.current.flowDrive = v;
                    }}
                    className="w-full accent-[#7A3EC4] cursor-pointer"
                  />
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  data-testid="water-play-btn"
                  onClick={() => setRunning((r) => !r)}
                  className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-md transition-colors cursor-pointer"
                >
                  {running ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{running ? 'Pause' : 'Play'}</span>
                </button>
                <button
                  type="button"
                  data-testid="water-reset-btn"
                  onClick={handleResetWater}
                  className="p-1.5 text-[#4E4A42] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-md transition-colors cursor-pointer"
                  aria-label="Reset 3D water ripples"
                  title="Reset ripples"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  data-testid="project-water-btn"
                  onClick={() => {
                    const bits = exportWaterBitfield(waterSimRef.current);
                    onProjectBitfield(
                      bits,
                      `Projected 3D Spacetime Water (${activePatternLabel})`,
                      '#1B7F9B'
                    );
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#F7F5F0] bg-[#1B7F9B] hover:bg-[#14657C] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Grid3X3 className="w-3 h-3" />
                  <span>Water → Grid</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
