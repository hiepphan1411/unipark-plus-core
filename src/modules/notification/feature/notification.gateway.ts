import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  OnGatewayDisconnect,
  WebSocketGateway,
} from '@nestjs/websockets';
import type { Socket } from 'socket.io';
import type { AccessTokenPayload } from '../../auth/feature/token.service';
import { NotificationResponseDto } from '../dto/notification-response.dto';
import {
  NOTIFICATION_WS_EVENT,
  NOTIFICATION_WS_NAMESPACE,
} from '../util/notification.constants';

export interface NotificationCreatedEvent {
  notification: NotificationResponseDto;
  /** Badge đỏ trên client - gửi kèm để app không phải gọi lại GET /notifications. */
  unreadCount: number;
}

// Namespace riêng cho thông báo real-time. Client kết nối kèm access token (cùng JWT với REST)
// qua `auth.token`, query `?token=` hoặc header Authorization - giống WalletGateway.
@WebSocketGateway({
  namespace: NOTIFICATION_WS_NAMESPACE,
  cors: { origin: true, credentials: true },
})
export class NotificationGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(NotificationGateway.name);
  private readonly socketsByUserId = new Map<number, Set<Socket>>();
  // Tránh phải ép kiểu `any` trên Socket.data - theo dõi userId của mỗi socket riêng.
  private readonly userIdBySocket = new WeakMap<Socket, number>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const userId = await this.authenticate(client);
    if (userId === null) {
      client.disconnect(true);
      return;
    }

    this.userIdBySocket.set(client, userId);
    const sockets = this.socketsByUserId.get(userId) ?? new Set<Socket>();
    sockets.add(client);
    this.socketsByUserId.set(userId, sockets);
    this.logger.log(`Notification socket connected for user ${userId}`);
  }

  handleDisconnect(client: Socket): void {
    const userId = this.userIdBySocket.get(client);
    if (userId === undefined) {
      return;
    }
    const sockets = this.socketsByUserId.get(userId);
    sockets?.delete(client);
    if (sockets && sockets.size === 0) {
      this.socketsByUserId.delete(userId);
    }
  }

  /** Trả về số socket đã nhận event - 0 nghĩa là user không mở app, chỉ còn trông vào push. */
  isConnected(userId: number): boolean {
    return (this.socketsByUserId.get(userId)?.size ?? 0) > 0;
  }

  emitNewNotification(
    userId: number,
    notification: NotificationResponseDto,
    unreadCount: number,
  ): number {
    const sockets = this.socketsByUserId.get(userId);
    if (!sockets || sockets.size === 0) {
      return 0;
    }

    const payload: NotificationCreatedEvent = { notification, unreadCount };
    for (const socket of sockets) {
      socket.emit(NOTIFICATION_WS_EVENT, payload);
    }
    return sockets.size;
  }

  private async authenticate(client: Socket): Promise<number | null> {
    const token = this.extractToken(client);
    if (!token) {
      return null;
    }

    try {
      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(
        token,
        { secret: this.configService.get<string>('JWT_ACCESS_SECRET') },
      );
      return payload.sub;
    } catch (error) {
      this.logger.warn(
        `Notification socket auth rejected: ${(error as Error).message}`,
      );
      return null;
    }
  }

  private extractToken(client: Socket): string | null {
    const authToken = client.handshake.auth?.['token'] as string | undefined;
    if (authToken) {
      return authToken;
    }

    const queryToken = client.handshake.query?.['token'];
    if (typeof queryToken === 'string') {
      return queryToken;
    }

    const header = client.handshake.headers.authorization;
    if (header?.startsWith('Bearer ')) {
      return header.slice('Bearer '.length);
    }

    return null;
  }
}
