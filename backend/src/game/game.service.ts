import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { Server } from 'socket.io';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import {
  ActiveMatchState,
  ActiveRoundState,
  FinishedMatchRematch,
  PlayerSession,
  PrivateRoom,
} from './game.types';
import { generateBotGuess, pickRandomWord } from './words';

@Injectable()
export class GameService implements OnModuleDestroy {
  private readonly logger = new Logger(GameService.name);
  public readonly TICK_DURATION_MS = 10000;
  public readonly TARGET_SCORE = 3;
  public readonly DISCONNECT_GRACE_MS = 10000;
  public readonly ROUND_INTERMISSION_MS = 3500;
  private readonly BOT_USERNAME = 'WordBot';

  private waitingPlayer: PlayerSession | null = null;
  private privateRooms = new Map<string, PrivateRoom>();
  private matches = new Map<string, ActiveMatchState>();
  private finishedMatches = new Map<string, FinishedMatchRematch>();
  private socketToMatch = new Map<string, string>();
  private socketToRoom = new Map<string, string>();

  constructor(private readonly prisma: PrismaService) {}

  onModuleDestroy() {
    for (const match of this.matches.values()) {
      this.clearMatchTimers(match);
    }
    this.matches.clear();
    this.privateRooms.clear();
    this.finishedMatches.clear();
    this.socketToMatch.clear();
    this.socketToRoom.clear();
  }

  private clearMatchTimers(match: ActiveMatchState) {
    if (match.currentRound?.tickTimer) {
      clearTimeout(match.currentRound.tickTimer);
      match.currentRound.tickTimer = undefined;
    }
    if (match.currentRound?.botTimer) {
      clearTimeout(match.currentRound.botTimer);
      match.currentRound.botTimer = undefined;
    }
    if (match.nextRoundTimer) {
      clearTimeout(match.nextRoundTimer);
      match.nextRoundTimer = undefined;
    }
    for (const timer of match.disconnectTimers.values()) {
      clearTimeout(timer);
    }
    match.disconnectTimers.clear();
  }

  private sanitizeUsername(raw: string): { username?: string; error?: string } {
    const trimmed = (raw ?? '').trim();
    if (trimmed.length < 2 || trimmed.length > 20) {
      return { error: 'Username must be between 2 and 20 characters' };
    }
    if (!/^[a-zA-Z0-9 _-]+$/.test(trimmed)) {
      return { error: 'Username may only contain letters, numbers, spaces, _ and -' };
    }
    if (trimmed.toLowerCase() === this.BOT_USERNAME.toLowerCase()) {
      return { error: 'That username is reserved' };
    }
    return { username: trimmed };
  }

  private isUsernameActive(server: Server, username: string, excludeSocketId?: string): boolean {
    const lower = username.toLowerCase();

    if (
      this.waitingPlayer &&
      this.waitingPlayer.socketId !== excludeSocketId &&
      this.waitingPlayer.username.toLowerCase() === lower
    ) {
      if (server.sockets?.sockets?.has(this.waitingPlayer.socketId)) {
        return true;
      }
      this.waitingPlayer = null;
    }

    for (const [code, room] of this.privateRooms.entries()) {
      if (room.host.socketId !== excludeSocketId && room.host.username.toLowerCase() === lower) {
        if (server.sockets?.sockets?.has(room.host.socketId)) {
          return true;
        }
        this.privateRooms.delete(code);
      }
    }

    for (const match of this.matches.values()) {
      if (match.ended) continue;
      if (
        (match.player1.connected &&
          match.player1.socketId !== excludeSocketId &&
          match.player1.username.toLowerCase() === lower) ||
        (match.player2.connected &&
          !match.player2.isBot &&
          match.player2.socketId !== excludeSocketId &&
          match.player2.username.toLowerCase() === lower)
      ) {
        return true;
      }
    }

    return false;
  }

  private async resolvePlayer(
    username: string,
    socketId: string,
    isBot = false,
  ): Promise<PlayerSession> {
    let playerId: string = randomUUID();
    try {
      const record = await this.prisma.player.upsert({
        where: { username },
        update: {},
        create: { id: playerId, username, isBot },
      });
      playerId = record.id;
      this.prisma.isConnected = true;
    } catch {
      this.prisma.isConnected = false;
      const fallbackId = playerId;
      void this.prisma.enqueueWrite(`upsertPlayer:${username}`, async () => {
        await this.prisma.player.upsert({
          where: { username },
          update: {},
          create: { id: fallbackId, username, isBot },
        });
      });
    }

    return {
      id: playerId,
      username,
      socketId,
      sessionToken: randomUUID(),
      isBot,
      connected: true,
    };
  }

  private generateRoomCode(): string {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    do {
      code = Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join('');
    } while (this.privateRooms.has(code));
    return code;
  }

  private cleanupSocketQueueState(socketId: string) {
    if (this.waitingPlayer?.socketId === socketId) {
      this.waitingPlayer = null;
    }
    const existingCode = this.socketToRoom.get(socketId);
    if (existingCode) {
      this.privateRooms.delete(existingCode);
      this.socketToRoom.delete(socketId);
    }
  }

  async joinLobby(server: Server, socketId: string, rawUsername: string) {
    if (this.socketToMatch.has(socketId)) {
      return { status: 'matched', matchId: this.socketToMatch.get(socketId) };
    }

    const { username, error } = this.sanitizeUsername(rawUsername);
    if (error || !username) return { error: error || 'Invalid username' };

    if (this.isUsernameActive(server, username, socketId)) {
      return { error: 'Username is already active in another lobby or match' };
    }

    this.cleanupSocketQueueState(socketId);

    if (
      this.waitingPlayer &&
      this.waitingPlayer.socketId !== socketId &&
      !server.sockets?.sockets?.has(this.waitingPlayer.socketId)
    ) {
      this.waitingPlayer = null;
    }

    const session = await this.resolvePlayer(username, socketId);

    if (!this.waitingPlayer || this.waitingPlayer.socketId === socketId) {
      this.waitingPlayer = session;
      this.logger.log(`Player waiting in lobby: ${username} (${socketId})`);
      return {
        status: 'waiting',
        playerId: session.id,
        sessionToken: session.sessionToken,
        username: session.username,
      };
    }

    const p1 = this.waitingPlayer;
    const p2 = session;
    this.waitingPlayer = null;

    const matchId = await this.createAndStartMatch(server, p1, p2, false);
    return {
      status: 'matched',
      matchId,
      playerId: p2.id,
      sessionToken: p2.sessionToken,
    };
  }

  leaveLobby(socketId: string) {
    this.cleanupSocketQueueState(socketId);
    return { status: 'left' };
  }

  async createRoom(server: Server, socketId: string, rawUsername: string) {
    if (this.socketToMatch.has(socketId)) {
      return { error: 'Already in an active match' };
    }

    const { username, error } = this.sanitizeUsername(rawUsername);
    if (error || !username) return { error: error || 'Invalid username' };

    if (this.isUsernameActive(server, username, socketId)) {
      return { error: 'Username is already active in another lobby or match' };
    }

    this.cleanupSocketQueueState(socketId);

    const host = await this.resolvePlayer(username, socketId);
    const code = this.generateRoomCode();
    this.privateRooms.set(code, { code, host, createdAt: Date.now() });
    this.socketToRoom.set(socketId, code);

    this.logger.log(`Private room ${code} created by ${username}`);
    return {
      status: 'room_created',
      code,
      playerId: host.id,
      sessionToken: host.sessionToken,
      username: host.username,
    };
  }

  async joinRoom(server: Server, socketId: string, rawUsername: string, rawCode: string) {
    if (this.socketToMatch.has(socketId)) {
      return { error: 'Already in an active match' };
    }

    const { username, error } = this.sanitizeUsername(rawUsername);
    if (error || !username) return { error: error || 'Invalid username' };

    const code = (rawCode ?? '').trim().toUpperCase();
    const room = this.privateRooms.get(code);
    if (!room) {
      return { error: 'Room not found or expired' };
    }

    if (room.host.socketId === socketId) {
      return { error: 'Cannot join your own room from the same connection' };
    }

    if (room.host.username.toLowerCase() === username.toLowerCase()) {
      return { error: 'Host is already using that username' };
    }

    if (!server.sockets?.sockets?.has(room.host.socketId)) {
      this.privateRooms.delete(code);
      this.socketToRoom.delete(room.host.socketId);
      return { error: 'Room host disconnected' };
    }

    if (this.isUsernameActive(server, username, socketId)) {
      return { error: 'Username is already active in another lobby or match' };
    }

    this.cleanupSocketQueueState(socketId);
    this.privateRooms.delete(code);
    this.socketToRoom.delete(room.host.socketId);

    const guest = await this.resolvePlayer(username, socketId);
    const matchId = await this.createAndStartMatch(server, room.host, guest, false);

    return {
      status: 'matched',
      matchId,
      playerId: guest.id,
      sessionToken: guest.sessionToken,
    };
  }

  async startBotMatch(server: Server, socketId: string, rawUsername: string) {
    if (this.socketToMatch.has(socketId)) {
      return { error: 'Already in an active match' };
    }

    const { username, error } = this.sanitizeUsername(rawUsername);
    if (error || !username) return { error: error || 'Invalid username' };

    if (this.isUsernameActive(server, username, socketId)) {
      return { error: 'Username is already active in another lobby or match' };
    }

    this.cleanupSocketQueueState(socketId);

    const human = await this.resolvePlayer(username, socketId, false);
    const bot = await this.resolvePlayer(this.BOT_USERNAME, `bot_${randomUUID()}`, true);

    const matchId = await this.createAndStartMatch(server, human, bot, true);
    return {
      status: 'matched',
      matchId,
      playerId: human.id,
      sessionToken: human.sessionToken,
    };
  }

  private async createAndStartMatch(
    server: Server,
    p1: PlayerSession,
    p2: PlayerSession,
    isBotMatch: boolean,
  ): Promise<string> {
    const matchId = randomUUID();
    const roomId = `match_${matchId}`;

    const matchState: ActiveMatchState = {
      matchId,
      roomId,
      player1: p1,
      player2: p2,
      score1: 0,
      score2: 0,
      usedWords: new Set(),
      currentRound: null,
      disconnectTimers: new Map(),
      isBotMatch,
      ended: false,
    };

    this.matches.set(matchId, matchState);
    this.socketToMatch.set(p1.socketId, matchId);
    if (!p2.isBot) {
      this.socketToMatch.set(p2.socketId, matchId);
    }

    server.sockets?.sockets?.get(p1.socketId)?.join(roomId);
    if (!p2.isBot) {
      server.sockets?.sockets?.get(p2.socketId)?.join(roomId);
    }

    this.logger.log(`Match created (${matchId}): ${p1.username} vs ${p2.username}`);

    await this.prisma.enqueueWrite(`createMatch:${matchId}`, async () => {
      await this.prisma.match.create({
        data: {
          id: matchId,
          player1Id: p1.id,
          player2Id: p2.id,
          score1: 0,
          score2: 0,
          status: 'ongoing',
        },
      });
    });

    server.to(p1.socketId).emit('matchJoined', {
      matchId,
      playerId: p1.id,
      sessionToken: p1.sessionToken,
      opponent: p2.username,
      isBotMatch,
      targetScore: this.TARGET_SCORE,
    });

    if (!p2.isBot) {
      server.to(p2.socketId).emit('matchJoined', {
        matchId,
        playerId: p2.id,
        sessionToken: p2.sessionToken,
        opponent: p1.username,
        isBotMatch,
        targetScore: this.TARGET_SCORE,
      });
    }

    await this.startRound(server, matchId, 1);
    return matchId;
  }

  async startRound(server: Server, matchId: string, roundNumber: number) {
    const match = this.matches.get(matchId);
    if (!match || match.ended) return;

    const word = pickRandomWord(match.usedWords);
    match.usedWords.add(word);
    const roundId = randomUUID();
    const revealedTiles = new Array<boolean>(word.length).fill(false);

    match.currentRound = {
      roundId,
      roundNumber,
      word,
      revealedTiles,
      tickNumber: 0,
      tickActive: false,
      tickEndsAt: 0,
      tickSubmissions: new Map(),
      ending: false,
    };

    await this.prisma.enqueueWrite(`createRound:${roundId}`, async () => {
      await this.prisma.round.create({
        data: {
          id: roundId,
          matchId,
          word,
          revealedTiles,
          roundNumber,
        },
      });
    });

    server.to(match.roomId).emit('startRound', {
      roundId,
      roundNumber,
      wordLength: word.length,
      scores: { [match.player1.id]: match.score1, [match.player2.id]: match.score2 },
    });

    this.startNextTick(server, matchId);
  }

  private startNextTick(server: Server, matchId: string) {
    const match = this.matches.get(matchId);
    const round = match?.currentRound;
    if (!match || match.ended || !round || round.ending) return;

    round.tickNumber += 1;
    round.tickActive = true;
    round.tickEndsAt = Date.now() + this.TICK_DURATION_MS;
    round.tickSubmissions.clear();

    const unrevealedIndices = round.revealedTiles
      .map((revealed, idx) => (!revealed ? idx : -1))
      .filter((idx) => idx !== -1);

    server.to(match.roomId).emit('tickStart', {
      roundId: round.roundId,
      tickNumber: round.tickNumber,
      durationMs: this.TICK_DURATION_MS,
      serverTime: Date.now(),
      unrevealedIndices,
    });

    round.tickTimer = setTimeout(() => {
      void this.handleTickEnd(server, matchId);
    }, this.TICK_DURATION_MS);

    if (match.isBotMatch && match.player2.isBot) {
      const botDelayMs = 1200 + Math.floor(Math.random() * 2400);
      round.botTimer = setTimeout(() => {
        if (match.ended || !match.currentRound || match.currentRound.roundId !== round.roundId) return;
        const botGuess = generateBotGuess(round.word, round.revealedTiles);
        void this.processSubmission(server, match, round, match.player2, botGuess);
      }, botDelayMs);
    }
  }

  async handleGuess(
    server: Server,
    socketId: string,
    payload: { playerId: string; roundId: string; guessText: string; timestamp?: number },
  ) {
    const matchId = this.socketToMatch.get(socketId);
    if (!matchId) return { error: 'Not in an active match' };

    const match = this.matches.get(matchId);
    const round = match?.currentRound;
    if (!match || match.ended || !round || round.roundId !== payload.roundId) {
      return { error: 'Invalid or expired round' };
    }

    const player =
      match.player1.socketId === socketId
        ? match.player1
        : match.player2.socketId === socketId
        ? match.player2
        : null;

    if (!player || player.id !== payload.playerId) {
      return { error: 'Player identity mismatch' };
    }

    return this.processSubmission(server, match, round, player, payload.guessText);
  }

  private async processSubmission(
    server: Server,
    match: ActiveMatchState,
    round: ActiveRoundState,
    player: PlayerSession,
    rawGuess: string,
  ) {
    if (match.ended || round.ending || !round.tickActive || Date.now() > round.tickEndsAt) {
      return { error: 'Late submission' };
    }

    if (round.tickSubmissions.has(player.id)) {
      return { error: 'Duplicate submission in current tick' };
    }

    const cleanGuess = (rawGuess ?? '').trim().toUpperCase();
    if (!/^[A-Z]+$/.test(cleanGuess) || cleanGuess.length !== round.word.length) {
      return { error: `Guess must be ${round.word.length} letters` };
    }

    const isCorrect = cleanGuess === round.word;
    const now = Date.now();
    round.tickSubmissions.set(player.id, { guessText: cleanGuess, isCorrect, timestamp: now });

    // Notify opponent that this player locked in a guess this tick (without revealing guess text)
    const opponent = match.player1.id === player.id ? match.player2 : match.player1;
    if (!opponent.isBot && opponent.connected) {
      server.to(opponent.socketId).emit('opponentSubmitted', {
        roundId: round.roundId,
        tickNumber: round.tickNumber,
      });
    }

    void this.prisma.enqueueWrite(`createGuess:${round.roundId}:${player.id}`, async () => {
      await this.prisma.guess.create({
        data: {
          roundId: round.roundId,
          playerId: player.id,
          guess: cleanGuess,
          isCorrect,
        },
      });
    });

    if (isCorrect) {
      round.ending = true;
      round.tickActive = false;
      if (round.tickTimer) {
        clearTimeout(round.tickTimer);
        round.tickTimer = undefined;
      }
      if (round.botTimer) {
        clearTimeout(round.botTimer);
        round.botTimer = undefined;
      }
      await this.endRound(server, match.matchId, player.id);
    }

    return { accepted: true, isCorrect, guess: cleanGuess };
  }

  private async handleTickEnd(server: Server, matchId: string) {
    const match = this.matches.get(matchId);
    const round = match?.currentRound;
    if (!match || match.ended || !round || round.ending) return;

    round.tickActive = false;
    round.tickTimer = undefined;
    if (round.botTimer) {
      clearTimeout(round.botTimer);
      round.botTimer = undefined;
    }

    server.to(match.roomId).emit('tickEnd', {
      roundId: round.roundId,
      tickNumber: round.tickNumber,
    });

    const hiddenIndices = round.revealedTiles
      .map((isRevealed, idx) => (!isRevealed ? idx : -1))
      .filter((idx) => idx !== -1);

    if (hiddenIndices.length > 0) {
      const randomIndex = hiddenIndices[Math.floor(Math.random() * hiddenIndices.length)];
      round.revealedTiles[randomIndex] = true;

      server.to(match.roomId).emit('revealTile', {
        roundId: round.roundId,
        index: randomIndex,
        letter: round.word[randomIndex],
      });
    }

    const anyHiddenLeft = round.revealedTiles.some((revealed) => !revealed);
    if (anyHiddenLeft) {
      this.startNextTick(server, matchId);
    } else {
      round.ending = true;
      await this.endRound(server, matchId, null);
    }
  }

  private async endRound(server: Server, matchId: string, winnerId: string | null) {
    const match = this.matches.get(matchId);
    const round = match?.currentRound;
    if (!match || match.ended || !round) return;

    if (round.tickTimer) {
      clearTimeout(round.tickTimer);
      round.tickTimer = undefined;
    }
    if (round.botTimer) {
      clearTimeout(round.botTimer);
      round.botTimer = undefined;
    }
    round.tickActive = false;
    round.ending = true;

    if (winnerId === match.player1.id) match.score1 += 1;
    if (winnerId === match.player2.id) match.score2 += 1;

    const finalRevealed = [...round.revealedTiles];
    const roundId = round.roundId;
    const roundNumber = round.roundNumber;
    const word = round.word;

    void this.prisma.enqueueWrite(`updateRound:${roundId}`, async () => {
      await this.prisma.round.update({
        where: { id: roundId },
        data: {
          revealedTiles: finalRevealed,
          winnerId,
          endedAt: new Date(),
        },
      });
      await this.prisma.match.update({
        where: { id: matchId },
        data: {
          score1: match.score1,
          score2: match.score2,
        },
      });
    });

    server.to(match.roomId).emit('roundEnd', {
      roundId,
      roundNumber,
      winner: winnerId,
      revealedWord: word,
      scores: { [match.player1.id]: match.score1, [match.player2.id]: match.score2 },
    });

    match.currentRound = null;

    if (match.score1 >= this.TARGET_SCORE || match.score2 >= this.TARGET_SCORE) {
      const matchWinner = match.score1 > match.score2 ? match.player1.id : match.player2.id;
      await this.endMatch(server, matchId, matchWinner, false);
    } else {
      match.nextRoundTimer = setTimeout(() => {
        match.nextRoundTimer = undefined;
        void this.startRound(server, matchId, roundNumber + 1);
      }, this.ROUND_INTERMISSION_MS);
    }
  }

  private async endMatch(
    server: Server,
    matchId: string,
    winnerId: string | null,
    forfeit: boolean,
    forfeitReason?: 'disconnected' | 'left',
  ) {
    const match = this.matches.get(matchId);
    if (!match || match.ended) return;

    match.ended = true;
    this.clearMatchTimers(match);

    void this.prisma.enqueueWrite(`completeMatch:${matchId}`, async () => {
      await this.prisma.match.update({
        where: { id: matchId },
        data: {
          score1: match.score1,
          score2: match.score2,
          winnerId,
          status: 'completed',
        },
      });

      if (winnerId && !match.isBotMatch) {
        await this.prisma.player.update({
          where: { id: winnerId },
          data: { totalWins: { increment: 1 } },
        });
      }
    });

    if (!forfeit) {
      this.finishedMatches.set(matchId, {
        matchId,
        player1: {
          id: match.player1.id,
          username: match.player1.username,
          sessionToken: match.player1.sessionToken,
          socketId: match.player1.socketId,
          isBot: match.player1.isBot,
        },
        player2: {
          id: match.player2.id,
          username: match.player2.username,
          sessionToken: match.player2.sessionToken,
          socketId: match.player2.socketId,
          isBot: match.player2.isBot,
        },
        rematchVotes: new Set(),
        expiresAt: Date.now() + 5 * 60 * 1000,
      });
      this.pruneFinishedMatches();
    }

    server.to(match.roomId).emit('matchEnd', {
      matchId,
      winner: winnerId || 'draw',
      forfeit,
      forfeitReason,
      canRematch: !forfeit,
      finalScores: {
        [match.player1.username]: match.score1,
        [match.player2.username]: match.score2,
      },
      scoresById: {
        [match.player1.id]: match.score1,
        [match.player2.id]: match.score2,
      },
    });

    this.socketToMatch.delete(match.player1.socketId);
    if (!match.player2.isBot) {
      this.socketToMatch.delete(match.player2.socketId);
    }
    this.matches.delete(matchId);
  }

  private pruneFinishedMatches() {
    const now = Date.now();
    for (const [id, entry] of this.finishedMatches.entries()) {
      if (entry.expiresAt <= now) {
        this.finishedMatches.delete(id);
      }
    }
  }

  async rejoinMatch(
    server: Server,
    socketId: string,
    payload: { matchId: string; playerId: string; sessionToken: string },
  ) {
    const match = this.matches.get(payload.matchId);
    if (!match || match.ended) {
      return { error: 'Match is no longer active' };
    }

    const isP1 =
      match.player1.id === payload.playerId &&
      match.player1.sessionToken === payload.sessionToken;
    const isP2 =
      match.player2.id === payload.playerId &&
      match.player2.sessionToken === payload.sessionToken;

    if (!isP1 && !isP2) {
      return { error: 'Invalid session credentials' };
    }

    const player = isP1 ? match.player1 : match.player2;
    const opponent = isP1 ? match.player2 : match.player1;

    const timer = match.disconnectTimers.get(player.id);
    if (timer) {
      clearTimeout(timer);
      match.disconnectTimers.delete(player.id);
    }

    this.socketToMatch.delete(player.socketId);
    player.socketId = socketId;
    player.connected = true;
    this.socketToMatch.set(socketId, match.matchId);

    server.sockets?.sockets?.get(socketId)?.join(match.roomId);

    if (!opponent.isBot && opponent.connected) {
      server.to(opponent.socketId).emit('opponentReconnected', {
        message: `${player.username} reconnected!`,
      });
    }

    const round = match.currentRound;
    const tiles = round
      ? round.revealedTiles.map((rev, idx) => (rev ? round.word[idx] : null))
      : [];

    return {
      status: 'rejoined',
      matchId: match.matchId,
      playerId: player.id,
      username: player.username,
      opponent: opponent.username,
      isBotMatch: match.isBotMatch,
      targetScore: this.TARGET_SCORE,
      scores: { [match.player1.id]: match.score1, [match.player2.id]: match.score2 },
      round: round
        ? {
            roundId: round.roundId,
            roundNumber: round.roundNumber,
            tickNumber: round.tickNumber,
            tiles,
            timeLeftMs: round.tickActive ? Math.max(0, round.tickEndsAt - Date.now()) : 0,
            submittedThisTick: round.tickSubmissions.has(player.id),
          }
        : null,
    };
  }

  async requestRematch(
    server: Server,
    socketId: string,
    payload: { matchId: string; playerId: string; sessionToken: string },
  ) {
    this.pruneFinishedMatches();
    const finished = this.finishedMatches.get(payload.matchId);
    if (!finished) {
      return { error: 'Rematch window expired' };
    }

    const isP1 =
      finished.player1.id === payload.playerId &&
      finished.player1.sessionToken === payload.sessionToken;
    const isP2 =
      finished.player2.id === payload.playerId &&
      finished.player2.sessionToken === payload.sessionToken;

    if (!isP1 && !isP2) {
      return { error: 'Invalid rematch session' };
    }

    const requester = isP1 ? finished.player1 : finished.player2;
    const other = isP1 ? finished.player2 : finished.player1;
    requester.socketId = socketId;

    if (other.isBot) {
      this.finishedMatches.delete(payload.matchId);
      const p1: PlayerSession = {
        ...requester,
        sessionToken: randomUUID(),
        connected: true,
      };
      const p2: PlayerSession = {
        ...other,
        socketId: `bot_${randomUUID()}`,
        sessionToken: randomUUID(),
        connected: true,
      };
      const newMatchId = await this.createAndStartMatch(server, p1, p2, true);
      return { status: 'matched', matchId: newMatchId };
    }

    if (!server.sockets?.sockets?.has(other.socketId)) {
      return { error: `${other.username} has left the match screen` };
    }

    finished.rematchVotes.add(requester.id);

    if (finished.rematchVotes.size < 2) {
      server.to(other.socketId).emit('rematchRequested', {
        from: requester.username,
      });
      return { status: 'waiting_rematch' };
    }

    this.finishedMatches.delete(payload.matchId);
    const p1: PlayerSession = {
      ...finished.player1,
      sessionToken: randomUUID(),
      connected: true,
    };
    const p2: PlayerSession = {
      ...finished.player2,
      sessionToken: randomUUID(),
      connected: true,
    };
    const newMatchId = await this.createAndStartMatch(server, p1, p2, false);
    return { status: 'matched', matchId: newMatchId };
  }

  handleDisconnect(server: Server, socketId: string) {
    this.cleanupSocketQueueState(socketId);

    const matchId = this.socketToMatch.get(socketId);
    if (!matchId) return;

    const match = this.matches.get(matchId);
    if (!match || match.ended) {
      this.socketToMatch.delete(socketId);
      return;
    }

    const isP1 = match.player1.socketId === socketId;
    const disconnectedPlayer = isP1 ? match.player1 : match.player2;
    const remainingPlayer = isP1 ? match.player2 : match.player1;

    disconnectedPlayer.connected = false;

    if (match.isBotMatch) {
      void this.endMatch(server, matchId, remainingPlayer.id, true);
      return;
    }

    if (remainingPlayer.connected) {
      server.to(remainingPlayer.socketId).emit('opponentDisconnected', {
        message: `${disconnectedPlayer.username} disconnected. Awarding win in 10s...`,
        graceMs: this.DISCONNECT_GRACE_MS,
      });
    }

    const timer = setTimeout(() => {
      match.disconnectTimers.delete(disconnectedPlayer.id);
      void this.endMatch(server, matchId, remainingPlayer.id, true);
    }, this.DISCONNECT_GRACE_MS);

    match.disconnectTimers.set(disconnectedPlayer.id, timer);
  }

  async leaveMatch(
    server: Server,
    socketId: string,
    payload: { matchId: string; playerId: string; sessionToken: string },
  ) {
    const matchId = payload?.matchId || this.socketToMatch.get(socketId);
    if (!matchId) {
      return { status: 'already_ended' };
    }

    const match = this.matches.get(matchId);
    if (!match || match.ended) {
      this.socketToMatch.delete(socketId);
      return { status: 'already_ended' };
    }

    const isP1 =
      match.player1.socketId === socketId &&
      match.player1.id === payload?.playerId &&
      match.player1.sessionToken === payload?.sessionToken;
    const isP2 =
      match.player2.socketId === socketId &&
      match.player2.id === payload?.playerId &&
      match.player2.sessionToken === payload?.sessionToken;

    if (!isP1 && !isP2) {
      return { error: 'Invalid match session' };
    }

    const leavingPlayer = isP1 ? match.player1 : match.player2;
    const opponent = isP1 ? match.player2 : match.player1;

    this.socketToMatch.delete(socketId);
    leavingPlayer.connected = false;
    server.sockets?.sockets?.get(socketId)?.leave?.(match.roomId);

    this.logger.log(`Player ${leavingPlayer.username} exited match ${matchId}`);
    await this.endMatch(server, matchId, opponent.id, true, 'left');

    return { status: 'left' };
  }
}
