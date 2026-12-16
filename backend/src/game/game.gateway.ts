import {
  WebSocketGateway,
  WebSocketServer,
  SubscribeMessage,
  OnGatewayDisconnect,
  ConnectedSocket,
  MessageBody,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { GameService } from './game.service';

@WebSocketGateway({ cors: { origin: '*' } })
export class GameGateway implements OnGatewayDisconnect {
  @WebSocketServer()
  server: Server;

  constructor(private readonly gameService: GameService) {}

  @SubscribeMessage('joinLobby')
  async handleJoinLobby(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { username: string },
  ) {
    return this.gameService.joinLobby(this.server, client.id, payload?.username);
  }

  @SubscribeMessage('leaveLobby')
  handleLeaveLobby(@ConnectedSocket() client: Socket) {
    return this.gameService.leaveLobby(client.id);
  }

  @SubscribeMessage('createRoom')
  async handleCreateRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { username: string },
  ) {
    return this.gameService.createRoom(this.server, client.id, payload?.username);
  }

  @SubscribeMessage('joinRoom')
  async handleJoinRoom(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { username: string; code: string },
  ) {
    return this.gameService.joinRoom(this.server, client.id, payload?.username, payload?.code);
  }

  @SubscribeMessage('startBotMatch')
  async handleStartBotMatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { username: string },
  ) {
    return this.gameService.startBotMatch(this.server, client.id, payload?.username);
  }

  @SubscribeMessage('rejoinMatch')
  async handleRejoinMatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { matchId: string; playerId: string; sessionToken: string },
  ) {
    return this.gameService.rejoinMatch(this.server, client.id, payload);
  }

  @SubscribeMessage('requestRematch')
  async handleRequestRematch(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { matchId: string; playerId: string; sessionToken: string },
  ) {
    return this.gameService.requestRematch(this.server, client.id, payload);
  }

  @SubscribeMessage('submitGuess')
  async handleSubmitGuess(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { playerId: string; roundId: string; guessText: string; timestamp?: number },
  ) {
    return this.gameService.handleGuess(this.server, client.id, payload);
  }

  @SubscribeMessage('leaveMatch')
  async handleLeaveMatch(
    @ConnectedSocket() client: Socket,
    @MessageBody() payload: { matchId: string; playerId: string; sessionToken: string },
  ) {
    return this.gameService.leaveMatch(this.server, client.id, payload);
  }

  handleDisconnect(client: Socket) {
    this.gameService.handleDisconnect(this.server, client.id);
  }
}
