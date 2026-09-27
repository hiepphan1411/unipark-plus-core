import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayDisconnect,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import type { AccessTokenPayload } from '../../auth/feature/token.service';
import { UserRole } from '../../auth/util/auth.constants';
import { Transaction } from '../data-access/transaction.entity';
import { Wallet } from '../data-access/wallet.entity';
import { toTransactionResponseDto } from '../util/payment.mapper';

export interface WalletUpdateEvent {
  /** Chủ ví - admin đang theo dõi nhiều ví dựa vào đây để lọc. */
  userId: number;
  balance: string;
  transaction: ReturnType<typeof toTransactionResponseDto>;
}

// Namespace riêng cho cập nhật số dư ví theo thời gian thực. Client kết nối kèm access token
// (giống JWT dùng cho REST) qua `auth.token`, query `?token=` hoặc header Authorization.
@WebSocketGateway({
  namespace: '/ws/wallet',
  cors: { origin: true, credentials: true },
})
export class WalletGateway implements OnGatewayConnection, OnGatewayDisconnect {
  private readonly logger = new Logger(WalletGateway.name);
  private readonly socketsByUserId = new Map<number, Set<Socket>>();
  // Tránh phải ép kiểu `any` trên Socket.data - theo dõi userId của mỗi socket riêng.
  private readonly userIdBySocket = new WeakMap<Socket, number>();
  private readonly roleBySocket = new WeakMap<Socket, UserRole>();

  @WebSocketServer()
  private readonly server!: Namespace;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const payload = await this.authenticate(client);
    if (payload === null) {
      client.disconnect(true);
      return;
    }
    const userId = payload.sub;
    this.roleBySocket.set(client, payload.role);

    this.userIdBySocket.set(client, userId);
    const sockets = this.socketsByUserId.get(userId) ?? new Set<Socket>();
    sockets.add(client);
    this.socketsByUserId.set(userId, sockets);
    this.logger.log(`Wallet socket connected for user ${userId}`);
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

  emitWalletUpdate(
    userId: number,
    wallet: Wallet,
    transaction: Transaction,
  ): void {
    const payload: WalletUpdateEvent = {
      userId,
      balance: wallet.balance,
      transaction: toTransactionResponseDto(transaction),
    };
    for (const socket of this.socketsByUserId.get(userId) ?? []) {
      socket.emit('wallet:update', payload);
    }
    // Admin đang mở trang "Test nạp tiền" cho ví này (xem watchWallet)
    this.server?.to(watchRoom(userId)).emit('wallet:update', payload);
  }

  /**
   * CHỈ ADMIN: theo dõi ví của 1 user khác - trang "Test nạp tiền" của web nhận realtime lúc
   * SePay báo tiền vào mà không phải hỏi lại liên tục. Người dùng thường bị từ chối.
   */
  @SubscribeMessage('wallet:watch')
  watchWallet(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { userId?: number },
  ): { ok: boolean } {
    const userId = Number(body?.userId);
    if (
      this.roleBySocket.get(client) !== UserRole.ADMIN ||
      !Number.isInteger(userId)
    ) {
      return { ok: false };
    }
    void client.join(watchRoom(userId));
    return { ok: true };
  }

  @SubscribeMessage('wallet:unwatch')
  unwatchWallet(
    @ConnectedSocket() client: Socket,
    @MessageBody() body: { userId?: number },
  ): { ok: boolean } {
    void client.leave(watchRoom(Number(body?.userId)));
    return { ok: true };
  }

  private async authenticate(
    client: Socket,
  ): Promise<AccessTokenPayload | null> {
    const token = this.extractToken(client);
    if (!token) {
      return null;
    }

    try {
      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(
        token,
        { secret: this.configService.get<string>('JWT_ACCESS_SECRET') },
      );
      return payload;
    } catch (error) {
      this.logger.warn(
        `Wallet socket auth rejected: ${(error as Error).message}`,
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

function watchRoom(userId: number): string {
  return `watch:wallet:${userId}`;
}
