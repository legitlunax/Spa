import React, { useState } from 'react';
import { Check, FlaskConical, Play, X } from 'lucide-react';
import {
  ELEMENT_REACTIONS,
  type BlockDnaReading,
  type CompoundId,
} from '../game/elementDna';

interface ElementDnaCodexProps {
  discovered: ReadonlyArray<CompoundId>;
  inspectedDna: BlockDnaReading | null;
  onSynthesizeSequence: (sequence: string) => void;
  onClose: () => void;
}

export const ElementDnaCodex: React.FC<ElementDnaCodexProps> = ({
  discovered,
  inspectedDna,
  onSynthesizeSequence,
  onClose,
}) => {
  const discoveredSet = new Set(discovered);
  const [seqInput, setSeqInput] = useState<string>('2H 1O');

  const handleMixSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = seqInput.trim();
    if (!trimmed) return;
    onSynthesizeSequence(trimmed);
  };

  return (
    <div
      data-testid="dna-codex-panel"
      className="absolute top-14 right-2 left-2 sm:left-auto sm:top-3 sm:right-3 z-20 sm:w-[356px] max-h-[calc(100%-68px)] sm:max-h-[62vh] bg-[rgba(247,245,240,0.97)] border border-[#D5CFC2] rounded-xl shadow-xl flex flex-col overflow-hidden text-[#181C22]"
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-[#DDD7C9] bg-[#EFECE4] shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <FlaskConical className="w-3.5 h-3.5 text-[#1B7F9B] shrink-0" />
          <span className="text-xs font-bold tracking-tight truncate">
            Periodic Block DNA &amp; Reactions
          </span>
          <span
            data-testid="dna-codex-count"
            className="text-[10px] font-mono font-semibold text-[#128567] bg-[#FFFFFF] border border-[#D5CFC2] rounded-sm px-1.5 py-0.5 tabular-nums shrink-0"
          >
            {discovered.length}/{ELEMENT_REACTIONS.length}
          </span>
        </div>
        <button
          type="button"
          aria-label="Close Block DNA Codex"
          onClick={onClose}
          className="p-1 text-[#4B473F] hover:text-[#181C22] hover:bg-[#E3DFD4] rounded-md cursor-pointer shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Scrollable Body */}
      <div className="overflow-y-auto p-2.5 flex flex-col gap-2.5">
        {/* Live Inspected Block DNA Sequence + Real Density/Buoyancy */}
        {inspectedDna && (
          <div
            data-testid="inspected-dna-card"
            className="p-2 rounded-lg bg-[#FFFFFF] border border-[#DDD7C9] flex flex-col gap-1.5"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold text-[#181C22] truncate">
                {inspectedDna.blockName}
              </span>
              <span
                data-testid="inspected-dna-seq"
                className="text-[10px] font-mono font-bold text-[#1B7F9B] bg-[#EEF7FA] border border-[#C6E3EC] rounded-xs px-1.5 py-0.5 shrink-0"
              >
                {inspectedDna.dnaSequence}
              </span>
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono text-[#5B574E]">
              <span>
                ρ = {inspectedDna.densityGcm3.toFixed(2)} g/cm³ ·{' '}
                <strong className={inspectedDna.floatsInWater ? 'text-[#128567]' : 'text-[#8B5A2B]'}>
                  {inspectedDna.floatsInWater ? 'Floats in H₂O' : 'Sinks in H₂O'}
                </strong>
              </span>
              <span className="tabular-nums">
                ({inspectedDna.worldX}, {inspectedDna.worldZ})
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {inspectedDna.elements.map((el) => {
                const pct = Math.round(el.amount * 100);
                return (
                  <div
                    key={el.symbol}
                    className="flex flex-col gap-0.5 px-1.5 py-1 rounded-sm bg-[#F7F5F0] border border-[#E6E1D5]"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono">
                      <span className="font-bold text-[#181C22]">
                        {el.atomUnits}
                        {el.symbol}
                      </span>
                      <span className="tabular-nums text-[#6E695F] text-[9px]">
                        #{el.atomicNumber}
                      </span>
                    </div>
                    <div className="w-full h-1 bg-[#E2DDD1] rounded-xs overflow-hidden">
                      <div
                        className="h-full transition-all duration-150"
                        style={{
                          width: `${pct}%`,
                          backgroundColor: el.color,
                        }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Interactive Stoichiometric DNA Sequence Builder (e.g. "2H 1O", "2Fe 3O", "1Fe 2S") */}
        <form
          onSubmit={handleMixSubmit}
          className="flex items-center gap-1.5 p-1.5 rounded-lg bg-[#EFECE4] border border-[#D8D2C5]"
        >
          <input
            type="text"
            data-testid="dna-sequence-input"
            aria-label="Enter atomic DNA sequence"
            value={seqInput}
            onChange={(e) => setSeqInput(e.target.value)}
            placeholder="e.g. 2H 1O or 2Fe 3O"
            className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono font-semibold bg-[#FFFFFF] border border-[#CFC8B9] rounded-md text-[#181C22] focus:outline-none focus:border-[#1B7F9B]"
          />
          <button
            type="submit"
            data-testid="dna-sequence-mix-btn"
            className="flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#F7F5F0] bg-[#1B7F9B] hover:bg-[#14657C] rounded-md cursor-pointer shrink-0"
          >
            <Play className="w-3 h-3" />
            <span>Synthesize</span>
          </button>
        </form>

        {/* Declarative Real Periodic Reaction Table (Tap any row to mix!) */}
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between text-[10px] font-semibold uppercase tracking-wider text-[#6E695F] px-0.5">
            <span>Real Periodic Reactions</span>
            <span>Tap Row to Mix</span>
          </div>
          <div className="grid grid-cols-1 gap-1">
            {ELEMENT_REACTIONS.map((rxn) => {
              const found = discoveredSet.has(rxn.id);
              return (
                <button
                  key={rxn.id}
                  type="button"
                  data-testid={`codex-rxn-${rxn.id}`}
                  onClick={() => {
                    setSeqInput(rxn.dnaSequence);
                    onSynthesizeSequence(rxn.dnaSequence);
                  }}
                  className={`w-full flex items-start justify-between gap-2 px-2 py-1.5 rounded-md border text-left transition-colors cursor-pointer ${
                    found
                      ? 'bg-[#FFFFFF] border-[#128567] hover:bg-[#F4FBF8]'
                      : 'bg-[#F3F0E8] border-[#DFD9CB] hover:bg-[#EAE5D8]'
                  }`}
                >
                  <div className="flex items-start gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 mt-0.5 rounded-xs shrink-0 border border-black/20"
                      style={{ backgroundColor: rxn.swatch }}
                    />
                    <div className="flex flex-col leading-tight min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="text-[11px] font-bold text-[#181C22]">
                          {rxn.name}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-[#1B7F9B]">
                          {rxn.dnaSequence}
                        </span>
                        <span className="text-[10px] font-mono text-[#545047]">
                          ({rxn.formula})
                        </span>
                      </div>
                      <span className="text-[10px] text-[#635E54] mt-0.5">
                        {rxn.summary}
                      </span>
                    </div>
                  </div>
                  {found && (
                    <span className="shrink-0 mt-0.5 text-[#128567]" aria-label="Discovered">
                      <Check className="w-3.5 h-3.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
