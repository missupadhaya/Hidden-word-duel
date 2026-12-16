import { Controller, Get } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller('api')
export class GameController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('health')
  async getHealth() {
    let dbHealthy = false;
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      dbHealthy = true;
      this.prisma.isConnected = true;
    } catch {
      dbHealthy = false;
      this.prisma.isConnected = false;
    }

    return {
      status: 'ok',
      dbConnected: dbHealthy,
      pendingWrites: this.prisma.getPendingWriteCount(),
    };
  }

  @Get('leaderboard')
  async getLeaderboard() {
    try {
      const players = await this.prisma.player.findMany({
        where: { isBot: false },
        orderBy: [{ totalWins: 'desc' }, { createdAt: 'asc' }],
        take: 15,
        select: {
          id: true,
          username: true,
          totalWins: true,
          _count: {
            select: {
              matchesAsP1: true,
              matchesAsP2: true,
              roundsWon: true,
            },
          },
        },
      });

      return players.map((p) => ({
        id: p.id,
        username: p.username,
        totalWins: p.totalWins,
        matchesPlayed: p._count.matchesAsP1 + p._count.matchesAsP2,
        roundsWon: p._count.roundsWon,
      }));
    } catch {
      return [];
    }
  }

  @Get('matches')
  async getRecentMatches() {
    try {
      const matches = await this.prisma.match.findMany({
        where: { status: 'completed' },
        orderBy: { updatedAt: 'desc' },
        take: 15,
        include: {
          player1: { select: { id: true, username: true, isBot: true } },
          player2: { select: { id: true, username: true, isBot: true } },
          winner: { select: { id: true, username: true } },
          _count: { select: { rounds: true } },
        },
      });

      return matches.map((m) => ({
        id: m.id,
        player1: m.player1.username,
        player2: m.player2.username,
        isBotMatch: m.player1.isBot || m.player2.isBot,
        score1: m.score1,
        score2: m.score2,
        winner: m.winner?.username ?? null,
        roundsPlayed: m._count.rounds,
        completedAt: m.updatedAt,
      }));
    } catch {
      return [];
    }
  }
}
