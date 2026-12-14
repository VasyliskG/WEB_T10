import { Logger, UseFilters } from '@nestjs/common';
import {
  BaseWsExceptionFilter,
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { Server, Socket } from 'socket.io';
import { parseAlertMessage, parseRoomId } from './dto/room.dto';

export interface GatewayStats {
  activeConnections: number;
  activeOrderRooms: number;
}

/**
 * Шлюз працює на тому ж порту, що й HTTP-сервер, шлях /socket.io.
 * Глобальні гарди (APP_GUARD), пайпи та фільтри з main.ts до шлюзів
 * не застосовуються: WebSocket-контекст Nest створюється без ApplicationConfig.
 * Тому фільтр підключено явно, а вхідні дані перевіряються вручну
 * (parseRoomId / parseAlertMessage).
 */
@UseFilters(new BaseWsExceptionFilter())
@WebSocketGateway({ cors: { origin: '*' } })
export class EventsGateway
  implements OnGatewayInit, OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(EventsGateway.name);

  @WebSocketServer()
  server: Server;

  afterInit(): void {
    this.logger.log(
      `EventsGateway initialized on port ${process.env.PORT ?? 3000}`,
    );
  }

  handleConnection(client: Socket): void {
    this.logger.log(
      `Клієнт підключився: ${client.id} (активних: ${this.server.sockets.sockets.size})`,
    );
  }

  handleDisconnect(client: Socket): void {
    this.logger.log(
      `Клієнт відключився: ${client.id} (активних: ${this.server.sockets.sockets.size})`,
    );
  }

  // ---------------------------------------------------------------------------
  // Рівень 1: ping/pong та широкомовлення
  // ---------------------------------------------------------------------------

  @SubscribeMessage('ping')
  handlePing(@ConnectedSocket() client: Socket): void {
    client.emit('pong', { timestamp: new Date().toISOString() });
  }

  @SubscribeMessage('broadcastNotification')
  handleBroadcast(
    @MessageBody() body: unknown,
    @ConnectedSocket() client: Socket,
  ): void {
    const message = parseAlertMessage(body);
    const data = {
      from: client.id,
      message,
      timestamp: new Date().toISOString(),
    };
    this.server.emit('globalAlert', data);
    this.logger.log(`globalAlert від ${client.id}: ${message}`);
  }

  // ---------------------------------------------------------------------------
  // Рівень 2: кімнати order_<orderId>
  // ---------------------------------------------------------------------------

  /** Повертає ack-відповідь і додатково шле подію joined */
  @SubscribeMessage('joinRoom')
  async handleJoinRoom(
    @MessageBody() body: unknown,
    @ConnectedSocket() client: Socket,
  ) {
    const roomId = parseRoomId(body);
    await client.join(roomId);
    this.logger.log(`Клієнт ${client.id} приєднався до кімнати: ${roomId}`);
    const response = {
      status: 'success',
      roomId,
      members: this.roomSize(roomId),
    };
    client.emit('joined', response);
    return response;
  }

  @SubscribeMessage('leaveRoom')
  async handleLeaveRoom(
    @MessageBody() body: unknown,
    @ConnectedSocket() client: Socket,
  ) {
    const roomId = parseRoomId(body);
    await client.leave(roomId);
    this.logger.log(`Клієнт ${client.id} вийшов з кімнати: ${roomId}`);
    const response = { status: 'success', roomId };
    client.emit('left', response);
    return response;
  }

  /** Адресна відправка лише сокетам кімнати. Повертає кількість отримувачів */
  emitToRoom(roomId: string, event: string, data: unknown): number {
    const recipients = this.roomSize(roomId);
    this.server.to(roomId).emit(event, data);
    this.logger.log(
      `Сповіщення надіслано в кімнату ${roomId} (${recipients} сокет.): ${JSON.stringify({ event, status: (data as { status?: string })?.status })}`,
    );
    return recipients;
  }

  getStats(): GatewayStats {
    // server може бути ще не ініціалізований, якщо SSE-запит прийшов раніше
    if (!this.server) {
      return { activeConnections: 0, activeOrderRooms: 0 };
    }
    let activeOrderRooms = 0;
    for (const room of this.server.sockets.adapter.rooms.keys()) {
      if (room.startsWith('order_')) activeOrderRooms++;
    }
    return {
      activeConnections: this.server.sockets.sockets.size,
      activeOrderRooms,
    };
  }

  private roomSize(roomId: string): number {
    return this.server.sockets.adapter.rooms.get(roomId)?.size ?? 0;
  }
}
