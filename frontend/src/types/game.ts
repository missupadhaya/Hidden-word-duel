export type GameStatus = 'idle' | 'waiting' | 'room_created' | 'playing' | 'ended';

export interface GuessHistoryItem {
  guess: string;
  isCorrect: boolean;
  tickNumber: number;
}

export interface LeaderboardEntry {
  id: string;
  username: string;
  totalWins: number;
  matchesPlayed: number;
  roundsWon: number;
}

export interface RecentMatchEntry {
  id: string;
  player1: string;
  player2: string;
  isBotMatch: boolean;
  score1: number;
  score2: number;
  winner: string | null;
  roundsPlayed: number;
  completedAt: string;
}

export interface StoredSession {
  matchId: string;
  playerId: string;
  sessionToken: string;
  username: string;
}
