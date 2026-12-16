import { describe, it, afterEach } from 'node:test';
import * as assert from 'node:assert/strict';
import { GameService } from '../src/game/game.service';
import { PrismaService } from '../src/prisma/prisma.service';

interface EmittedEvent {
  target: string;
  event: string;
  payload: any;
}

function createMockServer(connectedSocketIds: string[]) {
  const emitted: EmittedEvent[] = [];
  const joinedRooms = new Map<string, string[]>();
  const socketsMap = new Map<string, { join: (room: string) => void }>();

  for (const id of connectedSocketIds) {
    socketsMap.set(id, {
      join: (room: string) => {
        const list = joinedRooms.get(id) ?? [];
        list.push(room);
        joinedRooms.set(id, list);
      },
    });
  }

  const server: any = {
    sockets: { sockets: socketsMap },
    to: (target: string) => ({
      emit: (event: string, payload: any) => {
        emitted.push({ target, event, payload });
      },
    }),
  };

  return { server, emitted, joinedRooms, socketsMap };
}

function createMockPrisma() {
  const writes: string[] = [];
  const prisma: any = {
    isConnected: true,
    player: {
      upsert: async ({ create }: any) => ({ id: create.id, username: create.username }),
      update: async () => ({}),
    },
    match: {
      create: async () => ({}),
      update: async () => ({}),
    },
    round: {
      create: async () => ({}),
      update: async () => ({}),
    },
    guess: {
      create: async () => ({}),
    },
    enqueueWrite: async (label: string, op: () => Promise<void>) => {
      writes.push(label);
      await op();
    },
  };
  return { prisma: prisma as PrismaService, writes };
}

describe('GameService', () => {
  const services: GameService[] = [];

  afterEach(() => {
    while (services.length > 0) {
      services.pop()?.onModuleDestroy();
    }
  });

  it('rejects invalid, reserved, and duplicate active usernames', async () => {
    const { prisma } = createMockPrisma();
    const service = new GameService(prisma);
    services.push(service);
    const { server } = createMockServer(['s1', 's2']);

    const tooShort = await service.joinLobby(server, 's1', 'A');
    assert.ok(tooShort.error);

    const reserved = await service.joinLobby(server, 's1', 'WordBot');
    assert.ok(reserved.error);

    const first = await service.joinLobby(server, 's1', 'Alice');
    assert.equal(first.status, 'waiting');

    const dup = await service.joinLobby(server, 's2', 'alice');
    assert.ok(dup.error);
  });

  it('pairs two lobby players and starts round 1 with tickStart', async () => {
    const { prisma, writes } = createMockPrisma();
    const service = new GameService(prisma);
    services.push(service);
    const { server, emitted, joinedRooms } = createMockServer(['s1', 's2']);

    const res1 = await service.joinLobby(server, 's1', 'Alice');
    assert.equal(res1.status, 'waiting');

    const res2 = await service.joinLobby(server, 's2', 'Bob');
    assert.equal(res2.status, 'matched');
    assert.ok(res2.matchId);

    const matchEvents = emitted.filter((e) => e.event === 'matchJoined');
    assert.equal(matchEvents.length, 2);
    assert.equal(joinedRooms.get('s1')?.[0], `match_${res2.matchId}`);
    assert.equal(joinedRooms.get('s2')?.[0], `match_${res2.matchId}`);

    const startRoundEvent = emitted.find((e) => e.event === 'startRound');
    assert.ok(startRoundEvent);
    assert.equal(startRoundEvent.payload.roundNumber, 1);

    const tickStartEvent = emitted.find((e) => e.event === 'tickStart');
    assert.ok(tickStartEvent);
    assert.equal(tickStartEvent.payload.tickNumber, 1);
    assert.equal(tickStartEvent.payload.durationMs, 10000);

    assert.ok(writes.some((w) => w.startsWith('createMatch:')));
    assert.ok(writes.some((w) => w.startsWith('createRound:')));
  });

  it('supports private room creation, invalid code rejection, and room matching', async () => {
    const { prisma } = createMockPrisma();
    const service = new GameService(prisma);
    services.push(service);
    const { server } = createMockServer(['s1', 's2']);

    const roomRes = await service.createRoom(server, 's1', 'HostUser');
    assert.equal(roomRes.status, 'room_created');
    assert.equal(roomRes.code?.length, 6);

    const badJoin = await service.joinRoom(server, 's2', 'GuestUser', 'ZZZZZZ');
    assert.ok(badJoin.error);

    const goodJoin = await service.joinRoom(server, 's2', 'GuestUser', roomRes.code!);
    assert.equal(goodJoin.status, 'matched');
    assert.ok(goodJoin.matchId);
  });

  it('validates guess ownership, prevents duplicate guesses per tick, and awards round wins', async () => {
    const { prisma } = createMockPrisma();
    const service = new GameService(prisma);
    services.push(service);
    const { server, emitted } = createMockServer(['s1', 's2']);

    const p1 = await service.joinLobby(server, 's1', 'Alice');
    const p2 = await service.joinLobby(server, 's2', 'Bob');
    const matchId = p2.matchId!;

    const startRound = emitted.find((e) => e.event === 'startRound')!;
    const roundId = startRound.payload.roundId;
    const wordLength = startRound.payload.wordLength;

    // Spoofed playerId rejected
    const spoofed = await service.handleGuess(server, 's1', {
      playerId: p2.playerId!,
      roundId,
      guessText: 'A'.repeat(wordLength),
    });
    assert.equal(spoofed.error, 'Player identity mismatch');

    // Wrong length rejected
    const wrongLen = await service.handleGuess(server, 's1', {
      playerId: p1.playerId!,
      roundId,
      guessText: 'AB',
    });
    assert.ok(wrongLen.error);

    // Valid wrong guess accepted, notifies opponent, and blocks duplicate in same tick
    const wrongWord = 'Z'.repeat(wordLength);
    const firstGuess = (await service.handleGuess(server, 's1', {
      playerId: p1.playerId!,
      roundId,
      guessText: wrongWord,
    })) as { accepted?: boolean; isCorrect?: boolean; error?: string };
    assert.equal(firstGuess.accepted, true);
    assert.equal(firstGuess.isCorrect, false);
    assert.ok(emitted.some((e) => e.target === 's2' && e.event === 'opponentSubmitted'));

    const dupGuess = await service.handleGuess(server, 's1', {
      playerId: p1.playerId!,
      roundId,
      guessText: wrongWord,
    });
    assert.equal(dupGuess.error, 'Duplicate submission in current tick');

    // Read internal word to verify correct guess wins round
    const match = (service as any).matches.get(matchId);
    const secretWord = match.currentRound.word;

    const winningGuess = (await service.handleGuess(server, 's2', {
      playerId: p2.playerId!,
      roundId,
      guessText: secretWord,
    })) as { accepted?: boolean; isCorrect?: boolean; error?: string };
    assert.equal(winningGuess.accepted, true);
    assert.equal(winningGuess.isCorrect, true);

    const roundEnd = emitted.find((e) => e.event === 'roundEnd');
    assert.ok(roundEnd);
    assert.equal(roundEnd.payload.winner, p2.playerId);
    assert.equal(roundEnd.payload.revealedWord, secretWord);
  });

  it('supports disconnect grace period and seamless rejoinMatch', async () => {
    const { prisma } = createMockPrisma();
    const service = new GameService(prisma);
    services.push(service);
    const { server, emitted, socketsMap } = createMockServer(['s1', 's2', 's1-new']);

    const p1 = await service.joinLobby(server, 's1', 'Alice');
    const p2 = await service.joinLobby(server, 's2', 'Bob');
    const matchId = p2.matchId!;

    socketsMap.delete('s1');
    service.handleDisconnect(server, 's1');

    assert.ok(emitted.some((e) => e.target === 's2' && e.event === 'opponentDisconnected'));

    const rejoined = await service.rejoinMatch(server, 's1-new', {
      matchId,
      playerId: p1.playerId!,
      sessionToken: p1.sessionToken!,
    });
    assert.equal(rejoined.status, 'rejoined');
    assert.equal(rejoined.opponent, 'Bob');
    assert.ok(emitted.some((e) => e.target === 's2' && e.event === 'opponentReconnected'));
  });

  it('forfeits immediately and notifies opponent when a player leaves a match', async () => {
    const { prisma } = createMockPrisma();
    const service = new GameService(prisma);
    services.push(service);
    const { server, emitted } = createMockServer(['s1', 's2']);

    const p1 = await service.joinLobby(server, 's1', 'Alice');
    const p2 = await service.joinLobby(server, 's2', 'Bob');
    const matchId = p2.matchId!;

    const leftRes = await service.leaveMatch(server, 's1', {
      matchId,
      playerId: p1.playerId!,
      sessionToken: p1.sessionToken!,
    });
    assert.equal(leftRes.status, 'left');

    const matchEnd = emitted.find((e) => e.event === 'matchEnd');
    assert.ok(matchEnd);
    assert.equal(matchEnd.payload.winner, p2.playerId);
    assert.equal(matchEnd.payload.forfeit, true);
    assert.equal(matchEnd.payload.forfeitReason, 'left');
    assert.equal(matchEnd.payload.canRematch, false);
  });
});

describe('PrismaService retry queue', () => {
  it('queues failed writes and flushes them in FIFO order when DB recovers', async () => {
    const prisma = new PrismaService();
    const executed: string[] = [];
    let shouldFail = true;

    await prisma.enqueueWrite('first', async () => {
      if (shouldFail) throw new Error('DB offline');
      executed.push('first');
    });

    await prisma.enqueueWrite('second', async () => {
      executed.push('second');
    });

    assert.equal(prisma.getPendingWriteCount(), 2);
    assert.deepEqual(executed, []);

    shouldFail = false;
    await prisma.flushRetryQueue();

    assert.equal(prisma.getPendingWriteCount(), 0);
    assert.deepEqual(executed, ['first', 'second']);
  });
});
