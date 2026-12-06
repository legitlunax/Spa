import React from 'react';
import type { GameState, PlayMode, RunSnapshot } from '../game/types';

interface StatusModalProps {
  gameState: GameState;
  playMode: PlayMode;
  snapshot: RunSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onNextSector: () => void;
  onSwitchToSandbox: () => void;
  onReturnToTitle: () => void;
}

function formatDuration(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return `${mins}:${String(rem).padStart(2, '0')}`;
}

export const StatusModal: React.FC<StatusModalProps> = ({
  gameState,
  playMode,
  snapshot,
  onResume,
  onRestart,
  onNextSector,
  onSwitchToSandbox,
  onReturnToTitle,
}) => {
  if (gameState !== 'paused' && gameState !== 'gameover') {
    return null;
  }

  const isVictory = gameState === 'gameover';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="modal-title"
      className="fixed inset-0 z-30 flex items-center justify-center p-4"
      style={{ backgroundColor: 'rgba(24, 28, 34, 0.56)' }}
    >
      <div className="w-full max-w-md bg-[#F7F5F0] border border-[#C9C3B6] rounded-xl shadow-xl p-6 sm:p-7 text-[#181C22]">
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-mono font-medium text-[#6B665C]">
            {isVictory
              ? `Sector ${snapshot.sectorLevel} · ${snapshot.sectorName}`
              : playMode === 'sector'
                ? `Sector ${snapshot.sectorLevel} · ${snapshot.sectorName}`
                : 'Free Sandbox'}
          </span>
          <h2
            id="modal-title"
            className="text-2xl font-bold tracking-tight text-[#181C22]"
            style={{ fontFamily: 'var(--font-display)' }}
          >
            {isVictory ? 'Sector Cleared' : 'Scanning Paused'}
          </h2>
          <p className="text-sm text-[#57524A] mt-0.5">
            {isVictory
              ? 'All required geometric structures were extracted from the 256×256 binary field.'
              : 'Your 256×256 bitfield and drawn geometric forms are preserved.'}
          </p>
        </div>

        {/* 3 Tabular Mastery Metrics */}
        <div className="grid grid-cols-3 gap-3 my-6 py-4 border-y border-[#DDD8CC]">
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-[#6E695F]">Score</span>
            <span className="text-lg font-bold font-mono tabular-nums text-[#181C22]">
              {Math.round(snapshot.score).toLocaleString()}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-[#6E695F]">Forms Drawn</span>
            <span className="text-lg font-bold font-mono tabular-nums text-[#181C22]">
              {snapshot.totalFormsDrawn}
            </span>
          </div>
          <div className="flex flex-col gap-0.5">
            <span className="text-[11px] font-medium text-[#6E695F]">
              {isVictory ? 'Clear Time' : 'Synthesized'}
            </span>
            <span className="text-lg font-bold font-mono tabular-nums text-[#181C22]">
              {isVictory ? formatDuration(snapshot.elapsedSeconds) : snapshot.synthesizedCount}
            </span>
          </div>
        </div>

        {/* Actions */}
        <div className="flex flex-col gap-2.5">
          {isVictory ? (
            <>
              <button
                type="button"
                data-start="true"
                onClick={onNextSector}
                className="w-full py-3 px-4 text-sm font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#295CE0] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                Next Sector
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onSwitchToSandbox}
                  className="py-2.5 px-3 text-sm font-medium text-[#181C22] bg-[#EAE6DC] hover:bg-[#DFDAD0] border border-[#D2CCC0] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Keep Exploring
                </button>
                <button
                  type="button"
                  onClick={onReturnToTitle}
                  className="py-2.5 px-3 text-sm font-medium text-[#4E4A42] bg-[#F7F5F0] hover:bg-[#EAE6DC] border border-[#D2CCC0] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Main Title
                </button>
              </div>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onResume}
                className="w-full py-3 px-4 text-sm font-semibold text-[#F7F5F0] bg-[#181C22] hover:bg-[#295CE0] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                Resume
              </button>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={onRestart}
                  className="py-2.5 px-3 text-sm font-medium text-[#181C22] bg-[#EAE6DC] hover:bg-[#DFDAD0] border border-[#D2CCC0] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  New Field
                </button>
                <button
                  type="button"
                  onClick={onReturnToTitle}
                  className="py-2.5 px-3 text-sm font-medium text-[#4E4A42] bg-[#F7F5F0] hover:bg-[#EAE6DC] border border-[#D2CCC0] rounded-lg transition-colors cursor-pointer whitespace-nowrap"
                >
                  Main Title
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
