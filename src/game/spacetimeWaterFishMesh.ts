import * as THREE from 'three';

/**
 * Builds a single composite anatomically contoured 3D marine fish BufferGeometry
 * (fusiform torso + forked crescent caudal tail + swept dorsal/anal fins + paired pectoral fins)
 * with custom vertex attribute `aPart = (spineT, finMask, dorsalMask)` for 1-draw-call GPU swim animation.
 * Oriented with nose at +X, tail at -X, dorsal at +Y, lateral along ±Z.
 */
export function createSculptedFishGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const parts: number[] = []; // (spineT [0..1], finMask [0..1], dorsalMask [0..1])
  const indices: number[] = [];

  const pushVert = (
    x: number,
    y: number,
    z: number,
    spineT: number,
    finMask: number,
    dorsalMask: number
  ): number => {
    const idx = positions.length / 3;
    positions.push(x, y, z);
    parts.push(spineT, finMask, dorsalMask);
    return idx;
  };

  // --- 1. Sculpted Fusiform Torso (13 longitudinal cross-sections × 10 radial segments) ---
  // Longitudinal stations from snout (+0.58) to caudal peduncle (-0.34)
  const stations: Array<{ x: number; ry: number; rz: number; yOff: number }> = [
    { x: 0.58, ry: 0.012, rz: 0.010, yOff: 0.005 }, // snout tip
    { x: 0.50, ry: 0.085, rz: 0.056, yOff: 0.010 }, // mouth/nose
    { x: 0.39, ry: 0.145, rz: 0.088, yOff: 0.015 }, // eye/head
    { x: 0.25, ry: 0.195, rz: 0.110, yOff: 0.018 }, // gill/shoulder (widest)
    { x: 0.10, ry: 0.215, rz: 0.114, yOff: 0.016 }, // mid-body peak
    { x: -0.04, ry: 0.192, rz: 0.098, yOff: 0.012 }, // posterior body
    { x: -0.16, ry: 0.142, rz: 0.072, yOff: 0.008 }, // narrowing
    { x: -0.26, ry: 0.082, rz: 0.042, yOff: 0.004 }, // peduncle entry
    { x: -0.34, ry: 0.046, rz: 0.024, yOff: 0.000 }, // narrow caudal peduncle
  ];

  const radialSegs = 10;
  const ringStarts: number[] = [];

  for (let s = 0; s < stations.length; s++) {
    const st = stations[s];
    const spineT = Math.min(1, Math.max(0, (0.58 - st.x) / (0.58 - -0.68)));
    ringStarts.push(positions.length / 3);
    for (let r = 0; r < radialSegs; r++) {
      const a = (r / radialSegs) * Math.PI * 2;
      const ca = Math.cos(a); // +1 dorsal (+Y), -1 ventral (-Y)
      const sa = Math.sin(a); // lateral (±Z)
      // Slight teardrop cross-section: sharper dorsal keel, fuller mid-flank
      const y = st.yOff + ca * st.ry * (ca > 0 ? 1.06 : 0.94);
      const z = sa * st.rz;
      const dorsalMask = ca * 0.5 + 0.5;
      pushVert(st.x, y, z, spineT, 0.0, dorsalMask);
    }
  }

  for (let s = 0; s < stations.length - 1; s++) {
    const r0 = ringStarts[s];
    const r1 = ringStarts[s + 1];
    for (let r = 0; r < radialSegs; r++) {
      const rn = (r + 1) % radialSegs;
      const a = r0 + r;
      const b = r0 + rn;
      const c = r1 + r;
      const d = r1 + rn;
      indices.push(a, c, b);
      indices.push(b, c, d);
    }
  }

  // Cap snout cleanly
  const noseTip = pushVert(0.60, 0.006, 0, 0.0, 0.0, 0.55);
  for (let r = 0; r < radialSegs; r++) {
    const rn = (r + 1) % radialSegs;
    indices.push(noseTip, ringStarts[0] + r, ringStarts[0] + rn);
  }

  // Helper to add a double-sided sculpted fin quad/fan with clean shading normals
  const addDoubleTri = (
    p0: [number, number, number, number, number, number],
    p1: [number, number, number, number, number, number],
    p2: [number, number, number, number, number, number]
  ) => {
    const a = pushVert(...p0);
    const b = pushVert(...p1);
    const c = pushVert(...p2);
    indices.push(a, b, c);
    // Back face with slight micro-offset in opposite winding so DoubleSide normals stay crisp
    const a2 = pushVert(p0[0], p0[1], p0[2], p0[3], p0[4], p0[5]);
    const b2 = pushVert(p1[0], p1[1], p1[2], p1[3], p1[4], p1[5]);
    const c2 = pushVert(p2[0], p2[1], p2[2], p2[3], p2[4], p2[5]);
    indices.push(a2, c2, b2);
  };

  // --- 2. Forked Crescent Caudal Tail Fin (swept upper & lower lobes with V-notch) ---
  const pedTop: [number, number, number, number, number, number] = [-0.31, 0.042, 0, 0.72, 0.55, 0.72];
  const pedMid: [number, number, number, number, number, number] = [-0.34, 0.000, 0, 0.74, 0.65, 0.50];
  const pedBot: [number, number, number, number, number, number] = [-0.31, -0.042, 0, 0.72, 0.55, 0.28];
  const tailUpTip: [number, number, number, number, number, number] = [-0.68, 0.24, 0.008, 1.0, 1.0, 0.92];
  const tailUpMid: [number, number, number, number, number, number] = [-0.56, 0.10, 0.004, 0.92, 1.0, 0.72];
  const tailNotch: [number, number, number, number, number, number] = [-0.50, 0.00, 0.000, 0.88, 1.0, 0.50];
  const tailDnMid: [number, number, number, number, number, number] = [-0.56, -0.10, -0.004, 0.92, 1.0, 0.28];
  const tailDnTip: [number, number, number, number, number, number] = [-0.68, -0.24, -0.008, 1.0, 1.0, 0.08];

  addDoubleTri(pedTop, tailUpTip, tailUpMid);
  addDoubleTri(pedTop, tailUpMid, pedMid);
  addDoubleTri(pedMid, tailUpMid, tailNotch);
  addDoubleTri(pedMid, tailNotch, tailDnMid);
  addDoubleTri(pedMid, tailDnMid, pedBot);
  addDoubleTri(pedBot, tailDnMid, tailDnTip);

  // --- 3. Swept Dorsal Fin (flowing sail along top ridge) ---
  const dorFront: [number, number, number, number, number, number] = [0.20, 0.20, 0, 0.30, 0.4, 0.95];
  const dorMid: [number, number, number, number, number, number] = [0.00, 0.195, 0, 0.46, 0.5, 0.95];
  const dorBack: [number, number, number, number, number, number] = [-0.21, 0.105, 0, 0.63, 0.55, 0.92];
  const dorPeak: [number, number, number, number, number, number] = [0.02, 0.365, 0, 0.45, 1.0, 1.0];
  const dorTrail: [number, number, number, number, number, number] = [-0.24, 0.275, 0, 0.66, 1.0, 1.0];

  addDoubleTri(dorFront, dorPeak, dorMid);
  addDoubleTri(dorMid, dorPeak, dorTrail);
  addDoubleTri(dorMid, dorTrail, dorBack);

  // --- 4. Ventral Anal Fin ---
  const analFront: [number, number, number, number, number, number] = [-0.02, -0.175, 0, 0.48, 0.45, 0.15];
  const analBack: [number, number, number, number, number, number] = [-0.24, -0.085, 0, 0.65, 0.55, 0.18];
  const analTip: [number, number, number, number, number, number] = [-0.22, -0.245, 0, 0.64, 1.0, 0.05];
  addDoubleTri(analFront, analBack, analTip);

  // --- 5. Paired Angled Pectoral Fins (left +Z and right -Z) ---
  for (const side of [1, -1]) {
    const pRootF: [number, number, number, number, number, number] = [0.22, -0.04, side * 0.095, 0.28, 0.45, 0.42];
    const pRootB: [number, number, number, number, number, number] = [0.09, -0.075, side * 0.102, 0.38, 0.50, 0.36];
    const pTip: [number, number, number, number, number, number] = [-0.07, -0.145, side * 0.265, 0.46, 1.0, 0.48];
    addDoubleTri(pRootF, pTip, pRootB);
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('aPart', new THREE.Float32BufferAttribute(parts, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * URP-Grade GPU-Instanced Fish Vertex Shader:
 * Drives smooth S-curve spinal swimming undulation + pectoral fin flutter directly on the GPU
 * for zero CPU vertex-buffer overhead across the entire 38-fish reef school (1 single draw call).
 */
export const FISH_VERTEX_SHADER = `
  attribute vec3 aPart;       // x = spineT [0..1], y = finMask [0..1], z = dorsalMask [0..1]
  attribute float aSwimPhase; // per-instance live swim phase
  attribute float aSpecies;   // 0 = Cobalt Chromis, 1 = Coral-Gold Anthias, 2 = Silver Pelagic Jack
  attribute float aSeed;      // per-instance organic tint variation

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec3 vPart;
  varying float vSpecies;
  varying float vSeed;

  void main() {
    vPart = aPart;
    vSpecies = aSpecies;
    vSeed = aSeed;
    vLocalPos = position;

    float spineT = aPart.x;
    float finMask = aPart.y;

    // Traveling S-curve spinal swim wave: head stays stable, posterior body & forked tail whip fluidly
    float amp = (0.015 + spineT * spineT * 0.20 + finMask * spineT * 0.07);
    float wavePhase = aSwimPhase - spineT * 4.35;
    float swayZ = sin(wavePhase) * amp;
    float dSwayDx = cos(wavePhase) * amp * 4.35;

    // Subtle pectoral fin rowing flutter for lateral fins
    float pecFlutter = finMask * step(0.12, abs(position.z)) * sin(aSwimPhase * 1.4 + aSeed * 6.28) * 0.032;

    vec3 pos = position;
    pos.z += swayZ;
    pos.y += pecFlutter;

    // Perturb local normal smoothly to match body flex so URP specular glints ripple across scales
    vec3 nrm = normalize(normal + vec3(0.0, 0.0, -dSwayDx * 0.35));

    mat4 instMat = modelMatrix * instanceMatrix;
    vec4 wp = instMat * vec4(pos, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(instMat) * nrm);

    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

/**
 * URP-Grade Underwater Fish PBR Fragment Shader:
 * Features species-authentic iridescent countershading, glossy dark eyes, GGX sunlit specular,
 * live projected underwater caustics, backlit fin subsurface scattering (SSS), and Beer-Lambert water fog.
 */
export const FISH_FRAGMENT_SHADER = `
  uniform float uTime;
  uniform float uWaterLevel;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;

  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vLocalPos;
  varying vec3 vPart;
  varying float vSpecies;
  varying float vSeed;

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

  void main() {
    vec3 N = normalize(gl_FrontFacing ? vWorldNormal : -vWorldNormal);
    vec3 V = normalize(cameraPosition - vWorldPos);
    vec3 L = normalize(uSunDir);
    vec3 H = normalize(L + V);

    float NdotL = max(dot(N, L), 0.0);
    float NdotV = max(dot(N, V), 0.001);
    float NdotH = max(dot(N, H), 0.0);

    float spineT = vPart.x;
    float finMask = vPart.y;
    float dorsal = vPart.z;

    // 1. Species-Specific Iridescent Albedo & Countershading
    vec3 dorsalCol;
    vec3 flankCol;
    vec3 bellyCol;
    vec3 finCol;

    if (vSpecies < 0.5) {
      // Species 0: Electric Cobalt Reef Tang / Chromis with bright sunlit-gold forked tail
      dorsalCol = vec3(0.05, 0.24, 0.72);
      flankCol = vec3(0.11, 0.52, 0.88);
      bellyCol = vec3(0.76, 0.90, 0.96);
      finCol = mix(vec3(0.18, 0.64, 0.94), vec3(0.98, 0.80, 0.16), smoothstep(0.62, 0.92, spineT));
    } else if (vSpecies < 1.5) {
      // Species 1: Coral Sunburst Anthias / Koi-Gold Wrasse (high-contrast warm jewel in turquoise water!)
      dorsalCol = vec3(0.94, 0.30, 0.10);
      flankCol = vec3(0.98, 0.58, 0.16);
      bellyCol = vec3(0.99, 0.90, 0.70);
      finCol = vec3(0.98, 0.44, 0.18);
    } else {
      // Species 2: Sleek Silver-Aqua Pelagic Jack (metallic iridescent schooling fish)
      dorsalCol = vec3(0.14, 0.36, 0.52);
      flankCol = vec3(0.68, 0.84, 0.90);
      bellyCol = vec3(0.92, 0.96, 0.98);
      finCol = vec3(0.32, 0.56, 0.68);
    }

    // Organic per-fish hue shimmer + subtle pelagic stripes
    float stripe = 0.5 + 0.5 * sin(vLocalPos.x * 26.0 + vSeed * 4.0);
    vec3 bodyCol = mix(bellyCol, flankCol, smoothstep(0.15, 0.58, dorsal));
    bodyCol = mix(bodyCol, dorsalCol, smoothstep(0.55, 0.92, dorsal));
    bodyCol *= (0.93 + 0.12 * stripe * (1.0 - finMask));
    vec3 albedo = mix(bodyCol, finCol, finMask);

    // Crisp glossy eye near snout (x in [0.32..0.44], y in [0.02..0.11])
    float eyeDist = length((vLocalPos.xy - vec2(0.38, 0.055)) * vec2(1.0, 1.15));
    float eyeIris = (1.0 - smoothstep(0.042, 0.056, eyeDist)) * (1.0 - finMask);
    float eyePupil = (1.0 - smoothstep(0.022, 0.032, eyeDist)) * (1.0 - finMask);
    albedo = mix(albedo, vec3(0.95, 0.86, 0.52), eyeIris);
    albedo = mix(albedo, vec3(0.03, 0.05, 0.08), eyePupil);

    // 2. URP Hemispheric Underwater Lighting + GGX Specular + Iridescent Scale Fresnel
    vec3 skyBounce = vec3(0.42, 0.78, 0.88);
    vec3 bedBounce = vec3(0.16, 0.32, 0.36);
    vec3 ambient = mix(bedBounce, skyBounce, N.y * 0.5 + 0.5) * 0.72;
    vec3 direct = uSunColor * (0.25 + 0.95 * NdotL);

    float scaleSparkle = 0.75 + 0.25 * sin(vLocalPos.x * 72.0) * cos(vLocalPos.y * 64.0);
    float spec = pow(NdotH, 96.0) * (1.15 + (vSpecies > 1.5 ? 0.65 : 0.25)) * scaleSparkle;
    float fresnel = pow(1.0 - NdotV, 3.2);
    vec3 iridTint = mix(vec3(0.36, 0.94, 0.98), vec3(0.98, 0.78, 0.36), vSeed);

    // 3. Live Projected Underwater Caustic Network dancing across dorsal back
    vec2 cUv = vWorldPos.xz * 0.85;
    float caustA = 1.0 - abs(vnoise(cUv * 2.6 + vec2(uTime * 0.42, -uTime * 0.31)) * 2.0 - 1.0);
    float caustB = 1.0 - abs(vnoise(cUv * 3.8 + vec2(-uTime * 0.33, uTime * 0.39)) * 2.0 - 1.0);
    float caustic = pow(clamp(caustA * caustB, 0.0, 1.0), 2.1) * max(0.0, N.y * 0.75 + 0.25);

    // 4. Backlit Subsurface Scattering (SSS) through translucent fins
    float backLit = pow(clamp(dot(V, -L + N * 0.35), 0.0, 1.0), 2.5);
    vec3 finSSS = finCol * (0.35 + backLit * 0.65) * finMask * 0.55;

    vec3 lit = albedo * (ambient + direct) + uSunColor * spec + iridTint * fresnel * 0.38 + uSunColor * caustic * 0.72 + finSSS;

    // 5. Real Beer-Lambert Underwater Depth Absorption (calibrated for crystal-clear URP reef visibility)
    float subDepth = max(0.0, uWaterLevel - vWorldPos.y);
    vec3 beer = exp(-subDepth * vec3(0.16, 0.055, 0.03));
    vec3 marineFogCol = vec3(0.08, 0.42, 0.56);
    float fogAmt = clamp(subDepth * 0.085, 0.0, 0.24);
    vec3 finalCol = mix(lit * beer, marineFogCol, fogAmt);

    float alpha = mix(1.0, 0.86, finMask);
    gl_FragColor = vec4(finalCol, alpha);
  }
`;
