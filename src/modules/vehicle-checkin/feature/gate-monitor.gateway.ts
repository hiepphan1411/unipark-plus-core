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
  GateBarrierClosedPayload,
  GateEntryAttemptPayload,
  GateExitAttemptPayload,
  GateFlowEventPayload,
} from '../dto/gate-monitor-event.dto';
import { ParkingSlotStatusDto } from '../dto/parking-slot.dto';
import type {
  WalkInDetectionDto,
  WalkInFlowEventPayload,
  WalkInResultPayload,
} from '../dto/walk-in.dto';

// Namespace phục vụ màn hình gộp checkin/checkout của bảo vệ (2 cột trái/phải theo cặp camera
// vào/ra của 1 gate) - broadcast cho MỌI client đang xem màn (không map theo userId) vì đây là
// 1 màn giám sát dùng chung, không phải dữ liệu riêng từng người dùng. Chỉ role SECURITY/ADMIN
// được kết nối.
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
    this.logger.log(
      `Gate monitor socket connected (role=${role}, socketCount=${this.sockets.size})`,
    );
  }

  handleDisconnect(client: Socket): void {
    this.sockets.delete(client);
    this.logger.log(
      `Gate monitor socket disconnected (socketCount=${this.sockets.size})`,
    );
  }

  broadcastEntryAttempt(payload: GateEntryAttemptPayload): void {
    const socketCount = this.sockets.size;
    const imageLength = payload.entryImage?.length ?? 0;
    const logMessage =
      `Broadcast gate:entry-attempt socketCount=${socketCount} ` +
      `outcome=${payload.outcome} cardUid=${payload.cardUid ?? '-'} ` +
      `hasImage=${imageLength > 0} imageLength=${imageLength}`;
    if (socketCount === 0) {
      this.logger.warn(logMessage);
    } else {
      this.logger.log(logMessage);
    }
    for (const socket of this.sockets) {
      socket.emit('gate:entry-attempt', payload);
    }
  }

  broadcastExitAttempt(payload: GateExitAttemptPayload): void {
    for (const socket of this.sockets) {
      socket.emit('gate:exit-attempt', payload);
    }
  }

  broadcastFlowEvent(payload: GateFlowEventPayload): void {
    for (const socket of this.sockets) {
      socket.emit('gate:flow-event', payload);
    }
  }

  // ===== Khách vãng lai (màn "Khách vãng lai" dùng chung namespace với giám sát cổng) =====
  broadcastWalkInFlowEvent(payload: WalkInFlowEventPayload): void {
    for (const socket of this.sockets) {
      socket.emit('walkin:flow-event', payload);
    }
  }

  broadcastWalkInResult(payload: WalkInResultPayload): void {
    for (const socket of this.sockets) {
      socket.emit('walkin:result', payload);
    }
  }

  broadcastWalkInDetection(payload: WalkInDetectionDto): void {
    for (const socket of this.sockets) {
      socket.emit('walkin:detection', payload);
    }
  }

  broadcastSlots(payload: ParkingSlotStatusDto): void {
    for (const socket of this.sockets) {
      socket.emit('gate:slots', payload);
    }
  }

  broadcastBarrierClosed(payload: GateBarrierClosedPayload): void {
    for (const socket of this.sockets) {
      socket.emit('gate:barrier-closed', payload);
    }
  }

  /** Báo cho màn "Ra bãi" biết khách vãng lai vừa quét QR SePay chuyển khoản đủ tiền, để tự
   * chuyển UI từ "đang chờ thanh toán" sang "đã thanh toán" mà không cần tải lại trang. */
  broadcastCheckoutPaymentConfirmed(payload: {
    sessionId: string;
    referenceCode: string;
    exitPlate: string;
  }): void {
    for (const socket of this.sockets) {
      socket.emit('checkout:payment-confirmed', payload);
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
