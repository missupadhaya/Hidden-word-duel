'use client';

import { useEffect, useRef } from 'react';
import { GameStatus, GuessHistoryItem } from '@/types/game';

interface MatchArenaProps {
  status: Extract<GameStatus, 'playing' | 'ended'>;
  username: string;
  playerId: string;
  opponent: string;
  isBotMatch: boolean;
  targetScore: number;
  roundNumber: number;
  tickNumber: number;
  tiles: (string | null)[];
  scores: Record<string, number>;
  guess: string;
  onGuessChange: (value: string) => void;
  onGuessSubmit: (e: React.FormEvent) => void;
  submittedThisTick: boolean;
  opponentSubmittedThisTick: boolean;
  timeLeftMs: number;
  tickDurationMs: number;
  banner: string;
  bannerTone: 'info' | 'success' | 'error' | 'warning';
  guessHistory: GuessHistoryItem[];
  canRematch: boolean;
  rematchState: 'idle' | 'requested' | 'opponent_requested';
  onRequestRematch: () => void;
  onExitMatch: () => void;
  onBackToLobby: () => void;
}

function ScorePips({ score, target, color }: { score: number; target: number; color: 'emerald' | 'rose' }) {
  return (
    <div className="flex items-center gap-1.5 mt-1">
      {Array.from({ length: target }).map((_, idx) => {
        const filled = idx < score;
        return (
          <span
            key={idx}
            className={`w-2.5 h-2.5 rounded-full transition-all ${
              filled
                ? color === 'emerald'
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                  : 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.7)]'
                : 'bg-slate-700'
            }`}
          />
        );
      })}
    </div>
  );
}

export function MatchArena({
  status,
  username,
  playerId,
  opponent,
  isBotMatch,
  targetScore,
  roundNumber,
  tickNumber,
  tiles,
  scores,
  guess,
  onGuessChange,
  onGuessSubmit,
  submittedThisTick,
  opponentSubmittedThisTick,
  timeLeftMs,
  tickDurationMs,
  banner,
  bannerTone,
  guessHistory,
  canRematch,
  rematchState,
  onRequestRematch,
  onExitMatch,
  onBackToLobby,
}: MatchArenaProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (status === 'playing' && !submittedThisTick && timeLeftMs > 0) {
      inputRef.current?.focus();
    }
  }, [status, submittedThisTick, tickNumber, roundNumber, timeLeftMs > 0]);

  const myScore = scores[playerId] ?? 0;
  const oppScore = Object.entries(scores).find(([id]) => id !== playerId)?.[1] ?? 0;
  const progressPct = tickDurationMs > 0 ? Math.min(100, Math.max(0, (timeLeftMs / tickDurationMs) * 100)) : 0;

  const bannerClasses = {
    info: 'text-indigo-200 bg-indigo-950/60 border-indigo-500/30',
    success: 'text-emerald-200 bg-emerald-950/60 border-emerald-500/30',
    error: 'text-rose-200 bg-rose-950/60 border-rose-500/30',
    warning: 'text-amber-200 bg-amber-950/60 border-amber-500/30',
  }[bannerTone];

  return (
    <div className="space-y-5">
      {/* Scoreboard */}
      <div className="grid grid-cols-3 items-center gap-3 bg-slate-800/60 border border-slate-700/60 px-4 py-3.5 rounded-xl">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold text-white truncate">{username}</span>
            <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300">
              You
            </span>
          </div>
          <ScorePips score={myScore} target={targetScore} color="emerald" />
        </div>

        <div className="text-center">
          <div className="text-xs uppercase tracking-wider text-slate-400">
            Round {roundNumber || 1} {tickNumber > 0 ? `• Tick ${tickNumber}` : ''}
          </div>
          <div
            className={`font-mono text-lg font-bold ${
              timeLeftMs <= 1500 && status === 'playing' ? 'text-rose-400' : 'text-amber-400'
            }`}
          >
            {status === 'playing' ? `${(timeLeftMs / 1000).toFixed(1)}s` : 'FINAL'}
          </div>
        </div>

        <div className="text-right">
          <div className="flex items-center justify-end gap-2">
            {isBotMatch && (
              <span className="text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded bg-violet-500/20 text-violet-300">
                BOT
              </span>
            )}
            <span className="text-sm font-semibold text-white truncate">{opponent}</span>
          </div>
          <div className="flex justify-end">
            <ScorePips score={oppScore} target={targetScore} color="rose" />
          </div>
          {status === 'playing' && (
            <div className="text-[11px] mt-1 text-slate-400">
              {opponentSubmittedThisTick ? (
                <span className="text-amber-300 font-medium">Locked in</span>
              ) : (
                <span>Thinking...</span>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Tick progress bar */}
      {status === 'playing' && (
        <div className="w-full h-1.5 bg-slate-800 rounded-full overflow-hidden">
          <div
            className={`h-full transition-all duration-100 ${
              timeLeftMs <= 1500 ? 'bg-rose-500' : 'bg-indigo-500'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>
      )}

      {/* Word Tiles */}
      <div className="flex flex-wrap justify-center gap-2 sm:gap-2.5 py-3">
        {tiles.map((letter, idx) => (
          <div
            key={`${roundNumber}-${idx}-${letter ? 'rev' : 'hid'}`}
            className={`w-11 h-14 sm:w-12 sm:h-14 flex items-center justify-center text-2xl font-bold rounded-xl border-2 transition-colors ${
              letter
                ? 'animate-tile-pop bg-indigo-600/25 border-indigo-400 text-white shadow-[0_0_16px_rgba(99,102,241,0.25)]'
                : 'bg-slate-800/90 border-slate-700 text-transparent select-none'
            }`}
          >
            {letter || '_'}
          </div>
        ))}
      </div>

      {/* Status Banner */}
      {banner && (
        <div className={`text-center text-sm font-medium border py-2.5 px-4 rounded-xl ${bannerClasses}`}>
          {banner}
        </div>
      )}

      {/* Guess Input */}
      {status === 'playing' && (
        <form onSubmit={onGuessSubmit} className="space-y-2">
          <div className="flex gap-2.5">
            <div className="relative flex-1">
              <input
                ref={inputRef}
                type="text"
                maxLength={tiles.length || 12}
                placeholder={`Type ${tiles.length}-letter word...`}
                value={guess}
                onChange={(e) => onGuessChange(e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase())}
                disabled={submittedThisTick || timeLeftMs <= 0 || tiles.length === 0}
                className="w-full uppercase tracking-[0.2em] font-mono bg-slate-800 border border-slate-700 focus:border-indigo-500 focus:outline-none rounded-xl px-4 py-3 text-white disabled:opacity-50"
              />
              <span className="absolute right-3 top-1/2 -translate-y-1/2 text-xs font-mono text-slate-400">
                {guess.length}/{tiles.length}
              </span>
            </div>
            <button
              type="submit"
              disabled={submittedThisTick || timeLeftMs <= 0 || guess.length !== tiles.length}
              className="bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 font-semibold px-6 py-3 rounded-xl transition shrink-0"
            >
              {submittedThisTick ? 'Locked' : 'Guess'}
            </button>
          </div>
        </form>
      )}

      {/* Current Round Guess History */}
      {guessHistory.length > 0 && (
        <div className="bg-slate-800/40 border border-slate-800 rounded-xl p-3">
          <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-2">
            Your guesses this round
          </div>
          <div className="flex flex-wrap gap-2">
            {guessHistory.map((item, idx) => (
              <span
                key={`${item.tickNumber}-${idx}`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-mono font-semibold border ${
                  item.isCorrect
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-rose-500/15 border-rose-500/30 text-rose-300'
                }`}
              >
                {item.guess}
                <span>{item.isCorrect ? '✓' : '✗'}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Active Match Exit */}
      {status === 'playing' && (
        <div className="flex justify-end pt-1">
          <button
            type="button"
            onClick={onExitMatch}
            className="text-xs font-semibold text-slate-400 hover:text-rose-300 bg-slate-800/70 hover:bg-rose-950/50 border border-slate-700/80 hover:border-rose-500/40 px-3.5 py-2 rounded-xl transition"
          >
            Exit Match
          </button>
        </div>
      )}

      {/* Match Ended Actions */}
      {status === 'ended' && (
        <div className="flex flex-col sm:flex-row gap-3 pt-2">
          {canRematch && (
            <button
              type="button"
              onClick={onRequestRematch}
              disabled={rematchState === 'requested'}
              className="flex-1 bg-indigo-600 hover:bg-indigo-500 disabled:bg-indigo-800/60 disabled:text-indigo-200 font-semibold py-2.5 px-5 rounded-xl transition"
            >
              {rematchState === 'requested'
                ? 'Waiting for opponent...'
                : rematchState === 'opponent_requested'
                ? 'Accept Rematch!'
                : 'Play Rematch'}
            </button>
          )}
          <button
            type="button"
            onClick={onBackToLobby}
            className="flex-1 bg-slate-800 hover:bg-slate-700 border border-slate-700 font-semibold py-2.5 px-5 rounded-xl transition"
          >
            Back to Lobby
          </button>
        </div>
      )}
    </div>
  );
}
