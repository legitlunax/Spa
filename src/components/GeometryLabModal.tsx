import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bone, Compass, Grid3X3, Image as ImageIcon, Sparkles, Upload, X } from 'lucide-react';
import { GRID_SIZE, TOTAL_BITS } from '../game/bitfield';
import { buildCustomPolygonFromBits, createCustomFormDef } from '../game/customForms';
import {
  ALL_BONE_GEOMETRIES,
  SUPERFORMULA_PRESETS,
  analyzeImageGeometry,
  evaluateSuperformula,
  generateTestScene256,
  synthesizeBoneCrisscross,
  type BoneGeometryKind,
  type ContourFamily,
  type SuperformulaParams,
  type TestSceneKind,
} from '../game/imageGeometry';
import type { GeometricFormDef } from '../game/types';

interface GeometryLabModalProps {
  open: boolean;
  existingCustomCount: number;
  onClose: () => void;
  onProjectBitfield: (bits: Uint8Array, label: string, accentColor: string) => void;
  onForgeCustomForm: (form: GeometricFormDef) => void;
}

type LabTab = 'image' | 'bone' | 'morph';
type ImageLayer = 'geometry' | 'skeleton' | 'halftone' | 'source';

const BONE_FAMILY_META: ReadonlyArray<{
  id: BoneGeometryKind;
  label: string;
  role: string;
  color: string;
}> = [
  {
    id: 'tri-truss',
    label: 'Triangular X-Truss',
    role: 'Warren cross-bracing triangles',
    color: '#295CE0',
  },
  {
    id: 'arch-vault',
    label: 'Stress Arches',
    role: 'Wolff parabolic load curves',
    color: '#B87414',
  },
  {
    id: 'voronoi-foam',
    label: 'Voronoi Marrow Foam',
    role: 'Porous honeycomb trabeculae',
    color: '#128567',
  },
  {
    id: 'helical-rib',
    label: 'Double-Helix Coils',
    role: 'Opposing torsion spiral ribs',
    color: '#D94732',
  },
  {
    id: 'space-jump',
    label: 'Geodesic Tension Chords',
    role: 'Non-local epiphysis cables',
    color: '#7A3EC4',
  },
];

const BONE_FAMILY_COLORS: Record<BoneGeometryKind, string> = {
  'tri-truss': '#295CE0',
  'arch-vault': '#B87414',
  'voronoi-foam': '#128567',
  'helical-rib': '#D94732',
  'space-jump': '#7A3EC4',
};

const STUDY_SCENES: ReadonlyArray<{ id: TestSceneKind; label: string; title: string }> = [
  { id: 'femur', label: 'Bone', title: 'Human Femur' },
  { id: 'architecture', label: 'Arch', title: 'Cathedral Arch' },
  { id: 'organic', label: 'Organic', title: 'Nautilus & Flora' },
  { id: 'polyhedra', label: 'Solids', title: 'Isometric Solids' },
];

const FAMILY_COLORS: Record<ContourFamily, string> = {
  line: '#295CE0',
  arc: '#0B7FA8',
  spiral: '#D94732',
  polygon: '#4D44B5',
  organic: '#128567',
};

const JUNCTION_COLORS = {
  T: '#BA345E',
  Y: '#C77A12',
  X: '#7A3EC4',
  L: '#181C22',
} as const;

function drawCurvatureWave(
  canvas: HTMLCanvasElement | null,
  values: readonly number[],
  accent: string
): void {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Subtle archival baseline (k = 0 -> straight line)
  const midY = h * 0.5;
  ctx.strokeStyle = '#D5CFC2';
  ctx.lineWidth = 1;
  ctx.setLineDash([3, 3]);
  ctx.beginPath();
  ctx.moveTo(0, midY);
  ctx.lineTo(w, midY);
  ctx.stroke();
  ctx.setLineDash([]);

  if (values.length < 2) return;

  let maxAbs = 0.35;
  for (let i = 0; i < values.length; i++) {
    const a = Math.abs(values[i]);
    if (a > maxAbs) maxAbs = a;
  }
  const scaleY = (h * 0.42) / maxAbs;

  // Shaded curvature area
  ctx.fillStyle = `${accent}1F`;
  ctx.beginPath();
  ctx.moveTo(0, midY);
  for (let i = 0; i < values.length; i++) {
    const x = (i / (values.length - 1)) * w;
    const y = midY - values[i] * scaleY;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(w, midY);
  ctx.closePath();
  ctx.fill();

  // Sharp curvature stroke
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  for (let i = 0; i < values.length; i++) {
    const x = (i / (values.length - 1)) * w;
    const y = midY - values[i] * scaleY;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

export const GeometryLabModal: React.FC<GeometryLabModalProps> = ({
  open,
  existingCustomCount,
  onClose,
  onProjectBitfield,
  onForgeCustomForm,
}) => {
  const [tab, setTab] = useState<LabTab>('image');
  const [sceneKind, setSceneKind] = useState<TestSceneKind>('architecture');
  const [sourceName, setSourceName] = useState<string>('Cathedral Arch');
  const [customGrayscale, setCustomGrayscale] = useState<Uint8Array | null>(null);
  const [layer, setLayer] = useState<ImageLayer>('geometry');
  const [sensitivity, setSensitivity] = useState<number>(0.65);
  const [showJunctions, setShowJunctions] = useState<boolean>(true);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<boolean>(false);

  // Bone Crisscross synthesizer state
  const [boneFamilies, setBoneFamilies] = useState<Set<BoneGeometryKind>>(
    () => new Set<BoneGeometryKind>(ALL_BONE_GEOMETRIES)
  );
  const [showCrossings, setShowCrossings] = useState<boolean>(true);
  const [hasPickedScene, setHasPickedScene] = useState<boolean>(false);

  // Unified Superformula state
  const [superParams, setSuperParams] = useState<SuperformulaParams>({
    m: 5,
    n1: 0.6,
    n2: 0.7,
    n3: 0.7,
    a: 1,
    b: 1,
  });
  const [activePresetLabel, setActivePresetLabel] = useState<string>('5-Star');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const imageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageWaveRef = useRef<HTMLCanvasElement | null>(null);
  const boneCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const morphCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const morphWaveRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose]);

  const activeGrayscale = useMemo(() => {
    if (!open) return null;
    if (customGrayscale) return customGrayscale;
    return generateTestScene256(sceneKind);
  }, [open, customGrayscale, sceneKind]);

  const analysis = useMemo(() => {
    if (!open || !activeGrayscale) return null;
    return analyzeImageGeometry(activeGrayscale, sensitivity);
  }, [open, activeGrayscale, sensitivity]);

  const boneResult = useMemo(() => {
    if (!open || tab !== 'bone' || !analysis) return null;
    return synthesizeBoneCrisscross(analysis, boneFamilies);
  }, [open, tab, analysis, boneFamilies]);

  const superEval = useMemo(() => {
    if (!open) return null;
    return evaluateSuperformula(superParams, 180);
  }, [open, superParams]);

  // Render Image Analysis 256x256 canvas + Curvature DNA waveform
  useEffect(() => {
    if (!open || tab !== 'image' || !analysis) return;
    const canvas = imageCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(GRID_SIZE, GRID_SIZE);
    const data = img.data;
    const setPx = (idx: number, r: number, g: number, b: number) => {
      const o = idx * 4;
      data[o] = r;
      data[o + 1] = g;
      data[o + 2] = b;
      data[o + 3] = 255;
    };

    if (layer === 'source') {
      for (let i = 0; i < TOTAL_BITS; i++) {
        const v = analysis.grayscale[i];
        setPx(i, v, v, Math.max(0, v - 6));
      }
      ctx.putImageData(img, 0, 0);
    } else if (layer === 'halftone') {
      for (let i = 0; i < TOTAL_BITS; i++) {
        if (analysis.halftoneMask[i] === 1) setPx(i, 24, 28, 34);
        else setPx(i, 247, 245, 240);
      }
      ctx.putImageData(img, 0, 0);
    } else if (layer === 'skeleton') {
      // Muted luminance silhouette backdrop + crimson Grassfire Medial Axis + maximal inscribed disks
      for (let i = 0; i < TOTAL_BITS; i++) {
        const v = Math.round(215 + (analysis.grayscale[i] / 255) * 34);
        setPx(i, v, v - 2, v - 7);
      }
      ctx.putImageData(img, 0, 0);

      // Draw sparse sample of maximal inscribed disks to show how 1D spine + radius reconstructs 2D form
      ctx.save();
      ctx.strokeStyle = 'rgba(217, 71, 50, 0.22)';
      ctx.lineWidth = 0.8;
      const diskStride = Math.max(1, Math.floor(analysis.skeleton.length / 42));
      for (let i = 0; i < analysis.skeleton.length; i += diskStride) {
        const sp = analysis.skeleton[i];
        ctx.beginPath();
        ctx.arc(sp.x + 0.5, sp.y + 0.5, sp.radius, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.fillStyle = '#D94732';
      for (const sp of analysis.skeleton) {
        ctx.fillRect(sp.x, sp.y, 1.5, 1.5);
      }
      ctx.restore();
    } else {
      // layer === 'geometry': washed-out archival paper backdrop + color-coded Curvature DNA contours + junctions
      for (let i = 0; i < TOTAL_BITS; i++) {
        const v = Math.round(220 + (analysis.grayscale[i] / 255) * 28);
        setPx(i, v, v - 2, v - 6);
      }
      ctx.putImageData(img, 0, 0);

      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.lineWidth = 1.45;
      for (const c of analysis.contours) {
        if (c.points.length < 2) continue;
        ctx.strokeStyle = FAMILY_COLORS[c.family];
        ctx.beginPath();
        ctx.moveTo(c.points[0].x + 0.5, c.points[0].y + 0.5);
        for (let i = 1; i < c.points.length; i++) {
          ctx.lineTo(c.points[i].x + 0.5, c.points[i].y + 0.5);
        }
        ctx.stroke();
      }

      // Draw Morse-Smale terrain peaks (+) and valleys (o) subtly
      for (const mp of analysis.morsePoints) {
        ctx.strokeStyle = mp.kind === 'peak' ? 'rgba(184, 116, 20, 0.7)' : 'rgba(41, 92, 224, 0.55)';
        ctx.lineWidth = 1;
        if (mp.kind === 'peak') {
          ctx.beginPath();
          ctx.moveTo(mp.x - 2.5, mp.y);
          ctx.lineTo(mp.x + 2.5, mp.y);
          ctx.moveTo(mp.x, mp.y - 2.5);
          ctx.lineTo(mp.x, mp.y + 2.5);
          ctx.stroke();
        } else {
          ctx.beginPath();
          ctx.arc(mp.x, mp.y, 2.2, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      if (showJunctions) {
        for (const j of analysis.junctions) {
          const color = JUNCTION_COLORS[j.kind];
          ctx.fillStyle = color;
          if (j.kind === 'T') {
            ctx.fillRect(j.x - 2.5, j.y - 2.5, 5, 5);
          } else if (j.kind === 'Y') {
            ctx.beginPath();
            ctx.arc(j.x + 0.5, j.y + 0.5, 3, 0, Math.PI * 2);
            ctx.fill();
          } else if (j.kind === 'X') {
            ctx.strokeStyle = color;
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.moveTo(j.x - 2.5, j.y - 2.5);
            ctx.lineTo(j.x + 2.5, j.y + 2.5);
            ctx.moveTo(j.x + 2.5, j.y - 2.5);
            ctx.lineTo(j.x - 2.5, j.y + 2.5);
            ctx.stroke();
          } else {
            ctx.fillRect(j.x - 1.5, j.y - 1.5, 3, 3);
          }
        }
      }
      ctx.restore();
    }

    drawCurvatureWave(imageWaveRef.current, analysis.dominantCurvatureDNA, '#295CE0');
  }, [open, tab, analysis, layer, showJunctions]);

  // Render Bone Crisscross 256x256 Trabecular Lattice Canvas
  useEffect(() => {
    if (!open || tab !== 'bone' || !analysis || !boneResult) return;
    const canvas = boneCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const img = ctx.createImageData(GRID_SIZE, GRID_SIZE);
    const data = img.data;
    const { fgMask } = analysis;

    for (let y = 0; y < GRID_SIZE; y++) {
      const row = y * GRID_SIZE;
      for (let x = 0; x < GRID_SIZE; x++) {
        const idx = row + x;
        const o = idx * 4;
        if (fgMask[idx] === 1) {
          const isEdge =
            x === 0 ||
            x === GRID_SIZE - 1 ||
            y === 0 ||
            y === GRID_SIZE - 1 ||
            fgMask[idx - 1] === 0 ||
            fgMask[idx + 1] === 0 ||
            fgMask[idx - GRID_SIZE] === 0 ||
            fgMask[idx + GRID_SIZE] === 0;
          if (isEdge) {
            // Crisp dark cortical bone shell
            data[o] = 36;
            data[o + 1] = 34;
            data[o + 2] = 30;
          } else {
            // Warm ivory bone marrow interior
            data[o] = 236;
            data[o + 1] = 231;
            data[o + 2] = 219;
          }
        } else {
          // Pale archival paper exterior
          data[o] = 247;
          data[o + 1] = 245;
          data[o + 2] = 240;
        }
        data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);

    // Draw color-coded geometric struts clipped naturally inside the silhouette
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const strut of boneResult.struts) {
      if (strut.points.length < 2) continue;
      ctx.strokeStyle = BONE_FAMILY_COLORS[strut.family];
      ctx.lineWidth = strut.family === 'voronoi-foam' ? 1.05 : strut.family === 'space-jump' ? 1.35 : 1.2;
      ctx.beginPath();
      ctx.moveTo(strut.points[0].x + 0.5, strut.points[0].y + 0.5);
      for (let i = 1; i < strut.points.length; i++) {
        ctx.lineTo(strut.points[i].x + 0.5, strut.points[i].y + 0.5);
      }
      ctx.stroke();
    }

    // Highlight crisscross intersection nodes
    if (showCrossings) {
      for (const cp of boneResult.crossingPoints) {
        ctx.fillStyle = '#F7F5F0';
        ctx.beginPath();
        ctx.arc(cp.x + 0.5, cp.y + 0.5, 2.3, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#181C22';
        ctx.beginPath();
        ctx.arc(cp.x + 0.5, cp.y + 0.5, 1.35, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
  }, [open, tab, analysis, boneResult, showCrossings]);

  // Render Unified Superformula Morph canvas + Curvature DNA waveform
  useEffect(() => {
    if (!open || tab !== 'morph' || !superEval) return;
    const canvas = morphCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#F7F5F0';
    ctx.fillRect(0, 0, GRID_SIZE, GRID_SIZE);

    // Subtle polar Coxeter mirror axes
    ctx.save();
    ctx.strokeStyle = 'rgba(24, 28, 34, 0.08)';
    ctx.lineWidth = 1;
    const mirrors = Math.max(2, Math.round(superEval.params.m));
    for (let i = 0; i < mirrors; i++) {
      const a = (i / mirrors) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(128 - Math.cos(a) * 116, 128 - Math.sin(a) * 116);
      ctx.lineTo(128 + Math.cos(a) * 116, 128 + Math.sin(a) * 116);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(128, 128, 92, 0, Math.PI * 2);
    ctx.setLineDash([3, 3]);
    ctx.stroke();
    ctx.setLineDash([]);

    // Filled unified shape + crisp stroke
    const pts = superEval.points;
    if (pts.length >= 3) {
      ctx.fillStyle = 'rgba(122, 62, 196, 0.14)';
      ctx.strokeStyle = '#7A3EC4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Highlight Attneave curvature spikes along the continuous morph
      ctx.fillStyle = '#D94732';
      for (let i = 0; i < superEval.curvatureDNA.length; i++) {
        const cur = Math.abs(superEval.curvatureDNA[i]);
        const prev = Math.abs(
          superEval.curvatureDNA[(i - 1 + superEval.curvatureDNA.length) % superEval.curvatureDNA.length]
        );
        const next = Math.abs(superEval.curvatureDNA[(i + 1) % superEval.curvatureDNA.length]);
        if (cur >= 0.22 && cur >= prev && cur > next) {
          ctx.beginPath();
          ctx.arc(pts[i].x, pts[i].y, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }
    ctx.restore();

    drawCurvatureWave(morphWaveRef.current, superEval.curvatureDNA, '#7A3EC4');
  }, [open, tab, superEval]);

  const handleImageFile = (file: File) => {
    if (!file.type.startsWith('image/')) {
      setUploadError('Please choose an image file (PNG, JPG, WebP, or SVG).');
      return;
    }
    setUploadError(null);
    const reader = new FileReader();
    reader.onload = () => {
      const img = new window.Image();
      img.onload = () => {
        const off = document.createElement('canvas');
        off.width = GRID_SIZE;
        off.height = GRID_SIZE;
        const ctx = off.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, GRID_SIZE, GRID_SIZE);

        // Center-crop / cover fit into 256x256 cleanly
        const scale = Math.max(GRID_SIZE / img.width, GRID_SIZE / img.height);
        const drawW = img.width * scale;
        const drawH = img.height * scale;
        const dx = (GRID_SIZE - drawW) * 0.5;
        const dy = (GRID_SIZE - drawH) * 0.5;
        ctx.drawImage(img, dx, dy, drawW, drawH);

        const raw = ctx.getImageData(0, 0, GRID_SIZE, GRID_SIZE).data;
        const gray = new Uint8Array(TOTAL_BITS);
        for (let i = 0; i < TOTAL_BITS; i++) {
          const o = i * 4;
          gray[i] = Math.round(0.299 * raw[o] + 0.587 * raw[o + 1] + 0.114 * raw[o + 2]);
        }
        setCustomGrayscale(gray);
        setSourceName(file.name.replace(/\.[^.]+$/, '').slice(0, 24) || 'Uploaded Image');
      };
      img.onerror = () => {
        setUploadError('Could not decode that image file.');
      };
      if (typeof reader.result === 'string') {
        img.src = reader.result;
      }
    };
    reader.readAsDataURL(file);
  };

  if (!open) return null;

  const handleForgeSuperformula = () => {
    if (!superEval) return;
    const built = buildCustomPolygonFromBits(superEval.forgeMaskOffsets);
    if (!built.validation.isValid) return;
    const nextHotkey = String(Math.min(9, 4 + existingCustomCount));
    const form = createCustomFormDef({
      id: `super-${Date.now().toString(36)}`,
      name: `${activePresetLabel} m=${superParams.m}`,
      mathLabel: `Gielis m=${superParams.m}`,
      hotkey: nextHotkey,
      color: '#7A3EC4',
      generated: built,
    });
    onForgeCustomForm(form);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(24,28,34,0.56)] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="geometry-lab-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[880px] bg-[#F7F5F0] border border-[#D5CFC2] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#DDD7C9] bg-[#EFECE4] flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            <h2
              id="geometry-lab-title"
              className="text-lg font-bold tracking-tight text-[#181C22]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Geometry &amp; Image Lab
            </h2>

            <div
              role="tablist"
              aria-label="Geometry lab mode"
              className="flex items-center p-0.5 bg-[#E2DDD1] rounded-md border border-[#D0C9BA]"
            >
              <button
                type="button"
                role="tab"
                data-testid="lab-tab-image"
                aria-selected={tab === 'image'}
                onClick={() => setTab('image')}
                className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'image'
                    ? 'bg-[#181C22] text-[#F7F5F0]'
                    : 'text-[#545047] hover:text-[#181C22]'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Image Geometry</span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="lab-tab-bone"
                aria-selected={tab === 'bone'}
                onClick={() => {
                  setTab('bone');
                  if (!customGrayscale && !hasPickedScene && sceneKind === 'architecture') {
                    setSceneKind('femur');
                    setSourceName('Human Femur');
                  }
                }}
                className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'bone'
                    ? 'bg-[#181C22] text-[#F7F5F0]'
                    : 'text-[#545047] hover:text-[#181C22]'
                }`}
              >
                <Bone className="w-3.5 h-3.5" />
                <span>Bone Crisscross</span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="lab-tab-morph"
                aria-selected={tab === 'morph'}
                onClick={() => setTab('morph')}
                className={`flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                  tab === 'morph'
                    ? 'bg-[#181C22] text-[#F7F5F0]'
                    : 'text-[#545047] hover:text-[#181C22]'
                }`}
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Unified Morph (Gielis)</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close Geometry Lab"
            onClick={onClose}
            className="p-1.5 text-[#4B473F] hover:text-[#181C22] hover:bg-[#E3DFD4] rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Shared hidden image file uploader accessible from both Image Geometry and Bone Crisscross tabs */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          data-testid="image-upload-input"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) handleImageFile(file);
            e.target.value = '';
          }}
        />

        {/* Body */}
        {tab === 'image' && analysis && (
          <div className="overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-[276px_1fr] gap-6">
            {/* Left: Visual Inspector + Upload & Test Scenes */}
            <div className="flex flex-col gap-3">
              <div
                role="group"
                aria-label="Image geometry inspection layer"
                className="flex items-center p-0.5 bg-[#E6E2D7] rounded-md border border-[#D5CFC2] w-full"
              >
                {(
                  [
                    { id: 'geometry', label: 'Geometry' },
                    { id: 'skeleton', label: 'Skeleton' },
                    { id: 'halftone', label: '1-Bit' },
                    { id: 'source', label: 'Source' },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={layer === opt.id}
                    onClick={() => setLayer(opt.id)}
                    className={`flex-1 py-1 text-[11px] font-mono font-semibold rounded-xs transition-colors cursor-pointer ${
                      layer === opt.id
                        ? 'bg-[#FFFFFF] text-[#181C22] shadow-xs'
                        : 'text-[#5A564D] hover:text-[#181C22]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleImageFile(file);
                }}
                className={`w-[264px] h-[264px] mx-auto bg-[#FFFFFF] border rounded-lg p-1 flex items-center justify-center transition-colors ${
                  dragOver ? 'border-[#295CE0] bg-[#EEF3FF]' : 'border-[#D5CFC2]'
                }`}
              >
                <canvas
                  ref={imageCanvasRef}
                  width={GRID_SIZE}
                  height={GRID_SIZE}
                  data-testid="image-lab-canvas"
                  className="w-[256px] h-[256px] block"
                  style={{ imageRendering: 'pixelated' }}
                />
              </div>

              {/* Upload Image + Sample Scenes */}
              <button
                type="button"
                data-testid="upload-image-btn"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-lg transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload Image (or Drop Above)</span>
              </button>

              {uploadError && (
                <p className="text-[11px] font-medium text-[#C9522B]">{uploadError}</p>
              )}

              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E695F]">
                  Built-In 256×256 Study Scenes · {sourceName}
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {STUDY_SCENES.map((sc) => {
                    const active = !customGrayscale && sceneKind === sc.id;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        data-testid={`scene-btn-${sc.id}`}
                        aria-pressed={active}
                        onClick={() => {
                          setCustomGrayscale(null);
                          setSceneKind(sc.id);
                          setSourceName(sc.title);
                          setHasPickedScene(true);
                          setUploadError(null);
                        }}
                        className={`px-1.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#FFFFFF] text-[#181C22] border-[#181C22]'
                            : 'bg-[#EFECE4] text-[#545047] border-[#D5CFC2] hover:bg-[#E4E0D5]'
                        }`}
                      >
                        {sc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right: Pure Geometry Extraction Telemetry */}
            <div className="flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-3.5">
                {/* Pure-Geometry Bit Budget vs Raw RGB */}
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Pure Geometry Core (Color Stripped)
                    </span>
                    <div className="flex items-baseline gap-2">
                      <span
                        data-testid="pure-geometry-bits"
                        className="text-2xl font-bold font-mono tabular-nums text-[#181C22]"
                      >
                        {analysis.pureGeometryBits.toLocaleString()} b
                      </span>
                      <span className="text-xs font-mono tabular-nums text-[#6B665C]">
                        vs {(analysis.rawRgbBits / 8).toLocaleString()} B raw RGB
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Structural Reduction
                    </span>
                    <span className="text-sm font-bold font-mono tabular-nums text-[#128567]">
                      {analysis.geometryCompressionMultiple.toFixed(0)}× smaller ·{' '}
                      {analysis.analyzeMs.toFixed(1)}ms
                    </span>
                  </div>
                </div>

                {/* Edge Sensitivity & Junction Overlay Controls */}
                <div className="flex items-center justify-between gap-4 px-3 py-2 bg-[#EFECE4] border border-[#D8D3C7] rounded-lg flex-wrap">
                  <label className="flex items-center gap-2.5 text-xs font-medium text-[#3F3C36] flex-1 min-w-[200px]">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#635E54] whitespace-nowrap">
                      Edge Detail
                    </span>
                    <input
                      type="range"
                      min={0.2}
                      max={1.0}
                      step={0.05}
                      value={sensitivity}
                      onChange={(e) => setSensitivity(parseFloat(e.target.value))}
                      className="flex-1 accent-[#181C22] cursor-pointer"
                    />
                    <span className="font-mono text-[11px] tabular-nums w-8 text-right">
                      {Math.round(sensitivity * 100)}%
                    </span>
                  </label>
                  <button
                    type="button"
                    aria-pressed={showJunctions}
                    onClick={() => setShowJunctions((s) => !s)}
                    className={`px-2.5 py-1 text-[11px] font-mono font-semibold rounded-md border transition-colors cursor-pointer ${
                      showJunctions
                        ? 'bg-[#FFFFFF] text-[#181C22] border-[#181C22]'
                        : 'bg-[#E6E2D7] text-[#5A564D] border-[#D0C9BA]'
                    }`}
                  >
                    T/Y/L Junctions
                  </button>
                </div>

                {/* Cesaro Curvature DNA Waveform + Unified Contour Family Counts */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    <span>Cesàro Curvature DNA κ(s) · Primary Contour</span>
                    <span className="font-mono normal-case text-[#545047]">
                      0 = line · flat = arc · spikes = corners
                    </span>
                  </div>
                  <div className="bg-[#FFFFFF] border border-[#D8D3C7] rounded-md p-1.5">
                    <canvas
                      ref={imageWaveRef}
                      width={480}
                      height={56}
                      className="w-full h-[56px] block"
                    />
                  </div>
                  <div
                    data-testid="contour-family-counts"
                    className="grid grid-cols-5 gap-1.5 pt-0.5 text-[11px] font-mono tabular-nums"
                  >
                    {(
                      [
                        { id: 'line', label: 'Lines', color: FAMILY_COLORS.line },
                        { id: 'arc', label: 'Arcs', color: FAMILY_COLORS.arc },
                        { id: 'spiral', label: 'Spirals', color: FAMILY_COLORS.spiral },
                        { id: 'polygon', label: 'Polygons', color: FAMILY_COLORS.polygon },
                        { id: 'organic', label: 'Organic', color: FAMILY_COLORS.organic },
                      ] as const
                    ).map((f) => (
                      <div
                        key={f.id}
                        className="border-l-2 pl-2 flex flex-col"
                        style={{ borderColor: f.color }}
                      >
                        <span
                          className="text-[10px] font-sans font-semibold uppercase"
                          style={{ color: f.color }}
                        >
                          {f.label}
                        </span>
                        <span className="font-semibold text-[#181C22]">
                          {analysis.familyCounts[f.id]}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Junction Topology, Symmetry (Erlangen), and Medial Axis Diagnostics */}
                <div className="border-y border-[#DDD7C9] py-2.5 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Junction Topology (2D → 3D Cues)
                    </span>
                    <span
                      data-testid="junction-summary"
                      className="font-mono font-semibold text-[#181C22] tabular-nums"
                    >
                      <span className="text-[#BA345E]">T:{analysis.junctionCounts.T}</span> ·{' '}
                      <span className="text-[#C77A12]">Y:{analysis.junctionCounts.Y}</span> ·{' '}
                      <span className="text-[#7A3EC4]">X:{analysis.junctionCounts.X}</span> · L:
                      {analysis.junctionCounts.L}
                    </span>
                  </div>

                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Symmetry Invariants (Erlangen)
                    </span>
                    <span
                      data-testid="symmetry-summary"
                      className="font-mono font-medium text-[#181C22] tabular-nums truncate"
                    >
                      {analysis.symmetry.dominantSymmetry}
                    </span>
                  </div>

                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Grassfire Skeleton &amp; Regions
                    </span>
                    <span className="font-mono font-medium text-[#181C22] tabular-nums">
                      {analysis.skeleton.length} spine pts · {analysis.closedRegions} closed regions
                    </span>
                  </div>

                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Mirror X / Y / Rot · Morse Extrema
                    </span>
                    <span className="font-mono font-medium text-[#181C22] tabular-nums">
                      {Math.round(analysis.symmetry.mirrorX * 100)}% /{' '}
                      {Math.round(analysis.symmetry.mirrorY * 100)}% /{' '}
                      {Math.round(analysis.symmetry.rotational180 * 100)}% ·{' '}
                      {analysis.morsePoints.length} pts
                    </span>
                  </div>
                </div>
              </div>

              {/* Project Extracted Geometry directly into Bitform's live 256x256 Bitfield */}
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    data-testid="project-edges-btn"
                    onClick={() => {
                      onProjectBitfield(
                        analysis.edgeMask,
                        `Projected ${sourceName} Edges (${analysis.edgePixelCount.toLocaleString()} bits)`,
                        '#295CE0'
                      );
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#295CE0] hover:bg-[#1E47B5] rounded-lg transition-colors cursor-pointer"
                  >
                    <Grid3X3 className="w-3.5 h-3.5" />
                    <span>Edges → Grid</span>
                  </button>
                  <button
                    type="button"
                    data-testid="project-skeleton-btn"
                    onClick={() => {
                      onProjectBitfield(
                        analysis.skeletonMask,
                        `Projected ${sourceName} Grassfire Skeleton`,
                        '#D94732'
                      );
                      onClose();
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-[#181C22] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-lg transition-colors cursor-pointer"
                  >
                    Skeleton → Grid
                  </button>
                  <button
                    type="button"
                    data-testid="project-halftone-btn"
                    onClick={() => {
                      onProjectBitfield(
                        analysis.halftoneMask,
                        `Projected ${sourceName} 1-Bit Halftone`,
                        '#181C22'
                      );
                      onClose();
                    }}
                    className="px-2.5 py-1.5 text-xs font-semibold text-[#181C22] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-lg transition-colors cursor-pointer"
                  >
                    1-Bit Photo → Grid
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-lg transition-colors cursor-pointer ml-auto"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'bone' && analysis && boneResult && (
          <div className="overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-[276px_1fr] gap-6">
            {/* Left: Trabecular Bone Crisscross Preview + Upload & Scenes */}
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E695F]">
                  Cortex + Multi-Geometry Lattice
                </span>
                <button
                  type="button"
                  data-testid="bone-nodes-toggle"
                  aria-pressed={showCrossings}
                  onClick={() => setShowCrossings((s) => !s)}
                  className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded-sm border transition-colors cursor-pointer ${
                    showCrossings
                      ? 'bg-[#FFFFFF] text-[#181C22] border-[#181C22]'
                      : 'bg-[#E6E2D7] text-[#5A564D] border-[#D0C9BA]'
                  }`}
                >
                  Crossings
                </button>
              </div>

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const file = e.dataTransfer.files?.[0];
                  if (file) handleImageFile(file);
                }}
                className={`w-[264px] h-[264px] mx-auto bg-[#FFFFFF] border rounded-lg p-1 flex items-center justify-center transition-colors ${
                  dragOver ? 'border-[#295CE0] bg-[#EEF3FF]' : 'border-[#D5CFC2]'
                }`}
              >
                <canvas
                  ref={boneCanvasRef}
                  width={GRID_SIZE}
                  height={GRID_SIZE}
                  data-testid="bone-crisscross-canvas"
                  className="w-[256px] h-[256px] block"
                  style={{ imageRendering: 'pixelated' }}
                />
              </div>

              <button
                type="button"
                data-testid="bone-upload-btn"
                onClick={() => fileInputRef.current?.click()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-lg transition-colors cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Crisscross Any Uploaded Image</span>
              </button>

              {uploadError && (
                <p className="text-[11px] font-medium text-[#C9522B]">{uploadError}</p>
              )}

              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E695F]">
                  Silhouette Target · {sourceName}
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {STUDY_SCENES.map((sc) => {
                    const active = !customGrayscale && sceneKind === sc.id;
                    return (
                      <button
                        key={sc.id}
                        type="button"
                        data-testid={`bone-scene-btn-${sc.id}`}
                        aria-pressed={active}
                        onClick={() => {
                          setCustomGrayscale(null);
                          setSceneKind(sc.id);
                          setSourceName(sc.title);
                          setHasPickedScene(true);
                          setUploadError(null);
                        }}
                        className={`px-1.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#FFFFFF] text-[#181C22] border-[#181C22]'
                            : 'bg-[#EFECE4] text-[#545047] border-[#D5CFC2] hover:bg-[#E4E0D5]'
                        }`}
                      >
                        {sc.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* Right: 5-Geometry Trabecular Mixer, Wolff's Law Telemetry & Projection */}
            <div className="flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-3.5">
                {/* Rigidity & Marrow Porosity Header */}
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Trabecular Rigidity Index
                    </span>
                    <div className="flex items-baseline gap-2">
                      <span
                        data-testid="bone-rigidity"
                        className="text-2xl font-bold font-mono tabular-nums text-[#181C22]"
                      >
                        {boneResult.rigidityIndex}/100
                      </span>
                      <span className="text-xs font-mono tabular-nums text-[#6B665C]">
                        {boneResult.struts.length} active struts
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col items-end">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Marrow Porosity (Wolff&apos;s Law)
                    </span>
                    <span
                      data-testid="bone-porosity"
                      className="text-sm font-bold font-mono tabular-nums text-[#128567]"
                    >
                      {boneResult.porosityPct.toFixed(1)}% hollow ·{' '}
                      {(boneResult.solidRatio * 100).toFixed(1)}% solid
                    </span>
                  </div>
                </div>

                {/* 5-Geometry Crisscross Mixer */}
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Mix &amp; Match Crisscross Geometries
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        data-testid="bone-all-btn"
                        onClick={() => setBoneFamilies(new Set<BoneGeometryKind>(ALL_BONE_GEOMETRIES))}
                        className="px-2 py-0.5 text-[10px] font-mono font-semibold text-[#181C22] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-sm cursor-pointer"
                      >
                        All 5
                      </button>
                      <button
                        type="button"
                        data-testid="bone-clear-btn"
                        onClick={() => setBoneFamilies(new Set<BoneGeometryKind>())}
                        className="px-2 py-0.5 text-[10px] font-mono font-semibold text-[#5A564D] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-sm cursor-pointer"
                      >
                        Shell Only
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5">
                    {BONE_FAMILY_META.map((fam) => {
                      const enabled = boneFamilies.has(fam.id);
                      const count = boneResult.countsByFamily[fam.id];
                      return (
                        <button
                          key={fam.id}
                          type="button"
                          data-testid={`bone-toggle-${fam.id}`}
                          aria-pressed={enabled}
                          onClick={() => {
                            setBoneFamilies((prev) => {
                              const next = new Set(prev);
                              if (next.has(fam.id)) next.delete(fam.id);
                              else next.add(fam.id);
                              return next;
                            });
                          }}
                          className={`flex items-center justify-between gap-3 px-3 py-2 rounded-md border text-left transition-colors cursor-pointer ${
                            enabled
                              ? 'bg-[#FFFFFF] border-[#181C22]'
                              : 'bg-[#EFECE4] border-[#D8D3C7] opacity-70 hover:opacity-100'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-xs shrink-0"
                              style={{
                                backgroundColor: enabled ? fam.color : 'transparent',
                                border: `1.5px solid ${fam.color}`,
                              }}
                            />
                            <div className="flex flex-col min-w-0">
                              <span className="text-xs font-semibold text-[#181C22] leading-tight">
                                {fam.label}
                              </span>
                              <span className="text-[11px] text-[#666158] truncate">
                                {fam.role}
                              </span>
                            </div>
                          </div>
                          <span className="font-mono text-xs font-semibold tabular-nums text-[#181C22] shrink-0">
                            {enabled ? `${count} struts` : 'OFF'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Structural Crisscross Telemetry */}
                <div className="border-y border-[#DDD7C9] py-2.5 grid grid-cols-3 gap-3 text-xs">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Crisscross Nodes
                    </span>
                    <span
                      data-testid="bone-crossings"
                      className="font-mono font-bold text-[#181C22] tabular-nums"
                    >
                      {boneResult.crossingPoints.length} junctions
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Cortex + Truss Bits
                    </span>
                    <span className="font-mono font-bold text-[#295CE0] tabular-nums">
                      {boneResult.trussBitCount.toLocaleString()} b
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Bone Area
                    </span>
                    <span className="font-mono font-bold text-[#181C22] tabular-nums">
                      {boneResult.foregroundArea.toLocaleString()} px²
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <button
                  type="button"
                  data-testid="project-truss-btn"
                  onClick={() => {
                    onProjectBitfield(
                      boneResult.trussMask,
                      `Projected ${sourceName} Bone Crisscross (${boneResult.trussBitCount.toLocaleString()} bits)`,
                      '#295CE0'
                    );
                    onClose();
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#295CE0] hover:bg-[#1E47B5] rounded-lg transition-colors cursor-pointer"
                >
                  <Grid3X3 className="w-3.5 h-3.5" />
                  <span>Bone Truss → Grid</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-lg transition-colors cursor-pointer ml-auto"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}

        {tab === 'morph' && superEval && (
          <div className="overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-[276px_1fr] gap-6">
            {/* Left: Live Gielis Superformula Canvas + Presets */}
            <div className="flex flex-col gap-3">
              <div className="w-[264px] h-[264px] mx-auto bg-[#FFFFFF] border border-[#D5CFC2] rounded-lg p-1 flex items-center justify-center">
                <canvas
                  ref={morphCanvasRef}
                  width={GRID_SIZE}
                  height={GRID_SIZE}
                  data-testid="superformula-canvas"
                  className="w-[256px] h-[256px] block"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E695F]">
                  One Equation → All Forms (Gielis Presets)
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {SUPERFORMULA_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`morph-preset-${preset.id}`}
                      onClick={() => {
                        setSuperParams({ ...preset.params });
                        setActivePresetLabel(preset.label);
                      }}
                      className={`px-1.5 py-1.5 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer truncate ${
                        activePresetLabel === preset.label
                          ? 'bg-[#181C22] text-[#F7F5F0] border-[#181C22]'
                          : 'bg-[#EFECE4] text-[#4E4A42] border-[#D5CFC2] hover:bg-[#E4E0D5]'
                      }`}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Parameters, Curvature DNA Waveform, Invariants, Forge */}
            <div className="flex flex-col justify-between gap-4">
              <div className="flex flex-col gap-3.5">
                <div className="flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    Unified Cesàro Curvature DNA κ(s) · {activePresetLabel}
                  </span>
                  <div className="bg-[#FFFFFF] border border-[#D8D3C7] rounded-md p-1.5">
                    <canvas
                      ref={morphWaveRef}
                      width={480}
                      height={64}
                      className="w-full h-[64px] block"
                    />
                  </div>
                </div>

                {/* Parameter Sliders */}
                <div className="grid grid-cols-2 gap-3 bg-[#EFECE4] border border-[#D8D3C7] rounded-lg p-3">
                  <label className="flex flex-col gap-1 text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="font-sans font-semibold text-[#3F3C36]">
                        Symmetry Order m
                      </span>
                      <span className="font-bold text-[#181C22]">{superParams.m}</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={12}
                      step={1}
                      value={superParams.m}
                      onChange={(e) => {
                        setSuperParams((p) => ({ ...p, m: parseFloat(e.target.value) }));
                        setActivePresetLabel('Custom');
                      }}
                      className="accent-[#7A3EC4] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="font-sans font-semibold text-[#3F3C36]">Pinch n₁</span>
                      <span className="font-bold text-[#181C22]">{superParams.n1.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.3}
                      max={12}
                      step={0.1}
                      value={superParams.n1}
                      onChange={(e) => {
                        setSuperParams((p) => ({ ...p, n1: parseFloat(e.target.value) }));
                        setActivePresetLabel('Custom');
                      }}
                      className="accent-[#7A3EC4] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="font-sans font-semibold text-[#3F3C36]">Cosine Lobe n₂</span>
                      <span className="font-bold text-[#181C22]">{superParams.n2.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.3}
                      max={12}
                      step={0.1}
                      value={superParams.n2}
                      onChange={(e) => {
                        setSuperParams((p) => ({ ...p, n2: parseFloat(e.target.value) }));
                        setActivePresetLabel('Custom');
                      }}
                      className="accent-[#7A3EC4] cursor-pointer"
                    />
                  </label>

                  <label className="flex flex-col gap-1 text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="font-sans font-semibold text-[#3F3C36]">Sine Lobe n₃</span>
                      <span className="font-bold text-[#181C22]">{superParams.n3.toFixed(2)}</span>
                    </div>
                    <input
                      type="range"
                      min={0.3}
                      max={12}
                      step={0.1}
                      value={superParams.n3}
                      onChange={(e) => {
                        setSuperParams((p) => ({ ...p, n3: parseFloat(e.target.value) }));
                        setActivePresetLabel('Custom');
                      }}
                      className="accent-[#7A3EC4] cursor-pointer"
                    />
                  </label>
                </div>

                {/* Live Geometric Invariants */}
                <div className="border-y border-[#DDD7C9] py-2.5 grid grid-cols-3 gap-3 text-xs">
                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Isoperimetric 4πA/P²
                    </span>
                    <span
                      data-testid="morph-isoperimetric"
                      className="font-mono font-bold text-[#181C22] tabular-nums"
                    >
                      {superEval.isoperimetricQuotient.toFixed(3)}
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      Curvature Spikes
                    </span>
                    <span className="font-mono font-bold text-[#D94732] tabular-nums">
                      {superEval.cornerCount} corners
                    </span>
                  </div>
                  <div className="flex flex-col">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                      7×7 Scan Signature
                    </span>
                    <span className="font-mono font-bold text-[#7A3EC4] tabular-nums">
                      {superEval.forgeMaskOffsets.length} bits
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    data-testid="morph-project-btn"
                    onClick={() => {
                      onProjectBitfield(
                        superEval.bitfield256,
                        `Projected Unified ${activePresetLabel} (m=${superParams.m})`,
                        '#7A3EC4'
                      );
                      onClose();
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#181C22] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-lg transition-colors cursor-pointer"
                  >
                    <Grid3X3 className="w-3.5 h-3.5" />
                    <span>Project → Grid</span>
                  </button>
                  <button
                    type="button"
                    data-testid="morph-forge-btn"
                    onClick={handleForgeSuperformula}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#7A3EC4] hover:bg-[#642FA6] rounded-lg transition-colors cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Forge as Custom Form</span>
                  </button>
                </div>

                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-lg transition-colors cursor-pointer ml-auto"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
