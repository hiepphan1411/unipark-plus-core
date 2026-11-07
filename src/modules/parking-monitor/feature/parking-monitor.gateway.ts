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
import type { ParkingViolationDto } from '../dto/parking-violation.dto';
import type { ZoneAlertDto, ZoneSnapshotDto } from '../dto/zone-snapshot.dto';
import {
  PARKING_MONITOR_WS_EVENTS,
  PARKING_MONITOR_WS_NAMESPACE,
  PARKING_MONITOR_WS_STAFF_ROOM,
} from '../util/parking-monitor.constants';

const STAFF_ROLES: readonly UserRole[] = [UserRole.SECURITY, UserRole.ADMIN];

// Màn "Giám sát đậu xe" của bảo vệ/admin. SV/GV không kết nối - họ nhận push + kênh thông báo sẵn có
@WebSocketGateway({
  namespace: PARKING_MONITOR_WS_NAMESPACE,
  cors: { origin: true, credentials: true },
})
export class ParkingMonitorGateway implements OnGatewayConnection {
  private readonly logger = new Logger(ParkingMonitorGateway.name);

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
    await client.join(PARKING_MONITOR_WS_STAFF_ROOM);
  }

  /** Có bảo vệ/admin đang mở màn giám sát (1 instance PM2 nên đếm phòng cục bộ là đủ). */
  hasViewers(): boolean {
    return (
      (this.server?.adapter?.rooms?.get(PARKING_MONITOR_WS_STAFF_ROOM)?.size ??
        0) > 0
    );
  }

  // Bỏ ảnh khỏi bản tin realtime (mỗi ảnh vài chục KB, chụp 5-10 giây/lần) - màn nào đang xem
  // vùng đó thì tự gọi GET .../snapshot để lấy ảnh mới
  emitSnapshot(snapshot: ZoneSnapshotDto): void {
    this.toStaff(PARKING_MONITOR_WS_EVENTS.ZONE_SNAPSHOT, {
      ...snapshot,
      overlayImage: null,
      birdseyeImage: null,
    });
  }

  emitViolation(violation: ParkingViolationDto): void {
    this.toStaff(PARKING_MONITOR_WS_EVENTS.VIOLATION_UPDATED, violation);
  }

  emitAlert(zoneId: string, zoneName: string, alert: ZoneAlertDto): void {
    this.toStaff(PARKING_MONITOR_WS_EVENTS.ZONE_ALERT, {
      zoneId,
      zoneName,
      ...alert,
    });
  }

  private toStaff(event: string, payload: unknown): void {
    this.server?.to(PARKING_MONITOR_WS_STAFF_ROOM).emit(event, payload);
  }

  private async authenticate(
    client: Socket,
  ): Promise<AccessTokenPayload | null> {
    const token =
      (client.handshake.auth?.['token'] as string | undefined) ??
      (typeof client.handshake.query?.['token'] === 'string'
        ? client.handshake.query['token']
        : undefined) ??
      client.handshake.headers.authorization?.replace(/^Bearer /, '');
    if (!token) return null;
    try {
      return await this.jwtService.verifyAsync<AccessTokenPayload>(token, {
        secret: this.configService.get<string>('JWT_ACCESS_SECRET'),
      });
    } catch (error) {
      this.logger.warn(
        `Parking monitor socket auth rejected: ${(error as Error).message}`,
      );
      return null;
    }
  }
}
