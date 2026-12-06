import React, { useEffect, useMemo, useState } from 'react';
import { Check, Plus, RotateCcw, X } from 'lucide-react';
import { scanBitfieldForShape } from '../game/bitfield';
import {
  buildCustomPolygonFromBits,
  createCustomFormDef,
  fibonacciSequence,
  generateFibonacciAugmentedTriangles,
  hexToRgba,
} from '../game/customForms';
import type {
  BitOffset,
  BitPolarity,
  Chirality,
  FibAngleMode,
  GeometricFormDef,
} from '../game/types';

interface FormForgeModalProps {
  open: boolean;
  grid: Uint8Array;
  threshold: number;
  polarity: BitPolarity;
  existingCustomCount: number;
  onClose: () => void;
  onCreateForm: (form: GeometricFormDef) => void;
}

type ForgeTab = 'fibonacci' | 'polygon';
type DrawSymmetry = 'free' | 'mirror-x' | 'rotate-4';

const INK_SWATCHES = [
  { hex: '#C9522B', label: 'Terracotta' },
  { hex: '#B87414', label: 'Ochre' },
  { hex: '#128567', label: 'Viridian' },
  { hex: '#295CE0', label: 'Cobalt' },
  { hex: '#7A3EC4', label: 'Violet' },
  { hex: '#8E3B46', label: 'Carmine' },
] as const;

const DRAW_GRID_SIZE = 9;

// Asymmetric kite/scalene default seed so users immediately see a valid asymmetric polygon
const DEFAULT_POLYGON_BITS: BitOffset[] = [
  { dx: 4, dy: 1 },
  { dx: 6, dy: 2 },
  { dx: 7, dy: 4 },
  { dx: 6, dy: 6 },
  { dx: 3, dy: 7 },
  { dx: 1, dy: 5 },
  { dx: 2, dy: 2 },
  { dx: 4, dy: 4 },
];

export const FormForgeModal: React.FC<FormForgeModalProps> = ({
  open,
  grid,
  threshold,
  polarity,
  existingCustomCount,
  onClose,
  onCreateForm,
}) => {
  const [tab, setTab] = useState<ForgeTab>('fibonacci');

  // Fibonacci augmentation controls
  const [steps, setSteps] = useState<number>(4);
  const [angleMode, setAngleMode] = useState<FibAngleMode>('golden');
  const [chirality, setChirality] = useState<Chirality>('ccw');

  // Custom polygon bit-plot controls
  const [plottedBits, setPlottedBits] = useState<BitOffset[]>(DEFAULT_POLYGON_BITS);
  const [drawSymmetry, setDrawSymmetry] = useState<DrawSymmetry>('free');

  // Common form identity
  const [color, setColor] = useState<string>('#295CE0');
  const [customName, setCustomName] = useState<string>('');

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

  const fibSeq = useMemo(() => fibonacciSequence(steps), [steps]);

  const generated = useMemo(() => {
    if (tab === 'fibonacci') {
      return generateFibonacciAugmentedTriangles({ steps, angleMode, chirality });
    }
    return buildCustomPolygonFromBits(plottedBits);
  }, [tab, steps, angleMode, chirality, plottedBits]);

  const defaultSuggestedName = useMemo(() => {
    if (tab === 'fibonacci') {
      const deg = angleMode === 'equilateral' ? '60' : angleMode === 'golden' ? '72' : '90';
      return `Fib-Δ${steps} ${deg}°${chirality === 'ccw' ? 'L' : 'R'}`;
    }
    return `Form ${existingCustomCount + 1}`;
  }, [tab, steps, angleMode, chirality, existingCustomCount]);

  const previewMathLabel = useMemo(() => {
    if (tab === 'fibonacci') {
      const deg = angleMode === 'equilateral' ? '60°' : angleMode === 'golden' ? '72°' : '90°';
      return `F(${fibSeq.join(',')}) · ${deg}`;
    }
    return `χ=${generated.validation.eulerCharacteristic} · ${generated.validation.faceCount}Δ`;
  }, [tab, angleMode, fibSeq, generated.validation]);

  // Live scan of the current 256x256 bitfield so the player sees real match frequency before forging
  const liveMatchCount = useMemo(() => {
    if (!open || !generated.validation.isValid) return 0;
    const tempId = '__forge_preview__';
    const previewForm = createCustomFormDef({
      id: tempId,
      name: 'Preview',
      mathLabel: previewMathLabel,
      hotkey: '',
      color,
      generated,
    });
    const matches = scanBitfieldForShape(grid, tempId, {
      threshold,
      polarity,
      nonOverlapping: true,
      customForms: { [tempId]: previewForm },
    });
    return matches.length;
  }, [open, generated, previewMathLabel, color, grid, threshold, polarity]);

  if (!open) return null;

  const plottedSet = new Set(plottedBits.map((b) => `${b.dx},${b.dy}`));
  const fibBitSet = new Set(generated.offsets.map((b) => `${b.dx},${b.dy}`));

  const togglePlotCell = (dx: number, dy: number) => {
    const coords: BitOffset[] = [{ dx, dy }];
    if (drawSymmetry === 'mirror-x') {
      coords.push({ dx: DRAW_GRID_SIZE - 1 - dx, dy });
    } else if (drawSymmetry === 'rotate-4') {
      coords.push(
        { dx: DRAW_GRID_SIZE - 1 - dy, dy: dx },
        { dx: DRAW_GRID_SIZE - 1 - dx, dy: DRAW_GRID_SIZE - 1 - dy },
        { dx: dy, dy: DRAW_GRID_SIZE - 1 - dx }
      );
    }

    const primaryExists = plottedSet.has(`${dx},${dy}`);
    const nextMap = new Map<string, BitOffset>();
    for (const b of plottedBits) {
      nextMap.set(`${b.dx},${b.dy}`, b);
    }

    for (const c of coords) {
      const key = `${c.dx},${c.dy}`;
      if (primaryExists) {
        nextMap.delete(key);
      } else if (nextMap.size < 14) {
        nextMap.set(key, c);
      }
    }

    setPlottedBits(Array.from(nextMap.values()));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!generated.validation.isValid) return;

    const cleanName = customName.trim() || defaultSuggestedName;
    const id = `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const nextHotkeyNum = existingCustomCount + 4; // 1..3 are built-in Fib-Δ3..5
    const hotkey = nextHotkeyNum <= 9 ? String(nextHotkeyNum) : '';

    const newForm = createCustomFormDef({
      id,
      name: cleanName.slice(0, 16),
      mathLabel: previewMathLabel,
      hotkey,
      color,
      generated,
    });
    onCreateForm(newForm);
    setCustomName('');
  };

  // For Draw Polygon preview, align trimmed geometry back onto the 9x9 canvas
  let polyMinX = 0;
  let polyMinY = 0;
  if (tab === 'polygon' && plottedBits.length > 0) {
    polyMinX = Math.min(...plottedBits.map((b) => b.dx));
    polyMinY = Math.min(...plottedBits.map((b) => b.dy));
  }

  const v = generated.validation;
  const fibGridSize = generated.width;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-[rgba(24,28,34,0.56)] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="forge-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-[740px] bg-[#F7F5F0] border border-[#D5CFC2] rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-[#DDD7C9] bg-[#EFECE4]">
          <div className="flex items-center gap-3">
            <h2
              id="forge-modal-title"
              className="text-lg font-bold tracking-tight text-[#181C22]"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Geometric Form Forge
            </h2>
            <div
              role="tablist"
              aria-label="Form construction mode"
              className="flex items-center p-0.5 bg-[#E2DDD1] rounded-md border border-[#D0C9BA]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'fibonacci'}
                onClick={() => setTab('fibonacci')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-xs transition-colors cursor-pointer ${
                  tab === 'fibonacci'
                    ? 'bg-[#181C22] text-[#F7F5F0]'
                    : 'text-[#545047] hover:text-[#181C22]'
                }`}
              >
                Fibonacci Triangles
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === 'polygon'}
                onClick={() => setTab('polygon')}
                className={`px-2.5 py-1 text-xs font-semibold rounded-xs transition-colors cursor-pointer ${
                  tab === 'polygon'
                    ? 'bg-[#181C22] text-[#F7F5F0]'
                    : 'text-[#545047] hover:text-[#181C22]'
                }`}
              >
                Plot Custom Bits
              </button>
            </div>
          </div>

          <button
            type="button"
            aria-label="Close Form Forge"
            onClick={onClose}
            className="p-1.5 text-[#4B473F] hover:text-[#181C22] hover:bg-[#E3DFD4] rounded-md transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Main 2-column Drafting Body */}
        <form onSubmit={handleSubmit} className="overflow-y-auto p-5 grid grid-cols-1 md:grid-cols-[270px_1fr] gap-6">
          {/* Left: Live Vector + Binary Lattice Preview */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-between text-[11px] font-mono text-[#635E54]">
              <span>
                {tab === 'fibonacci'
                  ? `LATTICE ${fibGridSize}×${fibGridSize} · ${generated.offsets.length} BITS`
                  : `PLOT 9×9 · ${plottedBits.length}/14 BITS`}
              </span>
              {tab === 'polygon' && (
                <button
                  type="button"
                  onClick={() => setPlottedBits([])}
                  className="inline-flex items-center gap-1 text-[#4E4A42] hover:text-[#181C22] cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              )}
            </div>

            {tab === 'fibonacci' ? (
              <div className="w-[260px] h-[260px] mx-auto bg-[#FFFFFF] border border-[#D5CFC2] rounded-lg p-2.5 flex items-center justify-center">
                <svg
                  viewBox={`0 0 ${fibGridSize} ${fibGridSize}`}
                  className="w-full h-full"
                  aria-label="Fibonacci augmented triangle bit-mask preview"
                >
                  {/* Binary cells */}
                  {Array.from({ length: fibGridSize * fibGridSize }).map((_, idx) => {
                    const gx = idx % fibGridSize;
                    const gy = Math.floor(idx / fibGridSize);
                    const isOne = fibBitSet.has(`${gx},${gy}`);
                    return (
                      <g key={idx}>
                        <rect
                          x={gx}
                          y={gy}
                          width={1}
                          height={1}
                          fill={isOne ? '#181C22' : '#F7F5F0'}
                          stroke="#E5E0D5"
                          strokeWidth={0.04}
                        />
                        <text
                          x={gx + 0.5}
                          y={gy + 0.55}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize={0.42}
                          fontFamily="JetBrains Mono, monospace"
                          fontWeight={600}
                          fill={isOne ? '#F7F5F0' : '#BDB7A9'}
                        >
                          {isOne ? '1' : '0'}
                        </text>
                      </g>
                    );
                  })}

                  {/* Augmented Fibonacci triangles */}
                  {generated.geometry.triangles.map((t, idx) => {
                    const total = generated.geometry.triangles.length;
                    const frac = total > 1 ? idx / (total - 1) : 0;
                    const alpha = Math.max(0.14, 0.42 - frac * 0.24);
                    return (
                      <polygon
                        key={idx}
                        points={`${t.a.x},${t.a.y} ${t.b.x},${t.b.y} ${t.c.x},${t.c.y}`}
                        fill={hexToRgba(color, alpha)}
                        stroke={color}
                        strokeWidth={0.14}
                        strokeLinejoin="round"
                      />
                    );
                  })}

                  {/* Fibonacci spiral spine */}
                  {generated.geometry.spiralPath && generated.geometry.spiralPath.length >= 2 && (
                    <polyline
                      points={generated.geometry.spiralPath.map((p) => `${p.x},${p.y}`).join(' ')}
                      fill="none"
                      stroke="#181C22"
                      strokeWidth={0.08}
                      strokeDasharray="0.18 0.12"
                      strokeLinecap="round"
                    />
                  )}
                </svg>
              </div>
            ) : (
              <div className="relative w-[260px] h-[260px] mx-auto bg-[#FFFFFF] border border-[#D5CFC2] rounded-lg p-2.5">
                <div
                  className="grid w-full h-full relative"
                  style={{
                    gridTemplateColumns: `repeat(${DRAW_GRID_SIZE}, minmax(0, 1fr))`,
                    gridTemplateRows: `repeat(${DRAW_GRID_SIZE}, minmax(0, 1fr))`,
                  }}
                >
                  {Array.from({ length: DRAW_GRID_SIZE * DRAW_GRID_SIZE }).map((_, idx) => {
                    const dx = idx % DRAW_GRID_SIZE;
                    const dy = Math.floor(idx / DRAW_GRID_SIZE);
                    const active = plottedSet.has(`${dx},${dy}`);
                    return (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`Bit cell ${dx},${dy}, ${active ? '1' : '0'}`}
                        onClick={() => togglePlotCell(dx, dy)}
                        className={`border border-[#E5E0D5] text-[10px] font-mono font-semibold flex items-center justify-center transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#181C22] text-[#F7F5F0]'
                            : 'bg-[#F7F5F0] text-[#BDB7A9] hover:bg-[#EAE5DA]'
                        }`}
                      >
                        {active ? '1' : '0'}
                      </button>
                    );
                  })}

                  {/* Non-blocking SVG overlay of the triangulated geometric complex */}
                  <svg
                    viewBox={`0 0 ${DRAW_GRID_SIZE} ${DRAW_GRID_SIZE}`}
                    className="absolute inset-0 w-full h-full pointer-events-none"
                    aria-hidden="true"
                  >
                    {generated.geometry.triangles.map((t, idx) => (
                      <polygon
                        key={idx}
                        points={`${t.a.x + polyMinX},${t.a.y + polyMinY} ${t.b.x + polyMinX},${t.b.y + polyMinY} ${t.c.x + polyMinX},${t.c.y + polyMinY}`}
                        fill={hexToRgba(color, 0.28)}
                        stroke={color}
                        strokeWidth={0.14}
                        strokeLinejoin="round"
                      />
                    ))}
                  </svg>
                </div>
              </div>
            )}

            {/* Live Match Scan Readout on the Active 256x256 Bitfield */}
            <div className="border-t border-[#DDD7C9] pt-2.5 flex items-baseline justify-between text-xs font-mono tabular-nums">
              <span className="text-[#6E695F] uppercase text-[10px] font-semibold tracking-wider">
                256×256 Field Preview
              </span>
              <span
                data-testid="forge-live-matches"
                className={`font-semibold ${
                  v.isValid && liveMatchCount > 0 ? 'text-[#128567]' : 'text-[#5A564D]'
                }`}
              >
                {v.isValid
                  ? `${liveMatchCount} ${liveMatchCount === 1 ? 'match' : 'matches'} (${Math.round(threshold * 100)}%)`
                  : '—'}
              </span>
            </div>
          </div>

          {/* Right: Parameters + Formal Geometric Rules Invariants */}
          <div className="flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-4">
              {tab === 'fibonacci' ? (
                <>
                  {/* Augmentation Steps (Fibonacci sequence 1, 1, 2, 3, 5) */}
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#635E54]">
                        Augmentation Steps
                      </span>
                      <span className="text-xs font-mono text-[#181C22]">
                        F = [{fibSeq.join(', ')}]
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          aria-pressed={steps === n}
                          onClick={() => setSteps(n)}
                          className={`py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors cursor-pointer ${
                            steps === n
                              ? 'bg-[#181C22] text-[#F7F5F0] border-[#181C22]'
                              : 'bg-[#EFECE4] text-[#4E4A42] border-[#D5CFC2] hover:bg-[#E5E1D6]'
                          }`}
                        >
                          {n}Δ
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Angle Rule & Chirality */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#635E54]">
                        Turn Angle Rule
                      </span>
                      <div className="grid grid-cols-3 gap-1">
                        {(
                          [
                            { id: 'equilateral', label: '60°' },
                            { id: 'golden', label: '72°' },
                            { id: 'right', label: '90°' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={angleMode === opt.id}
                            onClick={() => setAngleMode(opt.id)}
                            className={`py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors cursor-pointer ${
                              angleMode === opt.id
                                ? 'bg-[#FFFFFF] text-[#181C22] border-[#181C22]'
                                : 'bg-[#EFECE4] text-[#545047] border-[#D5CFC2] hover:bg-[#E5E1D6]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-[#635E54]">
                        Chirality (Handedness)
                      </span>
                      <div className="grid grid-cols-2 gap-1">
                        {(
                          [
                            { id: 'cw', label: 'CW Spiral' },
                            { id: 'ccw', label: 'CCW Spiral' },
                          ] as const
                        ).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            aria-pressed={chirality === opt.id}
                            onClick={() => setChirality(opt.id)}
                            className={`py-1.5 text-xs font-mono font-semibold rounded-md border transition-colors cursor-pointer ${
                              chirality === opt.id
                                ? 'bg-[#FFFFFF] text-[#181C22] border-[#181C22]'
                                : 'bg-[#EFECE4] text-[#545047] border-[#D5CFC2] hover:bg-[#E5E1D6]'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#635E54]">
                      Plot Symmetry Assist
                    </span>
                    <button
                      type="button"
                      onClick={() => setPlottedBits(DEFAULT_POLYGON_BITS)}
                      className="text-[11px] font-mono text-[#295CE0] hover:underline cursor-pointer"
                    >
                      Load Asymmetric Kite
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {(
                      [
                        { id: 'free', label: 'Asymmetric' },
                        { id: 'mirror-x', label: 'Mirror X' },
                        { id: 'rotate-4', label: '4× Rotate' },
                      ] as const
                    ).map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        aria-pressed={drawSymmetry === opt.id}
                        onClick={() => setDrawSymmetry(opt.id)}
                        className={`py-1.5 text-xs font-medium rounded-md border transition-colors cursor-pointer ${
                          drawSymmetry === opt.id
                            ? 'bg-[#181C22] text-[#F7F5F0] border-[#181C22]'
                            : 'bg-[#EFECE4] text-[#4E4A42] border-[#D5CFC2] hover:bg-[#E5E1D6]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Formal Mathematical Rules Readout (Unboxed Swiss Spec Grid) */}
              <div className="border-y border-[#DDD7C9] py-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    Euler Closure (V − E + F)
                  </span>
                  <span
                    data-testid="forge-euler"
                    className={`font-mono font-semibold tabular-nums ${
                      v.isClosed ? 'text-[#128567]' : 'text-[#C9522B]'
                    }`}
                  >
                    {v.vertexCount} − {v.edgeCount} + {v.faceCount} = {v.eulerCharacteristic}{' '}
                    {v.isClosed ? '✓' : '✗'}
                  </span>
                </div>

                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    Triangle Inequality
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      v.triangleInequalityValid ? 'text-[#128567]' : 'text-[#C9522B]'
                    }`}
                  >
                    {v.triangleInequalityValid ? 'a + b > c · Valid ✓' : 'Collinear · Invalid'}
                  </span>
                </div>

                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    Symmetry Class
                  </span>
                  <span className="font-mono font-medium text-[#181C22]">{v.symmetry}</span>
                </div>

                <div className="flex flex-col">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#787368]">
                    {v.fibonacciRatio !== null ? 'Growth Ratio (Fₙ / Fₙ₋₁)' : 'Bit Signature'}
                  </span>
                  <span className="font-mono font-medium text-[#181C22] tabular-nums">
                    {v.fibonacciRatio !== null
                      ? `${v.fibonacciRatio.toFixed(3)} (φ ≈ 1.618)`
                      : `${v.bitCount} bits (5–14 valid)`}
                  </span>
                </div>
              </div>

              {/* Name & Ink Color */}
              <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-3 items-end">
                <label className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#635E54]">
                    Form Name
                  </span>
                  <input
                    type="text"
                    value={customName}
                    onChange={(e) => setCustomName(e.target.value)}
                    placeholder={defaultSuggestedName}
                    maxLength={16}
                    className="px-3 py-1.5 text-sm font-medium bg-[#FFFFFF] border border-[#D0C9BA] rounded-md text-[#181C22] placeholder:text-[#9A9488] focus:outline-none focus:border-[#181C22]"
                  />
                </label>

                <div className="flex flex-col gap-1">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#635E54]">
                    Ink
                  </span>
                  <div className="flex items-center gap-1.5">
                    {INK_SWATCHES.map((swatch) => {
                      const active = color === swatch.hex;
                      return (
                        <button
                          key={swatch.hex}
                          type="button"
                          aria-label={`Ink color ${swatch.label}`}
                          aria-pressed={active}
                          onClick={() => setColor(swatch.hex)}
                          className={`w-7 h-7 rounded-md flex items-center justify-center transition-transform cursor-pointer ${
                            active ? 'ring-2 ring-offset-1 ring-[#181C22]' : 'hover:scale-105'
                          }`}
                          style={{ backgroundColor: swatch.hex }}
                        >
                          {active && <Check className="w-3.5 h-3.5 text-[#F7F5F0]" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>

            {/* Validation note + Action Footer */}
            <div className="flex flex-col gap-2 pt-2">
              {!v.isValid && v.reason && (
                <p className="text-xs font-medium text-[#B83B28]">{v.reason}</p>
              )}
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-3.5 py-2 text-xs font-semibold text-[#4E4A42] bg-[#EFECE4] hover:bg-[#E4E0D5] border border-[#D5CFC2] rounded-lg transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  data-testid="forge-submit"
                  disabled={!v.isValid}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#2A303B] disabled:opacity-40 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add & Scan</span>
                </button>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
