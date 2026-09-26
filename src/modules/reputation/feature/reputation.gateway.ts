import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import {
  OnGatewayConnection,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import type { Namespace, Socket } from 'socket.io';
import type { AccessTokenPayload } from '../../auth/feature/token.service';
import { UserRole } from '../../auth/util/auth.constants';
import { ReputationComplaint } from '../data-access/reputation-complaint.entity';
import { StaffComplaintResponseDto } from '../dto/complaint-response.dto';
import { AdminReputationEventResponseDto } from '../dto/reputation-event-response.dto';
import {
  REPUTATION_WS_EVENTS,
  REPUTATION_WS_NAMESPACE,
  REPUTATION_WS_STAFF_ROOM,
} from '../util/reputation.constants';
import { toStaffComplaintResponseDto } from '../util/reputation.mapper';

export interface ViolationNewEvent {
  event: AdminReputationEventResponseDto;
  complaint: StaffComplaintResponseDto;
}

const STAFF_ROLES: readonly UserRole[] = [UserRole.SECURITY, UserRole.ADMIN];

// Realtime chỉ cho màn bảo vệ trên Web Admin - việc cần xử lý ngay (vi phạm, khiếu nại)
// SV/GV không kết nối: điểm đổi đã có push VIOLATION_DETECTED/COMPLAINT_RESOLVED, màn tự tải lại khi mở
@WebSocketGateway({
  namespace: REPUTATION_WS_NAMESPACE,
  cors: { origin: true, credentials: true },
})
export class ReputationGateway implements OnGatewayConnection {
  private readonly logger = new Logger(ReputationGateway.name);

  @WebSocketServer()
  private readonly server!: Namespace;

  constructor(
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async handleConnection(client: Socket): Promise<void> {
    const payload = await this.authenticate(client);
    if (!payload || !STAFF_ROLES.includes(payload.role)) {
      client.disconnect(true);
      return;
    }
    await client.join(REPUTATION_WS_STAFF_ROOM);
  }

  emitViolation(payload: ViolationNewEvent): void {
    this.toStaff(REPUTATION_WS_EVENTS.VIOLATION_NEW, payload);
  }

  emitComplaintCreated(complaint: ReputationComplaint): void {
    this.toStaff(
      REPUTATION_WS_EVENTS.COMPLAINT_NEW,
      toStaffComplaintResponseDto(complaint),
    );
  }

  // Bảo vệ khác đang mở cùng màn thấy khiếu nại đã có người xử lý, tránh bấm trùng
  emitComplaintUpdated(complaint: ReputationComplaint): void {
    this.toStaff(
      REPUTATION_WS_EVENTS.COMPLAINT_UPDATED,
      toStaffComplaintResponseDto(complaint),
    );
  }

  private toStaff(event: string, payload: unknown): void {
    this.server?.to(REPUTATION_WS_STAFF_ROOM).emit(event, payload);
  }

  private async authenticate(
    client: Socket,
  ): Promise<AccessTokenPayload | null> {
    const token = this.extractToken(client);
    if (!token) {
      return null;
    }
    try {
      return await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });
    } catch (error) {
      this.logger.warn(
        `Reputation socket auth rejected: ${(error as Error).message}`,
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
