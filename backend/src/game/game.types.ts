export interface PlayerSession {
  id: string;
  username: string;
  socketId: string;
  sessionToken: string;
  isBot: boolean;
  connected: boolean;
}

export interface TickSubmission {
  guessText: string;
  isCorrect: boolean;
  timestamp: number;
}

export interface ActiveRoundState {
  roundId: string;
  roundNumber: number;
  word: string;
  revealedTiles: boolean[];
  tickNumber: number;
  tickActive: boolean;
  tickEndsAt: number;
  tickSubmissions: Map<string, TickSubmission>;
  tickTimer?: NodeJS.Timeout;
  botTimer?: NodeJS.Timeout;
  ending: boolean;
}

export interface ActiveMatchState {
  matchId: string;
  roomId: string;
  player1: PlayerSession;
  player2: PlayerSession;
  score1: number;
  score2: number;
  usedWords: Set<string>;
  currentRound: ActiveRoundState | null;
  nextRoundTimer?: NodeJS.Timeout;
  disconnectTimers: Map<string, NodeJS.Timeout>;
  isBotMatch: boolean;
  ended: boolean;
}

export interface PrivateRoom {
  code: string;
  host: PlayerSession;
  createdAt: number;
}

export interface FinishedMatchRematch {
  matchId: string;
  player1: Pick<PlayerSession, 'id' | 'username' | 'sessionToken' | 'socketId' | 'isBot'>;
  player2: Pick<PlayerSession, 'id' | 'username' | 'sessionToken' | 'socketId' | 'isBot'>;
  rematchVotes: Set<string>;
  expiresAt: number;
}
