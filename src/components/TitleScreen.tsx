import React from 'react';
import { FORM_BY_ID } from '../game/shapes';
import type { PlayMode, ShapeId } from '../game/types';
import { BitformEmblem, ShapeGlyph } from './ShapeIcons';

interface TitleScreenProps {
  playMode: PlayMode;
  onSelectMode: (mode: PlayMode) => void;
  onStart: () => void;
  bestScore: number;
}

const PREVIEW_SHOWCASE: readonly ShapeId[] = [
  'triangle', // 2D
  'cube', // 3D
  'tesseract', // 4D
  'penteract', // 5D
  'hexeract', // 6D
  'hepteract', // 7D
];

export const TitleScreen: React.FC<TitleScreenProps> = ({
  playMode,
  onSelectMode,
  onStart,
  bestScore,
}) => {
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col justify-between pointer-events-none"
      style={{
        background:
          'linear-gradient(90deg, #EFECE4 0%, #EFECE4 36%, rgba(239, 236, 228, 0.94) 47%, rgba(239, 236, 228, 0.25) 66%, rgba(239, 236, 228, 0) 84%)',
      }}
    >
      <div className="h-8 sm:h-10 shrink-0" />

      <main className="w-full max-w-xl px-6 sm:px-12 lg:px-16 pointer-events-auto">
        <div className="flex flex-col items-start gap-6">
          <BitformEmblem />

          <p className="text-[15px] sm:text-base leading-relaxed text-[#43403A] max-w-md text-balance">
            A live 256×256 field of random 0 and 1 bits. Select geometric forms from 2D polygons
            and 3D solids up to 7D polytopes—and watch each structure draw wherever the bits align.
          </p>

          {/* Clean dimensional preview strip (2D -> 7D) */}
          <div className="flex items-center gap-4 py-1" aria-label="2D through 7D geometric forms">
            {PREVIEW_SHOWCASE.map((id) => {
              const form = FORM_BY_ID[id];
              return (
                <div
                  key={id}
                  className="flex flex-col items-center gap-1"
                  title={`${form.dimension} ${form.name} (${form.mathLabel})`}
                >
                  <ShapeGlyph shapeId={form.id} color={form.color} active size={22} />
                  <span className="text-[10px] font-mono text-[#6B665C]">{form.dimension}</span>
                </div>
              );
            })}
          </div>

          {/* Mode selector segmented control */}
          <div className="flex flex-col gap-2 w-full max-w-sm">
            <span className="text-xs font-medium text-[#6B665C]">Mode</span>
            <div
              role="radiogroup"
              aria-label="Game mode"
              className="grid grid-cols-2 gap-1 p-1 bg-[#E3DFD4] rounded-lg border border-[#D4CFC2]"
            >
              <button
                type="button"
                role="radio"
                aria-checked={playMode === 'sector'}
                onClick={() => onSelectMode('sector')}
                className={`px-3 py-2 text-sm font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  playMode === 'sector'
                    ? 'bg-[#FFFFFF] text-[#181C22] shadow-xs'
                    : 'text-[#5A564D] hover:text-[#181C22]'
                }`}
              >
                Sector Challenge
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={playMode === 'sandbox'}
                onClick={() => onSelectMode('sandbox')}
                className={`px-3 py-2 text-sm font-semibold rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  playMode === 'sandbox'
                    ? 'bg-[#FFFFFF] text-[#181C22] shadow-xs'
                    : 'text-[#5A564D] hover:text-[#181C22]'
                }`}
              >
                Free Sandbox
              </button>
            </div>
            <p className="text-xs text-[#656057]">
              {playMode === 'sector'
                ? 'Advance from 2D–3D forms into 4D–7D hyperspace polytopes and flip bits to synthesize matches.'
                : 'Layer any combination of 2D–7D forms freely with adjustable precision, 0/1 polarity, and unlimited bit flips.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-5 pt-1">
            <button
              type="button"
              data-start="true"
              onClick={onStart}
              className="px-7 py-3.5 text-sm font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#295CE0] active:scale-[0.99] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer shadow-sm"
            >
              Start Scanning
            </button>

            {bestScore > 0 && (
              <div className="text-xs text-[#5E5A52] font-mono tabular-nums">
                Best Score · {bestScore.toLocaleString()}
              </div>
            )}
          </div>
        </div>
      </main>

      <footer className="px-6 sm:px-12 lg:px-16 pb-5 pt-3 pointer-events-none">
        <p className="text-xs text-[#6B665C] font-mono tracking-tight">
          [ / ] Dimension 2D–7D · 1–6 Select Form · Scroll Zoom · Click Flip Bit · R New Bits · P Pause
        </p>
      </footer>
    </div>
  );
};
