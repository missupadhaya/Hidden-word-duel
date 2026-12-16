'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { LeaderboardPanel } from '@/components/LeaderboardPanel';
import { MatchArena } from '@/components/MatchArena';
import {
  GameStatus,
  GuessHistoryItem,
  LeaderboardEntry,
  RecentMatchEntry,
  StoredSession,
} from '@/types/game';

const BACKEND_URL = process.env.NEXT_PUBLIC_BACKEND_URL || 'http://localhost:3001';
const SESSION_KEY = 'hwd_active_session';

export default function HiddenWordDuel() {
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);

  const [username, setUsername] = useState('');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [roomCode, setRoomCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  const [playerId, setPlayerId] = useState('');
  const [matchId, setMatchId] = useState('');
  const [sessionToken, setSessionToken] = useState('');
  const [opponent, setOpponent] = useState('');
  const [isBotMatch, setIsBotMatch] = useState(false);
  const [targetScore, setTargetScore] = useState(3);
  const [status, setStatus] = useState<GameStatus>('idle');

  const [roundId, setRoundId] = useState('');
  const [roundNumber, setRoundNumber] = useState(0);
  const [tickNumber, setTickNumber] = useState(0);
  const [tiles, setTiles] = useState<(string | null)[]>([]);
  const [scores, setScores] = useState<Record<string, number>>({});

  const [guess, setGuess] = useState('');
  const [submittedThisTick, setSubmittedThisTick] = useState(false);
  const [opponentSubmittedThisTick, setOpponentSubmittedThisTick] = useState(false);
  const [timeLeftMs, setTimeLeftMs] = useState(0);
  const [tickDurationMs, setTickDurationMs] = useState(10000);
  const [guessHistory, setGuessHistory] = useState<GuessHistoryItem[]>([]);

  const [banner, setBanner] = useState('');
  const [bannerTone, setBannerTone] = useState<'info' | 'success' | 'error' | 'warning'>('info');
  const [lobbyError, setLobbyError] = useState('');

  const [canRematch, setCanRematch] = useState(false);
  const [rematchState, setRematchState] = useState<'idle' | 'requested' | 'opponent_requested'>('idle');

  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [recentMatches, setRecentMatches] = useState<RecentMatchEntry[]>([]);
  const [loadingStats, setLoadingStats] = useState(false);

  const tickEndRef = useRef<number>(0);
  const playerIdRef = useRef('');
  const tickNumberRef = useRef(0);
  const usernameRef = useRef('');

  useEffect(() => {
    usernameRef.current = username;
  }, [username]);

  const fetchStats = useCallback(async () => {
    setLoadingStats(true);
    try {
      const [lbRes, matchesRes] = await Promise.all([
        fetch(`${BACKEND_URL}/api/leaderboard`),
        fetch(`${BACKEND_URL}/api/matches`),
      ]);
      if (lbRes.ok) {
        setLeaderboard(await lbRes.json());
      }
      if (matchesRes.ok) {
        setRecentMatches(await matchesRes.json());
      }
    } catch {
      // Backend might be starting up
    } finally {
      setLoadingStats(false);
    }
  }, []);

  useEffect(() => {
    void fetchStats();
  }, [fetchStats]);

  const persistSession = (session: StoredSession) => {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    } catch {
      // Ignore storage errors
    }
  };

  const clearStoredSession = () => {
    try {
      sessionStorage.removeItem(SESSION_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  useEffect(() => {
    const s = io(BACKEND_URL, { transports: ['websocket', 'polling'] });
    setSocket(s);

    s.on('connect', () => {
      setConnected(true);
      try {
        const raw = sessionStorage.getItem(SESSION_KEY);
        if (raw) {
          const saved = JSON.parse(raw) as StoredSession;
          s.emit(
            'rejoinMatch',
            {
              matchId: saved.matchId,
              playerId: saved.playerId,
              sessionToken: saved.sessionToken,
            },
            (res: any) => {
              if (res?.status === 'rejoined') {
                playerIdRef.current = res.playerId;
                setPlayerId(res.playerId);
                setMatchId(res.matchId);
                setSessionToken(saved.sessionToken);
                setUsername(res.username);
                setOpponent(res.opponent);
                setIsBotMatch(Boolean(res.isBotMatch));
                setTargetScore(res.targetScore || 3);
                setScores(res.scores || {});
                setStatus('playing');
                setLobbyError('');

                if (res.round) {
                  setRoundId(res.round.roundId);
                  setRoundNumber(res.round.roundNumber);
                  setTickNumber(res.round.tickNumber);
                  tickNumberRef.current = res.round.tickNumber;
                  setTiles(res.round.tiles);
                  setSubmittedThisTick(Boolean(res.round.submittedThisTick));
                  tickEndRef.current = Date.now() + (res.round.timeLeftMs || 0);
                  setTimeLeftMs(res.round.timeLeftMs || 0);
                }
                setBanner('Reconnected to your active match!');
                setBannerTone('success');
              } else {
                clearStoredSession();
              }
            },
          );
        }
      } catch {
        clearStoredSession();
      }
    });

    s.on('disconnect', () => {
      setConnected(false);
    });

    s.on('matchJoined', (data) => {
      playerIdRef.current = data.playerId;
      setPlayerId(data.playerId);
      setMatchId(data.matchId);
      setSessionToken(data.sessionToken);
      setOpponent(data.opponent);
      setIsBotMatch(Boolean(data.isBotMatch));
      setTargetScore(data.targetScore || 3);
      setStatus('playing');
      setRoomCode('');
      setLobbyError('');
      setGuessHistory([]);
      setCanRematch(false);
      setRematchState('idle');
      setBanner(`Matched against ${data.opponent}! First to ${data.targetScore || 3} rounds wins.`);
      setBannerTone('info');

      persistSession({
        matchId: data.matchId,
        playerId: data.playerId,
        sessionToken: data.sessionToken,
        username: usernameRef.current,
      });
    });

    s.on('startRound', (data) => {
      setRoundId(data.roundId);
      setRoundNumber(data.roundNumber);
      setTickNumber(0);
      tickNumberRef.current = 0;
      setTiles(new Array(data.wordLength).fill(null));
      setScores(data.scores);
      setGuessHistory([]);
      setGuess('');
      setSubmittedThisTick(false);
      setOpponentSubmittedThisTick(false);
      setBanner(`Round ${data.roundNumber} — ${data.wordLength}-letter word!`);
      setBannerTone('info');
    });

    s.on('tickStart', (data) => {
      setSubmittedThisTick(false);
      setOpponentSubmittedThisTick(false);
      setGuess('');
      setTickNumber(data.tickNumber);
      tickNumberRef.current = data.tickNumber;
      setTickDurationMs(data.durationMs);
      tickEndRef.current = Date.now() + data.durationMs;
      setTimeLeftMs(data.durationMs);
    });

    s.on('opponentSubmitted', () => {
      setOpponentSubmittedThisTick(true);
    });

    s.on('revealTile', (data) => {
      setTiles((prev) => {
        const next = [...prev];
        next[data.index] = data.letter;
        return next;
      });
    });

    s.on('roundEnd', (data) => {
      tickEndRef.current = 0;
      setTimeLeftMs(0);
      setScores(data.scores);
      setTiles(data.revealedWord.split(''));

      if (!data.winner) {
        setBanner(`Round draw! The word was ${data.revealedWord}.`);
        setBannerTone('warning');
      } else if (data.winner === playerIdRef.current) {
        setBanner(`You won Round ${data.roundNumber}! Word: ${data.revealedWord}`);
        setBannerTone('success');
      } else {
        setBanner(`Opponent solved ${data.revealedWord} first!`);
        setBannerTone('error');
      }
    });

    s.on('matchEnd', (data) => {
      tickEndRef.current = 0;
      setTimeLeftMs(0);
      setStatus('ended');
      setCanRematch(Boolean(data.canRematch));
      setRematchState('idle');
      if (data.scoresById) {
        setScores(data.scoresById);
      }
      clearStoredSession();

      if (data.winner === 'draw') {
        setBanner('Match ended in a draw!');
        setBannerTone('warning');
      } else if (data.winner === playerIdRef.current) {
        setBanner(
          data.forfeit
            ? data.forfeitReason === 'left'
              ? 'Victory! Opponent left the match.'
              : 'Victory! Opponent disconnected and forfeited the match.'
            : 'Victory! You won the match!',
        );
        setBannerTone('success');
      } else {
        setBanner('Defeat! Opponent won the match.');
        setBannerTone('error');
      }

      setTimeout(() => {
        void fetchStats();
      }, 600);
    });

    s.on('rematchRequested', (data) => {
      setRematchState('opponent_requested');
      setBanner(`${data.from} wants a rematch! Click "Accept Rematch!" to play again.`);
      setBannerTone('info');
    });

    s.on('opponentDisconnected', (data) => {
      setBanner(data.message);
      setBannerTone('warning');
    });

    s.on('opponentReconnected', (data) => {
      setBanner(data.message);
      setBannerTone('success');
    });

    return () => {
      s.disconnect();
    };
  }, [fetchStats]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (tickEndRef.current <= 0) {
        setTimeLeftMs(0);
        return;
      }
      const remaining = Math.max(0, tickEndRef.current - Date.now());
      setTimeLeftMs(remaining);
    }, 80);
    return () => clearInterval(interval);
  }, []);

  const handleQuickMatch = (e: React.FormEvent) => {
    e.preventDefault();
    if (!socket || !username.trim()) return;
    setLobbyError('');
    const cleanName = username.trim();
    setUsername(cleanName);

    socket.emit('joinLobby', { username: cleanName }, (res: any) => {
      if (res?.error) {
        setLobbyError(res.error);
        return;
      }
      if (res?.status === 'waiting') {
        playerIdRef.current = res.playerId;
        setPlayerId(res.playerId);
        setSessionToken(res.sessionToken);
        setStatus('waiting');
      }
    });
  };

  const handleCreateRoom = () => {
    if (!socket || !username.trim()) {
      setLobbyError('Enter a username first');
      return;
    }
    setLobbyError('');
    const cleanName = username.trim();
    setUsername(cleanName);

    socket.emit('createRoom', { username: cleanName }, (res: any) => {
      if (res?.error) {
        setLobbyError(res.error);
        return;
      }
      if (res?.status === 'room_created') {
        playerIdRef.current = res.playerId;
        setPlayerId(res.playerId);
        setSessionToken(res.sessionToken);
        setRoomCode(res.code);
        setCopiedCode(false);
        setStatus('room_created');
      }
    });
  };

  const handleJoinRoom = (e: React.FormEvent) => {
    e.preventDefault();
    if (!socket || !username.trim()) {
      setLobbyError('Enter a username first');
      return;
    }
    if (!roomCodeInput.trim()) {
      setLobbyError('Enter a room code');
      return;
    }
    setLobbyError('');
    const cleanName = username.trim();
    setUsername(cleanName);

    socket.emit(
      'joinRoom',
      { username: cleanName, code: roomCodeInput.trim().toUpperCase() },
      (res: any) => {
        if (res?.error) {
          setLobbyError(res.error);
        }
      },
    );
  };

  const handleBotMatch = () => {
    if (!socket || !username.trim()) {
      setLobbyError('Enter a username first');
      return;
    }
    setLobbyError('');
    const cleanName = username.trim();
    setUsername(cleanName);

    socket.emit('startBotMatch', { username: cleanName }, (res: any) => {
      if (res?.error) {
        setLobbyError(res.error);
      }
    });
  };

  const handleCancelQueue = () => {
    if (!socket) return;
    socket.emit('leaveLobby', {}, () => {
      setStatus('idle');
      setRoomCode('');
    });
  };

  const handleCopyRoomCode = async () => {
    if (!roomCode) return;
    try {
      await navigator.clipboard.writeText(roomCode);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleGuessSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!socket || submittedThisTick || timeLeftMs <= 0 || guess.length !== tiles.length) return;

    const cleanGuess = guess.trim().toUpperCase();
    setSubmittedThisTick(true);

    socket.emit(
      'submitGuess',
      { playerId, roundId, guessText: cleanGuess, timestamp: Date.now() },
      (res: any) => {
        if (res?.error) {
          setSubmittedThisTick(false);
          setBanner(`Rejected: ${res.error}`);
          setBannerTone('error');
          return;
        }
        setGuessHistory((prev) => [
          ...prev,
          { guess: cleanGuess, isCorrect: Boolean(res?.isCorrect), tickNumber: tickNumberRef.current },
        ]);
        if (!res?.isCorrect) {
          setBanner(`"${cleanGuess}" is incorrect — wait for the next letter reveal!`);
          setBannerTone('warning');
        }
      },
    );
  };

  const handleRequestRematch = () => {
    if (!socket || !matchId) return;
    socket.emit('requestRematch', { matchId, playerId, sessionToken }, (res: any) => {
      if (res?.error) {
        setBanner(res.error);
        setBannerTone('error');
        setCanRematch(false);
        return;
      }
      if (res?.status === 'waiting_rematch') {
        setRematchState('requested');
        setBanner('Rematch requested — waiting for opponent...');
        setBannerTone('info');
      }
    });
  };

  const handleBackToLobby = () => {
    clearStoredSession();
    tickEndRef.current = 0;
    tickNumberRef.current = 0;
    playerIdRef.current = '';
    setTimeLeftMs(0);
    setTickNumber(0);
    setGuess('');
    setSubmittedThisTick(false);
    setOpponentSubmittedThisTick(false);
    setStatus('idle');
    setMatchId('');
    setPlayerId('');
    setSessionToken('');
    setOpponent('');
    setRoundId('');
    setRoundNumber(0);
    setTiles([]);
    setScores({});
    setGuessHistory([]);
    setBanner('');
    setCanRematch(false);
    setRematchState('idle');
    void fetchStats();
  };

  const handleExitMatch = () => {
    if (socket && connected && matchId) {
      socket.emit('leaveMatch', { matchId, playerId, sessionToken }, () => {
        handleBackToLobby();
      });
      return;
    }
    handleBackToLobby();
  };

  return (
    <main className="min-h-screen bg-slate-950 text-slate-100 flex flex-col items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-2xl space-y-5">
        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 sm:p-8 shadow-2xl">
          {/* Header */}
          <div className="flex items-center justify-between gap-3 mb-6">
            <div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                Hidden Word Duel
              </h1>
              <p className="text-slate-400 text-xs sm:text-sm mt-0.5">
                Guess the hidden word before your opponent — 1 letter reveals every 10s
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full bg-slate-800 border border-slate-700 shrink-0">
              <span
                className={`w-2 h-2 rounded-full ${
                  connected ? 'bg-emerald-400 animate-pulse' : 'bg-rose-400'
                }`}
              />
              <span className="text-slate-300">{connected ? 'Live' : 'Offline'}</span>
            </div>
          </div>

          {status === 'idle' && (
            <div className="space-y-5">
              <form onSubmit={handleQuickMatch} className="space-y-3">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Player Name
                </label>
                <div className="flex flex-col sm:flex-row gap-2.5">
                  <input
                    type="text"
                    maxLength={20}
                    placeholder="Enter username (2-20 chars)..."
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    className="flex-1 bg-slate-800 border border-slate-700 rounded-xl px-4 py-3 text-white focus:outline-none focus:border-indigo-500"
                    required
                  />
                  <button
                    type="submit"
                    disabled={!connected || username.trim().length < 2}
                    className="bg-indigo-600 hover:bg-indigo-500 disabled:bg-slate-700 disabled:text-slate-400 font-semibold px-6 py-3 rounded-xl transition shrink-0"
                  >
                    Quick Match
                  </button>
                </div>
              </form>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={handleBotMatch}
                  disabled={!connected || username.trim().length < 2}
                  className="bg-violet-600/20 hover:bg-violet-600/30 border border-violet-500/40 disabled:opacity-40 text-violet-200 font-semibold py-2.5 px-4 rounded-xl transition text-sm"
                >
                  Practice vs WordBot
                </button>
                <button
                  type="button"
                  onClick={handleCreateRoom}
                  disabled={!connected || username.trim().length < 2}
                  className="bg-slate-800 hover:bg-slate-700 border border-slate-700 disabled:opacity-40 text-slate-200 font-semibold py-2.5 px-4 rounded-xl transition text-sm"
                >
                  Create Private Room
                </button>
              </div>

              <form onSubmit={handleJoinRoom} className="flex gap-2.5 pt-1">
                <input
                  type="text"
                  maxLength={6}
                  placeholder="Room code (e.g. AB3K9P)"
                  value={roomCodeInput}
                  onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase())}
                  className="flex-1 uppercase tracking-widest font-mono text-sm bg-slate-800/70 border border-slate-700 rounded-xl px-4 py-2.5 text-white focus:outline-none focus:border-indigo-500"
                />
                <button
                  type="submit"
                  disabled={!connected || username.trim().length < 2 || roomCodeInput.trim().length < 4}
                  className="bg-emerald-600/80 hover:bg-emerald-500 disabled:bg-slate-800 disabled:text-slate-500 font-semibold px-5 py-2.5 rounded-xl transition text-sm shrink-0"
                >
                  Join Room
                </button>
              </form>

              {lobbyError && (
                <div className="text-sm text-rose-300 bg-rose-950/60 border border-rose-500/30 rounded-xl px-4 py-2.5">
                  {lobbyError}
                </div>
              )}

              <div className="grid grid-cols-3 gap-2 text-center text-xs text-slate-400 bg-slate-800/40 border border-slate-800 rounded-xl p-3">
                <div>
                  <span className="block font-semibold text-slate-200">10s Ticks</span>
                  1 random letter reveals
                </div>
                <div>
                  <span className="block font-semibold text-slate-200">1 Guess / Tick</span>
                  Speed &amp; accuracy win
                </div>
                <div>
                  <span className="block font-semibold text-slate-200">Best of 5</span>
                  First to 3 points wins
                </div>
              </div>
            </div>
          )}

          {status === 'waiting' && (
            <div className="text-center py-8 space-y-4">
              <div className="animate-pulse text-indigo-400 font-medium text-lg">
                Searching for an opponent...
              </div>
              <p className="text-xs text-slate-400">
                Joined as <span className="text-slate-200 font-semibold">{username}</span>. Open
                another tab or share the app to duel!
              </p>
              <button
                type="button"
                onClick={handleCancelQueue}
                className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold px-5 py-2 rounded-xl transition"
              >
                Cancel Search
              </button>
            </div>
          )}

          {status === 'room_created' && (
            <div className="text-center py-6 space-y-4">
              <div className="text-sm text-slate-400">Share this code with your opponent:</div>
              <div className="inline-flex items-center gap-3 bg-slate-800 border border-indigo-500/40 rounded-2xl px-6 py-3">
                <span className="font-mono text-3xl font-bold tracking-[0.25em] text-indigo-300">
                  {roomCode}
                </span>
                <button
                  type="button"
                  onClick={handleCopyRoomCode}
                  className="text-xs bg-indigo-600 hover:bg-indigo-500 px-3 py-1.5 rounded-lg font-semibold transition"
                >
                  {copiedCode ? 'Copied!' : 'Copy'}
                </button>
              </div>
              <div className="text-xs text-slate-400 animate-pulse">
                Waiting for friend to join...
              </div>
              <button
                type="button"
                onClick={handleCancelQueue}
                className="bg-slate-800 hover:bg-slate-700 border border-slate-700 text-sm font-semibold px-5 py-2 rounded-xl transition"
              >
                Close Room
              </button>
            </div>
          )}

          {(status === 'playing' || status === 'ended') && (
            <MatchArena
              status={status}
              username={username}
              playerId={playerId}
              opponent={opponent}
              isBotMatch={isBotMatch}
              targetScore={targetScore}
              roundNumber={roundNumber}
              tickNumber={tickNumber}
              tiles={tiles}
              scores={scores}
              guess={guess}
              onGuessChange={setGuess}
              onGuessSubmit={handleGuessSubmit}
              submittedThisTick={submittedThisTick}
              opponentSubmittedThisTick={opponentSubmittedThisTick}
              timeLeftMs={timeLeftMs}
              tickDurationMs={tickDurationMs}
              banner={banner}
              bannerTone={bannerTone}
              guessHistory={guessHistory}
              canRematch={canRematch}
              rematchState={rematchState}
              onRequestRematch={handleRequestRematch}
              onExitMatch={handleExitMatch}
              onBackToLobby={handleBackToLobby}
            />
          )}
        </div>

        {(status === 'idle' || status === 'ended') && (
          <LeaderboardPanel
            leaderboard={leaderboard}
            recentMatches={recentMatches}
            loading={loadingStats}
            onRefresh={() => void fetchStats()}
          />
        )}
      </div>
    </main>
  );
}
