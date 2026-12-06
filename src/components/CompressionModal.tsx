import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Download, Layers, RefreshCw, Sparkles, Waypoints, X } from 'lucide-react';
import { GRID_SIZE } from '../game/bitfield';
import {
  compressBitfieldGeometric,
  formatHexPreview,
  type CompressionMethod,
} from '../game/compression';
import type { GeometricFormDef, ShapeId } from '../game/types';

interface CompressionModalProps {
  open: boolean;
  grid: Uint8Array;
  gridVersion: number;
  allForms: readonly GeometricFormDef[];
  selectedShapes: readonly ShapeId[];
  onClose: () => void;
  onLoadDynamicField: () => void;
  onLoadStructuredField: () => void;
  onLoadRandomField: () => void;
}

type InspectLayer = 'geometry' | 'residual' | 'decoded';
type DictScope = 'all' | 'active';

function parseHexRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 41;
  const g = parseInt(clean.slice(2, 4), 16) || 92;
  const b = parseInt(clean.slice(4, 6), 16) || 224;
  return [r, g, b];
}

export const CompressionModal: React.FC<CompressionModalProps> = ({
  open,
  grid,
  gridVersion,
  allForms,
  selectedShapes,
  onClose,
  onLoadDynamicField,
  onLoadStructuredField,
  onLoadRandomField,
}) => {
  const [method, setMethod] = useState<CompressionMethod>('dynamic');
  const [dictScope, setDictScope] = useState<DictScope>('all');
  const [layer, setLayer] = useState<InspectLayer>('geometry');
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);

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

  const dictionary = useMemo(() => {
    if (dictScope === 'active' && selectedShapes.length > 0) {
      const activeSet = new Set(selectedShapes);
      const filtered = allForms.filter((f) => activeSet.has(f.id));
      if (filtered.length > 0) return filtered;
    }
    return allForms;
  }, [dictScope, selectedShapes, allForms]);

  const result = useMemo(() => {
    if (!open) return null;
    void gridVersion;
    return compressBitfieldGeometric(grid, method, dictionary);
  }, [open, grid, gridVersion, method, dictionary]);

  // Draw the selected decomposition layer cleanly onto the 256x256 inspection canvas
  useEffect(() => {
    if (!open || !result) return;
    const canvas = previewCanvasRef.current;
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

    if (layer === 'decoded') {
      const rec = result.reconstructed;
      for (let i = 0; i < rec.length; i++) {
        if (rec[i] === 1) {
          setPx(i, 24, 28, 34);
        } else {
          setPx(i, 247, 245, 240);
        }
      }
      ctx.putImageData(img, 0, 0);
      return;
    }

    if (layer === 'residual') {
      const src = method === 'quadtree' ? result.reconstructed : result.residualLayer;
      for (let i = 0; i < src.length; i++) {
        if (src[i] === 1) {
          setPx(i, 201, 82, 43);
        } else {
          setPx(i, 247, 245, 240);
        }
      }
      ctx.putImageData(img, 0, 0);
      return;
    }

    // layer === 'geometry'
    if (method === 'dynamic') {
      // Muted residual backdrop so dynamic forms pop cleanly
      for (let i = 0; i < result.residualLayer.length; i++) {
        if (result.residualLayer[i] === 1) {
          setPx(i, 214, 209, 198);
        } else {
          setPx(i, 247, 245, 240);
        }
      }

      // Highlight covered dynamic bits by family
      const { vortexForms, movementForms, incrementalForms, spaceJumpForms } = result.dynamicForms;
      for (const f of spaceJumpForms) {
        for (const p of f.points) setPx(p.y * GRID_SIZE + p.x, 122, 62, 196); // #7A3EC4 violet
      }
      for (const f of incrementalForms) {
        for (const p of f.points) setPx(p.y * GRID_SIZE + p.x, 184, 116, 20); // #B87414 ochre
      }
      for (const f of movementForms) {
        for (const p of f.points) setPx(p.y * GRID_SIZE + p.x, 11, 127, 168); // #0B7FA8 teal
      }
      for (const f of vortexForms) {
        for (const p of f.points) setPx(p.y * GRID_SIZE + p.x, 217, 71, 50); // #D94732 vermilion
      }
      ctx.putImageData(img, 0, 0);

      // 1. Space-Jump dashed violet trajectories
      ctx.save();
      ctx.strokeStyle = 'rgba(122, 62, 196, 0.72)';
      ctx.lineWidth = 0.9;
      ctx.setLineDash([2.5, 2]);
      for (const f of spaceJumpForms) {
        if (f.points.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(f.points[0].x + 0.5, f.points[0].y + 0.5);
        const last = f.points[f.points.length - 1];
        ctx.lineTo(last.x + 0.5, last.y + 0.5);
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // 2. Incremental accelerating ochre curves + expanding nodes
      ctx.strokeStyle = 'rgba(184, 116, 20, 0.92)';
      ctx.fillStyle = '#B87414';
      ctx.lineWidth = 1.15;
      for (const f of incrementalForms) {
        if (f.points.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(f.points[0].x + 0.5, f.points[0].y + 0.5);
        for (let i = 1; i < f.points.length; i++) {
          ctx.lineTo(f.points[i].x + 0.5, f.points[i].y + 0.5);
        }
        ctx.stroke();
        for (const p of f.points) {
          ctx.fillRect(p.x - 0.5, p.y - 0.5, 2, 2);
        }
      }

      // 3. Movement kinetic teal chain trails
      ctx.strokeStyle = '#0B7FA8';
      ctx.lineWidth = 1.3;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      for (const f of movementForms) {
        if (f.points.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(f.points[0].x + 0.5, f.points[0].y + 0.5);
        for (let i = 1; i < f.points.length; i++) {
          ctx.lineTo(f.points[i].x + 0.5, f.points[i].y + 0.5);
        }
        ctx.stroke();
      }

      // 3b. Vortex Archimedean spiral vermilion coils + focal core
      ctx.strokeStyle = '#D94732';
      ctx.fillStyle = '#D94732';
      ctx.lineWidth = 1.35;
      for (const f of vortexForms) {
        if (f.points.length < 2) continue;
        ctx.beginPath();
        ctx.moveTo(f.points[0].x + 0.5, f.points[0].y + 0.5);
        for (let i = 1; i < f.points.length; i++) {
          ctx.lineTo(f.points[i].x + 0.5, f.points[i].y + 0.5);
        }
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(f.cx + 0.5, f.cy + 0.5, 1.6, 0, Math.PI * 2);
        ctx.fill();
      }

      // 4. Non-Local Self-Similarity 8x8 block jumps (carmine boxes + teleport chords)
      for (const j of result.dynamicForms.selfSimJumps) {
        const sx = j.srcBx * 8;
        const sy = j.srcBy * 8;
        const dx = j.dstBx * 8;
        const dy = j.dstBy * 8;
        ctx.strokeStyle = 'rgba(186, 52, 94, 0.45)';
        ctx.lineWidth = 0.8;
        ctx.setLineDash([2, 2]);
        ctx.beginPath();
        ctx.moveTo(sx + 4, sy + 4);
        ctx.lineTo(dx + 4, dy + 4);
        ctx.stroke();
        ctx.setLineDash([]);

        ctx.strokeStyle = '#BA345E';
        ctx.lineWidth = 1.1;
        ctx.strokeRect(sx + 0.5, sy + 0.5, 8, 8);
        ctx.fillStyle = 'rgba(186, 52, 94, 0.20)';
        ctx.fillRect(dx + 0.5, dy + 0.5, 8, 8);
        ctx.strokeRect(dx + 0.5, dy + 0.5, 8, 8);
      }
      ctx.restore();
      return;
    }

    if (method === 'quadtree') {
      for (let i = 0; i < GRID_SIZE * GRID_SIZE; i++) {
        setPx(i, 247, 245, 240);
      }
      for (const leaf of result.quadtreeLeaves) {
        if (leaf.value === 1) {
          const [r, g, b] = leaf.size > 1 ? [41, 92, 224] : [38, 44, 54];
          for (let dy = 0; dy < leaf.size; dy++) {
            const rowBase = (leaf.y + dy) * GRID_SIZE + leaf.x;
            for (let dx = 0; dx < leaf.size; dx++) {
              setPx(rowBase + dx, r, g, b);
            }
          }
        }
      }
      ctx.putImageData(img, 0, 0);

      ctx.strokeStyle = 'rgba(41, 92, 224, 0.35)';
      ctx.lineWidth = 0.75;
      ctx.beginPath();
      for (const leaf of result.quadtreeLeaves) {
        if (leaf.size >= 4) {
          ctx.rect(leaf.x + 0.5, leaf.y + 0.5, leaf.size, leaf.size);
        }
      }
      ctx.stroke();
      return;
    }

    // Static Shape Dictionary / Hybrid geometry view
    for (let i = 0; i < result.residualLayer.length; i++) {
      if (result.residualLayer[i] === 1) {
        setPx(i, 214, 209, 198);
      } else {
        setPx(i, 247, 245, 240);
      }
    }

    for (const prim of result.primitives) {
      const form = dictionary[prim.dictIndex];
      if (!form) continue;
      const [r, g, b] = parseHexRgb(form.color);
      for (const off of form.offsets) {
        const gx = prim.x + off.dx;
        const gy = prim.y + off.dy;
        if (gx < GRID_SIZE && gy < GRID_SIZE) {
          setPx(gy * GRID_SIZE + gx, r, g, b);
        }
      }
    }
    ctx.putImageData(img, 0, 0);

    ctx.lineWidth = 0.85;
    for (const prim of result.primitives) {
      ctx.strokeStyle = prim.color;
      ctx.strokeRect(prim.x + 0.5, prim.y + 0.5, prim.width, prim.height);
    }
  }, [open, result, layer, method, dictionary]);

  if (!open || !result) return null;

  const { stats, dynamicForms } = result;
  const deltaPct = stats.percentOfOriginal - 100;
  const isCompressed = stats.compressedBits < stats.originalBits;
  const totalBar = Math.max(1, stats.compressedBits);
  const headerPct = (stats.headerBits / totalBar) * 100;
  const geomPct = (stats.geometryBits / totalBar) * 100;
  const resPct = (stats.residualBits / totalBar) * 100;

  const handleDownloadBinary = () => {
    const copy = new Uint8Array(result.bytes.length);
    copy.set(result.bytes);
    const blob = new Blob([copy.buffer], { type: 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bitform-256x256-${method}.bfgc`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(24,28,34,0.56)] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="compression-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[820px] bg-[#F7F5F0] border border-[#D5CFC2] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-3.5 border-b border-[#DDD7C9] bg-[#EFECE4] flex-wrap">
          <div className="flex items-center gap-3 flex-wrap">
            <h2
              id="compression-modal-title"
              className="text-lg font-bold tracking-tight text-[#181C22]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Geometric Compression
            </h2>
            <div
              role="tablist"
              aria-label="Geometric compression algorithm"
              className="flex items-center p-0.5 bg-[#E2DDD1] rounded-md border border-[#D0C9BA]"
            >
              {(
                [
                  { id: 'dynamic', label: 'Dynamic Forms' },
                  { id: 'hybrid', label: 'Hybrid' },
                  { id: 'dictionary', label: 'Shape Dict' },
                  { id: 'quadtree', label: 'Quadtree' },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  role="tab"
                  aria-selected={method === opt.id}
                  onClick={() => setMethod(opt.id)}
                  className={`px-2.5 py-1 text-xs font-semibold rounded-xs transition-colors cursor-pointer whitespace-nowrap ${
                    method === opt.id
                      ? 'bg-[#181C22] text-[#F7F5F0]'
                      : 'text-[#545047] hover:text-[#181C22]'
                  }`}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            aria-label="Close Geometric Compression"
            onClick={onClose}
            className="p-1.5 text-[#4B473F] hover:text-[#181C22] hover:bg-[#E3DFD4] rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-[276px_1fr] gap-6">
          {/* Left: 256x256 Visual Decomposition Inspector */}
          <div className="flex flex-col gap-3">
            <div
              role="group"
              aria-label="Decomposition preview layer"
              className="flex items-center p-0.5 bg-[#E6E2D7] rounded-md border border-[#D5CFC2] w-full"
            >
              {(
                [
                  { id: 'geometry', label: 'Geometry' },
                  { id: 'residual', label: 'Residual' },
                  { id: 'decoded', label: 'Decoded' },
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

            <div className="w-[264px] h-[264px] mx-auto bg-[#FFFFFF] border border-[#D5CFC2] rounded-lg p-1 flex items-center justify-center">
              <canvas
                ref={previewCanvasRef}
                width={GRID_SIZE}
                height={GRID_SIZE}
                data-testid="compression-preview-canvas"
                className="w-[256px] h-[256px] block"
                style={{ imageRendering: 'pixelated' }}
              />
            </div>

            {/* 3-Way Field Source Testbed */}
            <div className="flex flex-col gap-1.5 pt-1">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-[#6E695F]">
                Test Bitfield Source
              </span>
              <div className="grid grid-cols-3 gap-1">
                <button
                  type="button"
                  data-testid="load-dynamic-field-btn"
                  onClick={onLoadDynamicField}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-[#181C22] bg-[#FFFFFF] hover:bg-[#EFECE4] border border-[#181C22] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Waypoints className="w-3 h-3 text-[#7A3EC4]" />
                  <span>Dynamic</span>
                </button>
                <button
                  type="button"
                  data-testid="load-structured-field-btn"
                  onClick={onLoadStructuredField}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-semibold text-[#181C22] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3 h-3 text-[#295CE0]" />
                  <span>Static</span>
                </button>
                <button
                  type="button"
                  data-testid="load-random-field-btn"
                  onClick={onLoadRandomField}
                  className="flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium text-[#4E4A42] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Random</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right: Honest Compression Metrics & Dynamic Form Families */}
          <div className="flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-4">
              {/* Primary Size & Ratio Readout */}
              <div className="flex items-baseline justify-between gap-3 flex-wrap">
                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    Encoded Bitstream Size
                  </span>
                  <div className="flex items-baseline gap-2">
                    <span
                      data-testid="compression-encoded-bits"
                      className="text-2xl font-bold font-mono tabular-nums text-[#181C22]"
                    >
                      {stats.compressedBits.toLocaleString()} b
                    </span>
                    <span className="text-xs font-mono tabular-nums text-[#6B665C]">
                      ({stats.compressedBytes.toLocaleString()} B / 8,192 B raw)
                    </span>
                  </div>
                </div>

                <div className="flex flex-col items-end">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    Ratio · Delta
                  </span>
                  <span
                    data-testid="compression-ratio"
                    className={`text-sm font-bold font-mono tabular-nums ${
                      isCompressed ? 'text-[#128567]' : 'text-[#C9522B]'
                    }`}
                  >
                    {stats.compressionRatio.toFixed(2)}× ({deltaPct >= 0 ? '+' : ''}
                    {deltaPct.toFixed(1)}%)
                  </span>
                </div>
              </div>

              {/* Segmented Bitstream Composition Bar */}
              <div className="flex flex-col gap-1.5">
                <div className="w-full h-2.5 bg-[#E2DDD1] rounded-xs overflow-hidden flex">
                  <div
                    style={{ width: `${Math.max(1.2, headerPct)}%` }}
                    className="h-full bg-[#181C22]"
                    title={`Header: ${stats.headerBits} bits`}
                  />
                  <div
                    style={{ width: `${geomPct}%` }}
                    className="h-full bg-[#295CE0]"
                    title={`Geometry: ${stats.geometryBits} bits`}
                  />
                  <div
                    style={{ width: `${resPct}%` }}
                    className="h-full bg-[#C9522B]"
                    title={`Residual: ${stats.residualBits} bits`}
                  />
                </div>
                <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-[#59554C] flex-wrap gap-2">
                  <span>
                    <strong className="text-[#181C22]">Header</strong> {stats.headerBits}b
                  </span>
                  <span>
                    <strong className="text-[#295CE0]">
                      {method === 'quadtree'
                        ? 'Quadtree'
                        : method === 'dynamic'
                          ? 'Dynamic Forms'
                          : 'Geometry'}
                    </strong>{' '}
                    {stats.geometryBits.toLocaleString()}b
                  </span>
                  <span>
                    <strong className="text-[#C9522B]">Residual</strong>{' '}
                    {stats.residualBits.toLocaleString()}b
                  </span>
                </div>
              </div>

              {/* Dynamic Form Family Breakdown OR Static Dictionary Scope */}
              {method === 'dynamic' ? (
                <div
                  data-testid="dynamic-families-grid"
                  className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-0.5 text-[11px] font-mono tabular-nums"
                >
                  <div className="border-l-2 border-[#D94732] pl-2 flex flex-col">
                    <span className="text-[10px] font-sans font-semibold text-[#D94732] uppercase">
                      Vortex
                    </span>
                    <span className="font-semibold text-[#181C22]">
                      {dynamicForms.vortexForms.length} spirals
                    </span>
                    <span className="text-[#6E695F]">{dynamicForms.vortexBits}b</span>
                  </div>
                  <div className="border-l-2 border-[#0B7FA8] pl-2 flex flex-col">
                    <span className="text-[10px] font-sans font-semibold text-[#0B7FA8] uppercase">
                      Movement
                    </span>
                    <span className="font-semibold text-[#181C22]">
                      {dynamicForms.movementForms.length} paths
                    </span>
                    <span className="text-[#6E695F]">{dynamicForms.movementBits}b</span>
                  </div>
                  <div className="border-l-2 border-[#B87414] pl-2 flex flex-col">
                    <span className="text-[10px] font-sans font-semibold text-[#B87414] uppercase">
                      Incremental
                    </span>
                    <span className="font-semibold text-[#181C22]">
                      {dynamicForms.incrementalForms.length} arcs
                    </span>
                    <span className="text-[#6E695F]">{dynamicForms.incrementalBits}b</span>
                  </div>
                  <div className="border-l-2 border-[#7A3EC4] pl-2 flex flex-col">
                    <span className="text-[10px] font-sans font-semibold text-[#7A3EC4] uppercase">
                      Space-Jump
                    </span>
                    <span className="font-semibold text-[#181C22]">
                      {dynamicForms.spaceJumpForms.length} rays
                    </span>
                    <span className="text-[#6E695F]">{dynamicForms.spaceJumpBits}b</span>
                  </div>
                  <div className="border-l-2 border-[#BA345E] pl-2 flex flex-col">
                    <span className="text-[10px] font-sans font-semibold text-[#BA345E] uppercase">
                      Self-Sim
                    </span>
                    <span className="font-semibold text-[#181C22]">
                      {dynamicForms.selfSimJumps.length} jumps
                    </span>
                    <span className="text-[#6E695F]">{dynamicForms.selfSimBits}b</span>
                  </div>
                </div>
              ) : (
                method !== 'quadtree' && (
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#635E54] flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" />
                      Shape Dictionary ({dictionary.length} forms)
                    </span>
                    <div className="flex items-center p-0.5 bg-[#E6E2D7] rounded-md border border-[#D5CFC2]">
                      <button
                        type="button"
                        aria-pressed={dictScope === 'all'}
                        onClick={() => setDictScope('all')}
                        className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded-xs transition-colors cursor-pointer ${
                          dictScope === 'all'
                            ? 'bg-[#FFFFFF] text-[#181C22]'
                            : 'text-[#5A564D] hover:text-[#181C22]'
                        }`}
                      >
                        All 2D–7D + Mythic
                      </button>
                      <button
                        type="button"
                        aria-pressed={dictScope === 'active'}
                        disabled={selectedShapes.length === 0}
                        onClick={() => setDictScope('active')}
                        className={`px-2 py-0.5 text-[11px] font-mono font-semibold rounded-xs transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          dictScope === 'active'
                            ? 'bg-[#FFFFFF] text-[#181C22]'
                            : 'text-[#5A564D] hover:text-[#181C22]'
                        }`}
                      >
                        Active ({selectedShapes.length})
                      </button>
                    </div>
                  </div>
                )
              )}

              {/* Formal Mathematical Codec Diagnostics */}
              <div className="border-y border-[#DDD7C9] py-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-xs">
                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    Lossless Round-Trip
                  </span>
                  <span
                    data-testid="compression-lossless"
                    className={`font-mono font-semibold tabular-nums ${
                      stats.losslessVerified ? 'text-[#128567]' : 'text-[#C9522B]'
                    }`}
                  >
                    {stats.losslessVerified
                      ? '65,536 / 65,536 bits ✓'
                      : `${stats.bitErrors} bit errors`}
                  </span>
                </div>

                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    Shannon Entropy H(p)
                  </span>
                  <span className="font-mono font-medium text-[#181C22] tabular-nums">
                    {stats.fieldEntropy.toFixed(3)} b/bit
                    {method !== 'quadtree' ? ` → ${stats.residualEntropy.toFixed(3)} res` : ''}
                  </span>
                </div>

                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    {method === 'quadtree'
                      ? 'Quadtree Nodes'
                      : method === 'dynamic'
                        ? 'Dynamic Forms Extracted'
                        : 'Static Primitives'}
                  </span>
                  <span className="font-mono font-medium text-[#181C22] tabular-nums">
                    {method === 'quadtree'
                      ? `${stats.quadtreeLeaves.toLocaleString()} leaves · ${stats.quadtreeSplits.toLocaleString()} splits`
                      : `${stats.primitiveCount.toLocaleString()} forms · ${stats.bitsCoveredByGeometry.toLocaleString()} bits`}
                  </span>
                </div>

                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    Residual Curve · Speed
                  </span>
                  <span className="font-mono font-medium text-[#181C22] tabular-nums">
                    {stats.residualEncoding} · {stats.encodeMs.toFixed(1)}ms /{' '}
                    {stats.decodeMs.toFixed(1)}ms
                  </span>
                </div>
              </div>

              {/* Raw Packed BFGC Binary Header Preview */}
              <div className="flex flex-col gap-1">
                <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                  Packed BFGC v2 Bitstream (First 18 Bytes)
                </span>
                <div className="px-2.5 py-1.5 bg-[#EFECE4] border border-[#D8D3C7] rounded-md font-mono text-[11px] text-[#3F3C36] tracking-wide truncate">
                  {formatHexPreview(result.bytes, 18)}
                </div>
              </div>
            </div>

            {/* Footer */}
            <div className="flex items-center justify-between gap-2 pt-1 flex-wrap">
              <span className="text-[11px] text-[#635E54]">
                {method === 'dynamic'
                  ? 'Extracts Archimedean vortex spirals, Freeman motion paths, accelerating arcs, strided space-jumps, rotated 8×8 copies, and Hilbert residuals.'
                  : stats.fieldEntropy > 0.96
                    ? 'Fair 50/50 noise sits at the Shannon limit (1.0 b/bit), so any lossless codec expands.'
                    : 'Low-entropy geometric structure lets primitives & quadrants collapse redundant bits.'}
              </span>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  onClick={handleDownloadBinary}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#181C22] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-lg transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Export .bfgc</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-1.5 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] rounded-lg transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
