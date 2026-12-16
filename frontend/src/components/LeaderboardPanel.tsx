'use client';

import { useState } from 'react';
import { LeaderboardEntry, RecentMatchEntry } from '@/types/game';

interface LeaderboardPanelProps {
  leaderboard: LeaderboardEntry[];
  recentMatches: RecentMatchEntry[];
  loading: boolean;
  onRefresh: () => void;
}

export function LeaderboardPanel({
  leaderboard,
  recentMatches,
  loading,
  onRefresh,
}: LeaderboardPanelProps) {
  const [tab, setTab] = useState<'leaderboard' | 'matches'>('leaderboard');

  return (
    <section className="bg-slate-900/90 border border-slate-800 rounded-2xl p-6 shadow-xl">
      <div className="flex items-center justify-between gap-3 mb-4">
        <div className="inline-flex rounded-lg bg-slate-800/80 p-1">
          <button
            type="button"
            onClick={() => setTab('leaderboard')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
              tab === 'leaderboard'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Top Players
          </button>
          <button
            type="button"
            onClick={() => setTab('matches')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition ${
              tab === 'matches'
                ? 'bg-indigo-600 text-white shadow'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            Recent Matches
          </button>
        </div>

        <button
          type="button"
          onClick={onRefresh}
          disabled={loading}
          className="text-xs text-slate-400 hover:text-indigo-400 disabled:opacity-50 transition"
        >
          {loading ? 'Refreshing...' : 'Refresh'}
        </button>
      </div>

      {tab === 'leaderboard' ? (
        leaderboard.length === 0 ? (
          <p className="text-sm text-slate-500 text-center py-6">
            No PvP matches recorded yet. Win a duel to claim #1!
          </p>
        ) : (
          <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {leaderboard.map((entry, idx) => (
              <div
                key={entry.id}
                className="flex items-center justify-between bg-slate-800/50 border border-slate-800 rounded-xl px-3.5 py-2.5 text-sm"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${
                      idx === 0
                        ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                        : idx === 1
                        ? 'bg-slate-400/20 text-slate-200 border border-slate-400/30'
                        : idx === 2
                        ? 'bg-orange-500/20 text-orange-300 border border-orange-500/30'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <span className="font-medium text-slate-100 truncate">{entry.username}</span>
                </div>
                <div className="flex items-center gap-4 text-xs shrink-0">
                  <span className="text-slate-400">{entry.matchesPlayed} matches</span>
                  <span className="font-semibold text-emerald-400">{entry.totalWins} wins</span>
                </div>
              </div>
            ))}
          </div>
        )
      ) : recentMatches.length === 0 ? (
        <p className="text-sm text-slate-500 text-center py-6">No completed matches yet.</p>
      ) : (
        <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
          {recentMatches.map((m) => (
            <div
              key={m.id}
              className="flex items-center justify-between bg-slate-800/50 border border-slate-800 rounded-xl px-3.5 py-2.5 text-xs"
            >
              <div className="min-w-0">
                <div className="font-medium text-slate-200 truncate">
                  <span className={m.winner === m.player1 ? 'text-emerald-400' : ''}>
                    {m.player1}
                  </span>{' '}
                  <span className="text-slate-500">vs</span>{' '}
                  <span className={m.winner === m.player2 ? 'text-emerald-400' : ''}>
                    {m.player2}
                  </span>
                </div>
                <div className="text-slate-500 mt-0.5">
                  {m.roundsPlayed} {m.roundsPlayed === 1 ? 'round' : 'rounds'}
                  {m.isBotMatch ? ' • Practice' : ' • PvP'}
                </div>
              </div>
              <div className="font-mono font-bold text-sm text-slate-200 shrink-0 ml-3">
                {m.score1} - {m.score2}
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
