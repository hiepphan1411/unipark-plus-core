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
import type { DevFlowEvent } from '../dto/dev-parking-flow.dto';

// Tiến trình + log của trang "Test luồng gửi xe" (web, chỉ ADMIN). Gửi riêng cho đúng admin đã
// bấm chạy (theo userId trong JWT), client lọc tiếp theo runId của lần chạy đó.
@WebSocketGateway({
  namespace: '/ws/dev-flow',
  cors: { origin: true, credentials: true },
})
export class DevParkingFlowGateway
  implements OnGatewayConnection, OnGatewayDisconnect
{
  private readonly logger = new Logger(DevParkingFlowGateway.name);
  private readonly socketsByUserId = new Map<number, Set<Socket>>();
  private readonly userIdBySocket = new WeakMap<Socket, number>();

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const payload = await this.authenticate(client);
    if (!payload || payload.role !== UserRole.ADMIN) {
      client.disconnect(true);
      return;
    }
    this.userIdBySocket.set(client, payload.sub);
    const sockets = this.socketsByUserId.get(payload.sub) ?? new Set<Socket>();
    sockets.add(client);
    this.socketsByUserId.set(payload.sub, sockets);
  }

  handleDisconnect(client: Socket): void {
    const userId = this.userIdBySocket.get(client);
    if (userId === undefined) {
      return;
    }
    const sockets = this.socketsByUserId.get(userId);
    sockets?.delete(client);
    if (sockets?.size === 0) {
      this.socketsByUserId.delete(userId);
    }
  }

  emit(adminUserId: number, event: DevFlowEvent): void {
    for (const socket of this.socketsByUserId.get(adminUserId) ?? []) {
      socket.emit('dev-flow:event', event);
    }
  }

  private async authenticate(
    client: Socket,
  ): Promise<AccessTokenPayload | null> {
    const auth = client.handshake.auth as { token?: string } | undefined;
    const header = client.handshake.headers.authorization;
    const token =
      auth?.token ??
      (header?.startsWith('Bearer ') ? header.slice('Bearer '.length) : null);
    if (!token) {
      return null;
    }
    try {
      return await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });
    } catch (error) {
      this.logger.warn(
        `Dev flow socket auth rejected: ${(error as Error).message}`,
      );
      return null;
    }
  }
}
