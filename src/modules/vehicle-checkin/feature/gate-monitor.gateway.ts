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
import { UserRole } from '../../auth/util/auth.constants';
import {
  GateEntryAttemptPayload,
  ManualOverridePressedPayload,
} from '../dto/gate-monitor-event.dto';

// Namespace riêng cho màn "Giám sát cổng vào" của bảo vệ - khác WalletGateway ở chỗ broadcast
// cho MỌI client đang xem màn (không map theo userId) vì đây là 1 màn giám sát dùng chung,
// không phải dữ liệu riêng từng người dùng. Chỉ role SECURITY/ADMIN được kết nối.
@WebSocketGateway({
  namespace: '/ws/gate-monitor',
  cors: { origin: true, credentials: true },
})
export class GateMonitorGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(GateMonitorGateway.name);
  private readonly sockets = new Set<Socket>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const role = await this.authenticate(client);
    if (role !== UserRole.SECURITY && role !== UserRole.ADMIN) {
      client.disconnect(true);
      return;
    }

    this.sockets.add(client);
    this.logger.log(`Gate monitor socket connected (role=${role})`);
  }

  handleDisconnect(client: Socket): void {
    this.sockets.delete(client);
  }

  broadcastEntryAttempt(payload: GateEntryAttemptPayload): void {
    for (const socket of this.sockets) {
      socket.emit('gate:entry-attempt', payload);
    }
  }

  broadcastManualOverridePressed(
    payload: ManualOverridePressedPayload,
  ): void {
    for (const socket of this.sockets) {
      socket.emit('gate:manual-override-pressed', payload);
    }
  }

  private async authenticate(client: Socket): Promise<string | null> {
    const token = this.extractToken(client);
    if (!token) {
      return null;
    }

    try {
      const payload = await this.jwtService.verifyAsync<AccessTokenPayload>(
        token,
        { secret: this.configService.get<string>('JWT_ACCESS_SECRET') },
      );
      return payload.role;
    } catch (error) {
      this.logger.warn(
        `Gate monitor socket auth rejected: ${(error as Error).message}`,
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
