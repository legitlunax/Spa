import React from 'react';
import {
  Hand,
  Maximize2,
  Minimize2,
  Orbit,
  Pause,
  Pencil,
  Plus,
  RefreshCw,
  ScanSearch,
  Trash2,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DIMENSIONS,
  DIMENSION_LABELS,
  FORMS_BY_DIMENSION,
} from '../game/shapes';
import type {
  BitPolarity,
  Dimension,
  GeometricFormDef,
  PlayMode,
  SectorConfig,
  SectorProgress,
  ShapeId,
  ToolMode,
} from '../game/types';
import { ShapeGlyph } from './ShapeIcons';

interface HudOverlayProps {
  playMode: PlayMode;
  sector: SectorConfig;
  sectorProgress: SectorProgress;
  score: number;
  activeDimension: Dimension;
  selectedShapes: readonly ShapeId[];
  customForms: readonly GeometricFormDef[];
  allFormsById: Record<string, GeometricFormDef>;
  countsByShape: Record<string, number>;
  threshold: number;
  polarity: BitPolarity;
  toolMode: ToolMode;
  flipsRemaining: number;
  zoom: number;
  muted: boolean;
  showNearHints: boolean;
  coordRef: React.RefObject<HTMLSpanElement | null>;
  onSelectDimension: (dim: Dimension) => void;
  onToggleShape: (shapeId: ShapeId) => void;
  onOpenForge: () => void;
  onOpenCompress: () => void;
  onOpenImageLab: () => void;
  onOpenSpacetime: () => void;
  onClearShapes: () => void;
  onChangeThreshold: (threshold: number) => void;
  onChangePolarity: (polarity: BitPolarity) => void;
  onChangeToolMode: (mode: ToolMode) => void;
  onToggleHints: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onResetZoom: () => void;
  onShuffleField: () => void;
  onToggleMute: () => void;
  onPause: () => void;
}

const THRESHOLD_OPTIONS = [
  { label: '100%', value: 1.0, title: 'Exact 100% bit match' },
  { label: '90%', value: 0.9, title: 'Allow 1 mismatched bit' },
  { label: '85%', value: 0.85, title: 'Relaxed geometric match (85%)' },
];

export const HudOverlay: React.FC<HudOverlayProps> = ({
  playMode,
  sector,
  sectorProgress,
  score,
  activeDimension,
  selectedShapes,
  customForms,
  allFormsById,
  countsByShape,
  threshold,
  polarity,
  toolMode,
  flipsRemaining,
  zoom,
  muted,
  showNearHints,
  coordRef,
  onSelectDimension,
  onToggleShape,
  onOpenForge,
  onOpenCompress,
  onOpenImageLab,
  onOpenSpacetime,
  onClearShapes,
  onChangeThreshold,
  onChangePolarity,
  onChangeToolMode,
  onToggleHints,
  onZoomIn,
  onZoomOut,
  onResetZoom,
  onShuffleField,
  onToggleMute,
  onPause,
}) => {
  const totalMatches = sectorProgress.totalFound;
  const visibleForms =
    activeDimension === 'Custom'
      ? [...FORMS_BY_DIMENSION.Custom, ...customForms]
      : FORMS_BY_DIMENSION[activeDimension];

  return (
    <div className="fixed inset-0 z-10 flex flex-col justify-between pointer-events-none">
      {/* Top Perimeter Strip */}
      <div className="pointer-events-auto h-[54px] shrink-0 bg-[#F7F5F0] border-b border-[#D5CFC2] px-3 sm:px-5 flex items-center justify-between gap-4">
        {/* Left: Score & Sector Progress */}
        <div className="flex items-center gap-4 sm:gap-6 min-w-0">
          <div className="flex items-baseline gap-2 shrink-0">
            <span className="text-[10px] font-semibold tracking-wider text-[#6E695F] uppercase">
              Score
            </span>
            <span
              data-testid="hud-score"
              className="text-lg sm:text-xl font-bold font-mono tabular-nums text-[#181C22]"
            >
              {Math.round(score).toLocaleString()}
            </span>
          </div>

          <div className="h-5 w-px bg-[#D5CFC2] hidden sm:block shrink-0" aria-hidden="true" />

          {playMode === 'sector' ? (
            <div className="flex items-center gap-3 min-w-0">
              <div className="flex items-baseline gap-2 shrink-0">
                <span className="text-[10px] font-semibold tracking-wider text-[#6E695F] uppercase">
                  Sector {sector.level}
                </span>
                <span
                  data-testid="hud-forms-count"
                  className="text-sm font-semibold font-mono tabular-nums text-[#181C22]"
                >
                  {totalMatches}/{sector.targetTotalForms}
                </span>
              </div>

              <div
                className="hidden md:block w-24 h-1.5 bg-[#E2DDD1] rounded-xs overflow-hidden shrink-0"
                aria-hidden="true"
              >
                <div
                  className="h-full bg-[#295CE0] transition-transform duration-200 origin-left"
                  style={{
                    transform: `scaleX(${Math.max(0.02, sectorProgress.progressFraction)})`,
                  }}
                />
              </div>

              <div className="hidden lg:flex items-center gap-2.5 text-xs text-[#59554C] font-mono tabular-nums truncate">
                {sector.requiredShapes.map((reqId, idx) => {
                  const form = allFormsById[reqId];
                  if (!form) return null;
                  const count = countsByShape[reqId] ?? 0;
                  const met = count >= sector.minPerRequired;
                  return (
                    <React.Fragment key={reqId}>
                      {idx > 0 && <span className="text-[#BDB7A9]">·</span>}
                      <span
                        className={`whitespace-nowrap ${
                          met ? 'text-[#128567] font-semibold' : 'text-[#59554C]'
                        }`}
                      >
                        {form.dimension} {form.name} {count}/{sector.minPerRequired}
                      </span>
                    </React.Fragment>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 text-xs sm:text-sm font-mono tabular-nums text-[#4E4A42]">
              <span className="font-semibold text-[#181C22]">Sandbox</span>
              <span aria-hidden="true" className="text-[#BDB7A9]">
                ·
              </span>
              <span data-testid="hud-forms-count">{totalMatches} Forms Drawn</span>
            </div>
          )}
        </div>

        {/* Center: Live Hover Coordinate Readout */}
        <div className="hidden xl:flex items-center gap-2 text-xs font-mono tabular-nums text-[#635E54] whitespace-nowrap shrink-0">
          <span>256×256</span>
          <span aria-hidden="true" className="text-[#C2BCB0]">
            ·
          </span>
          <span ref={coordRef} data-testid="hud-coord">
            Hover bitfield to inspect 0/1
          </span>
        </div>

        {/* Right: Utility Controls */}
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="hidden sm:flex items-center border border-[#D5CFC2] rounded-md bg-[#EFECE4] overflow-hidden mr-1">
            <button
              type="button"
              tabIndex={-1}
              aria-label="Zoom out"
              onClick={(e) => {
                e.currentTarget.blur();
                onZoomOut();
              }}
              className="p-1.5 text-[#3F3C36] hover:bg-[#E4E0D5] transition-colors cursor-pointer"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Reset zoom to 1x"
              onClick={(e) => {
                e.currentTarget.blur();
                onResetZoom();
              }}
              className="px-2 py-1 text-[11px] font-mono tabular-nums font-medium text-[#181C22] hover:bg-[#E4E0D5] border-x border-[#D5CFC2] transition-colors whitespace-nowrap cursor-pointer"
            >
              {zoom.toFixed(1)}×
            </button>
            <button
              type="button"
              tabIndex={-1}
              aria-label="Zoom in"
              onClick={(e) => {
                e.currentTarget.blur();
                onZoomIn();
              }}
              className="p-1.5 text-[#3F3C36] hover:bg-[#E4E0D5] transition-colors cursor-pointer"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Generate new random 256 by 256 bits"
            title="New random 256×256 bitfield [R]"
            onClick={(e) => {
              e.currentTarget.blur();
              onShuffleField();
            }}
            className="flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#181C22] bg-[#EFECE4] hover:bg-[#E3DFD4] border border-[#D5CFC2] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span className="hidden md:inline">New Bits</span>
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            title="Mute / Unmute [M]"
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            className="p-2 text-[#181C22] bg-[#EFECE4] hover:bg-[#E3DFD4] border border-[#D5CFC2] rounded-md transition-colors cursor-pointer"
          >
            {muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
          </button>

          <button
            type="button"
            tabIndex={-1}
            aria-label="Pause game"
            title="Pause [P or Esc]"
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            className="p-2 text-[#181C22] bg-[#EFECE4] hover:bg-[#E3DFD4] border border-[#D5CFC2] rounded-md transition-colors cursor-pointer"
          >
            <Pause className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Unified 2-Row Bottom Perimeter Dock: Row 1 = Dimensions & Controls, Row 2 = Forms */}
      <div className="pointer-events-auto shrink-0 bg-[#F7F5F0] border-t border-[#D5CFC2] px-2.5 sm:px-5 py-1.5 sm:py-2">
        <div className="max-w-[1400px] mx-auto flex flex-col gap-1.5 sm:gap-2">
          {/* Row 1: 2D-7D Dimension Tabs + Studio Buttons + Precision / Polarity / Tool Controls */}
          <div className="flex items-center justify-between gap-1.5 sm:gap-3 flex-wrap sm:flex-nowrap">
            {/* Dimension Tabs (2D through 7D) + Studio Launchers */}
            <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 w-full sm:w-auto flex-wrap">
              <div
                role="tablist"
                aria-label="Geometric dimension"
                className="flex items-center p-0.5 bg-[#E6E2D7] rounded-md border border-[#D5CFC2] max-w-full overflow-x-auto shrink-0"
              >
                {DIMENSIONS.map((dim) => {
                  const isActive = activeDimension === dim;
                  const dimForms =
                    dim === 'Custom'
                      ? [...FORMS_BY_DIMENSION.Custom, ...customForms]
                      : FORMS_BY_DIMENSION[dim];
                  const activeCountInDim = dimForms.filter((f) =>
                    selectedShapes.includes(f.id)
                  ).length;
                  const hasGoalInDim =
                    playMode === 'sector' &&
                    sector.requiredShapes.some((reqId) => allFormsById[reqId]?.dimension === dim);

                  return (
                    <button
                      key={dim}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`${dim} ${DIMENSION_LABELS[dim]}${
                        activeCountInDim > 0 ? `, ${activeCountInDim} active` : ''
                      }`}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onSelectDimension(dim);
                      }}
                      className={`px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-mono font-semibold rounded-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer flex items-center gap-1 ${
                        isActive
                          ? 'bg-[#181C22] text-[#F7F5F0] shadow-xs'
                          : 'text-[#545047] hover:text-[#181C22]'
                      }`}
                    >
                      <span>{dim}</span>
                      {activeCountInDim > 0 && (
                        <span
                          className={`text-[10px] tabular-nums ${
                            isActive ? 'text-[#9EC1FF]' : 'text-[#295CE0]'
                          }`}
                        >
                          ·{activeCountInDim}
                        </span>
                      )}
                      {activeCountInDim === 0 && hasGoalInDim && (
                        <span
                          className={`text-[10px] ${
                            isActive ? 'text-[#9EC1FF]' : 'text-[#295CE0]'
                          }`}
                          aria-hidden="true"
                        >
                          *
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-1.5 max-w-full overflow-x-auto sm:overflow-visible">
                <button
                  type="button"
                  data-testid="open-forge-btn"
                  aria-label="Forge custom or Fibonacci geometric form"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onOpenForge();
                  }}
                  className="flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#181C22] bg-[#FFFFFF] hover:bg-[#EFECE4] border border-[#181C22] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Forge</span>
                </button>

                <button
                  type="button"
                  data-testid="open-compress-btn"
                  aria-label="Open geometric compression codec"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onOpenCompress();
                  }}
                  className="flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#295CE0] bg-[#FFFFFF] hover:bg-[#EFECE4] border border-[#295CE0] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>Compress</span>
                </button>

                <button
                  type="button"
                  data-testid="open-image-lab-btn"
                  aria-label="Open image geometry and unified form lab"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onOpenImageLab();
                  }}
                  className="flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#7A3EC4] bg-[#FFFFFF] hover:bg-[#EFECE4] border border-[#7A3EC4] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <ScanSearch className="w-3.5 h-3.5" />
                  <span>Image Lab</span>
                </button>

                <button
                  type="button"
                  data-testid="open-spacetime-btn"
                  aria-label="Open spacetime geometry context studio"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onOpenSpacetime();
                  }}
                  className="flex items-center gap-1 px-2 sm:px-2.5 py-1 text-[11px] sm:text-xs font-semibold text-[#128567] bg-[#FFFFFF] hover:bg-[#EFECE4] border border-[#128567] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Orbit className="w-3.5 h-3.5" />
                  <span>Spacetime</span>
                </button>
              </div>

              <span className="hidden 2xl:inline text-xs text-[#6B665C] whitespace-nowrap shrink-0">
                {DIMENSION_LABELS[activeDimension]} ·{' '}
                <span className="font-mono text-[11px]">[ / ]</span>
              </span>
            </div>

            {/* Right Control Strip: Precision, Bit Polarity, Tool Mode, Guides, Clear */}
            <div className="flex items-center gap-1.5 sm:gap-2 w-full sm:w-auto max-w-full overflow-x-auto sm:overflow-visible shrink-0 flex-nowrap">
              <div
                role="group"
                aria-label="Match precision"
                className="flex items-center p-0.5 bg-[#E6E2D7] rounded-md border border-[#D5CFC2] shrink-0"
              >
                {THRESHOLD_OPTIONS.map((opt) => {
                  const active = Math.abs(threshold - opt.value) < 0.01;
                  return (
                    <button
                      key={opt.label}
                      type="button"
                      aria-pressed={active}
                      title={opt.title}
                      onClick={(e) => {
                        e.currentTarget.blur();
                        onChangeThreshold(opt.value);
                      }}
                      className={`px-2 py-1 text-[11px] sm:text-xs font-mono tabular-nums font-medium rounded-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#FFFFFF] text-[#181C22] shadow-xs'
                          : 'text-[#5A564D] hover:text-[#181C22]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>

              <div
                role="group"
                aria-label="Target bit polarity"
                className="flex items-center p-0.5 bg-[#E6E2D7] rounded-md border border-[#D5CFC2] shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={polarity === 1}
                  title="Match geometric forms made of 1-bits"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onChangePolarity(1);
                  }}
                  className={`px-2 py-1 text-[11px] sm:text-xs font-mono font-semibold rounded-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    polarity === 1
                      ? 'bg-[#181C22] text-[#F7F5F0]'
                      : 'text-[#5A564D] hover:text-[#181C22]'
                  }`}
                >
                  1s
                </button>
                <button
                  type="button"
                  aria-pressed={polarity === 0}
                  title="Match geometric forms made of 0-bits"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onChangePolarity(0);
                  }}
                  className={`px-2 py-1 text-[11px] sm:text-xs font-mono font-semibold rounded-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    polarity === 0
                      ? 'bg-[#181C22] text-[#F7F5F0]'
                      : 'text-[#5A564D] hover:text-[#181C22]'
                  }`}
                >
                  0s
                </button>
              </div>

              <div
                role="group"
                aria-label="Pointer tool"
                className="flex items-center p-0.5 bg-[#E6E2D7] rounded-md border border-[#D5CFC2] shrink-0"
              >
                <button
                  type="button"
                  aria-pressed={toolMode === 'flip'}
                  title="Click any bit to flip 0 ↔ 1"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onChangeToolMode('flip');
                  }}
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-medium rounded-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    toolMode === 'flip'
                      ? 'bg-[#FFFFFF] text-[#181C22] shadow-xs'
                      : 'text-[#5A564D] hover:text-[#181C22]'
                  }`}
                >
                  <Pencil className="w-3 h-3" />
                  <span>
                    Flip
                    {playMode === 'sector' ? ` (${flipsRemaining})` : ''}
                  </span>
                </button>
                <button
                  type="button"
                  aria-pressed={toolMode === 'pan'}
                  title="Drag to pan the 256×256 bitfield"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onChangeToolMode('pan');
                  }}
                  className={`flex items-center gap-1 px-2 py-1 text-[11px] sm:text-xs font-medium rounded-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    toolMode === 'pan'
                      ? 'bg-[#FFFFFF] text-[#181C22] shadow-xs'
                      : 'text-[#5A564D] hover:text-[#181C22]'
                  }`}
                >
                  <Hand className="w-3 h-3" />
                  <span>Pan</span>
                </button>
              </div>

              <button
                type="button"
                aria-pressed={showNearHints}
                title="Toggle 1-bit-away near-match markers"
                onClick={(e) => {
                  e.currentTarget.blur();
                  onToggleHints();
                }}
                className={`hidden sm:flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-md border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  showNearHints
                    ? 'bg-[#FFFFFF] text-[#295CE0] border-[#295CE0]'
                    : 'bg-[#EFECE4] text-[#5A564D] border-[#D5CFC2] hover:bg-[#E4E0D5]'
                }`}
              >
                <Maximize2 className="w-3 h-3" />
                <span>Guides</span>
              </button>

              <button
                type="button"
                aria-label="Clear selected geometric forms"
                disabled={selectedShapes.length === 0}
                onClick={(e) => {
                  e.currentTarget.blur();
                  onClearShapes();
                }}
                className="flex items-center gap-1 px-2 sm:px-2.5 py-1 text-xs font-medium text-[#4E4A42] bg-[#EFECE4] hover:bg-[#E3DFD4] disabled:opacity-40 disabled:cursor-not-allowed border border-[#D5CFC2] rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Clear</span>
              </button>
            </div>
          </div>

          {/* Row 2: Active Dimension's Geometric Forms + Cross-Dimension Active Summary */}
          <div className="flex items-center justify-between gap-3">
            <div
              role="group"
              aria-label={`${activeDimension} geometric forms`}
              className="flex items-center gap-2 overflow-x-auto pb-0.5 min-w-0"
            >
              {visibleForms.map((form) => {
                const isSelected = selectedShapes.includes(form.id);
                const count = countsByShape[form.id] ?? 0;
                const isRequired =
                  playMode === 'sector' && sector.requiredShapes.includes(form.id);

                return (
                  <button
                    key={form.id}
                    type="button"
                    aria-pressed={isSelected}
                    aria-label={`${form.dimension} ${form.name} (${form.mathLabel}), hotkey ${form.hotkey}, ${count} matches`}
                    onClick={(e) => {
                      e.currentTarget.blur();
                      onToggleShape(form.id);
                    }}
                    className={`group relative flex items-center gap-2 px-2.5 py-1 sm:py-1.5 rounded-lg border text-left transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[40px] sm:min-h-[44px] ${
                      isSelected
                        ? 'bg-[#FFFFFF] border-[#181C22] shadow-xs'
                        : 'bg-[#EFECE4] border-[#D8D3C7] hover:bg-[#E8E4DA] hover:border-[#BDB7A9]'
                    }`}
                  >
                    <ShapeGlyph
                      shapeId={form.id}
                      color={form.color}
                      active={isSelected}
                      size={22}
                      customGeometry={form.customGeometry}
                    />
                    <div className="flex flex-col leading-tight">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-semibold text-[#181C22]">{form.name}</span>
                        {form.hotkey && (
                          <span className="text-[10px] font-mono text-[#787368]">
                            [{form.hotkey}]
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1 text-[11px] font-mono tabular-nums">
                        <span
                          data-testid={`shape-count-${form.id}`}
                          className={
                            isSelected ? 'font-semibold text-[#181C22]' : 'text-[#6B665C]'
                          }
                        >
                          {isSelected
                            ? `${count} drawn`
                            : `${form.mathLabel} · ${form.offsets.length}b`}
                        </span>
                        {isRequired && !isSelected && (
                          <span className="text-[10px] font-sans font-semibold text-[#295CE0]">
                            · Goal
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}

              {activeDimension === 'Custom' && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onOpenForge();
                  }}
                  className="flex items-center gap-2 px-3 py-1.5 rounded-lg border border-dashed border-[#A69F90] text-left text-[#3F3C36] hover:bg-[#E8E4DA] hover:border-[#181C22] hover:text-[#181C22] transition-colors whitespace-nowrap shrink-0 cursor-pointer min-h-[44px]"
                >
                  <Plus className="w-4 h-4 shrink-0" />
                  <div className="flex flex-col leading-tight">
                    <span className="text-xs font-semibold">New Form</span>
                    <span className="text-[10px] font-mono text-[#6B665C]">Fibonacci / Plot</span>
                  </div>
                </button>
              )}
            </div>

            {/* Quiet cross-dimension active layer readout */}
            {selectedShapes.length > 0 && (
              <div className="hidden xl:flex items-center gap-1.5 text-[11px] font-mono text-[#635E54] whitespace-nowrap shrink-0 max-w-[300px]">
                <span className="text-[#827C71] shrink-0">Active ({selectedShapes.length}):</span>
                <span className="truncate">
                  {selectedShapes
                    .slice(0, 2)
                    .map((id) => {
                      const f = allFormsById[id];
                      return f ? f.name : id;
                    })
                    .join(' · ')}
                  {selectedShapes.length > 2 ? ` +${selectedShapes.length - 2}` : ''}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
