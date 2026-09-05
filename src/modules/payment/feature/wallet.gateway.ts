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
import { Transaction } from '../data-access/transaction.entity';
import { Wallet } from '../data-access/wallet.entity';
import { toTransactionResponseDto } from '../util/payment.mapper';

export interface WalletUpdateEvent {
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
  // Tránh phải ép kiểu `any` trên Socket.data — theo dõi userId của mỗi socket riêng.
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
    const sockets = this.socketsByUserId.get(userId);
    if (!sockets || sockets.size === 0) {
      return;
    }

    const payload: WalletUpdateEvent = {
      balance: wallet.balance,
      transaction: toTransactionResponseDto(transaction),
    };
    for (const socket of sockets) {
      socket.emit('wallet:update', payload);
    }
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
