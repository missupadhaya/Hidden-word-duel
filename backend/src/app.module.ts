import { Module } from '@nestjs/common';
import { PrismaService } from './prisma/prisma.service';
import { GameService } from './game/game.service';
import { GameGateway } from './game/game.gateway';
import { GameController } from './game/game.controller';

@Module({
  imports: [],
  controllers: [GameController],
  providers: [PrismaService, GameService, GameGateway],
})
export class AppModule {}
