import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { AdminCameraRepository } from '../data-access/admin-camera.repository';
import {
  AdminCameraDto,
  CreateCameraDto,
  UpdateCameraDto,
} from '../dto/admin-cameras.dto';
import { AdminErrorMessage } from '../util/admin.constants';
import { AdminAuditService } from './admin-audit.service';
import { CameraConfig } from '../../vehicle-checkin/data-access/camera-config.entity';
import { toReachableCameraUrl } from '../../vehicle-checkin/util/camera-url.util';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

const SNAPSHOT_TIMEOUT_MS = 6000;

// ROI lưu ở cột text roi_region dạng JSON {"points": [[x, y], ...]} - AI service đọc cùng định dạng
function parseRoi(value: string | null | undefined): [number, number][] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as { points?: [number, number][] };
    return Array.isArray(parsed.points) ? parsed.points : [];
  } catch {
    return [];
  }
}

function serializeRoi(points: [number, number][]): string | null {
  if (points.length === 0) return null;
  const valid =
    points.length >= 3 &&
    points.every(
      (p) =>
        Array.isArray(p) &&
        p.length === 2 &&
        p.every((v) => typeof v === 'number' && v >= 0 && v <= 1),
    );
  if (!valid) throw new BadRequestException(AdminErrorMessage.ROI_INVALID);
  const rounded = points.map(([x, y]) => [
    Math.round(x * 10000) / 10000,
    Math.round(y * 10000) / 10000,
  ]);
  return JSON.stringify({ points: rounded });
}

function toCameraDto(
  camera: CameraConfig,
  violationCount: number,
): AdminCameraDto {
  return {
    id: camera.id,
    cameraCode: camera.cameraCode,
    type: camera.type,
    gateId: camera.gateId ?? null,
    ipCamera: camera.ipCamera ?? null,
    streamUrl: camera.streamUrl ?? null,
    angleThreshold: camera.angleThreshold ?? null,
    roi: parseRoi(camera.roiRegion),
    violationCount,
    createdAt: camera.createdAt,
    updatedAt: camera.updatedAt,
  };
}

@Injectable()
export class AdminCamerasService {
  private readonly logger = new Logger(AdminCamerasService.name);

  constructor(
    private readonly repository: AdminCameraRepository,
    private readonly httpService: HttpService,
    private readonly audit: AdminAuditService,
    private readonly configService: ConfigService,
  ) {}

  async list(): Promise<AdminCameraDto[]> {
    const [cameras, counts] = await Promise.all([
      this.repository.findAll(),
      this.repository.violationCounts(),
    ]);
    return cameras.map((c) => toCameraDto(c, counts.get(c.id) ?? 0));
  }

  async create(
    dto: CreateCameraDto,
    actor: RequestUser,
  ): Promise<AdminCameraDto> {
    const cameraCode = dto.cameraCode.trim().toUpperCase();
    if (await this.repository.codeTaken(cameraCode)) {
      throw new ConflictException(AdminErrorMessage.CAMERA_CODE_TAKEN);
    }
    const camera = Object.assign(new CameraConfig(), {
      cameraCode,
      type: dto.type,
      gateId: dto.gateId?.trim() || null,
      ipCamera: dto.ipCamera?.trim() || null,
      streamUrl: dto.streamUrl?.trim() || null,
      angleThreshold: dto.angleThreshold ?? null,
      roiRegion: serializeRoi(dto.roi ?? []),
    });
    const saved = await this.repository.save(camera);
    void this.audit.log(actor, `thêm camera ${saved.cameraCode}`);
    return toCameraDto(saved, 0);
  }

  async update(
    id: string,
    dto: UpdateCameraDto,
    actor: RequestUser,
  ): Promise<AdminCameraDto> {
    const camera = await this.requireCamera(id);
    if (dto.cameraCode !== undefined) {
      const cameraCode = dto.cameraCode.trim().toUpperCase();
      if (
        cameraCode !== camera.cameraCode &&
        (await this.repository.codeTaken(cameraCode, id))
      ) {
        throw new ConflictException(AdminErrorMessage.CAMERA_CODE_TAKEN);
      }
      camera.cameraCode = cameraCode;
    }
    if (dto.type !== undefined) camera.type = dto.type;
    if (dto.gateId !== undefined) camera.gateId = dto.gateId.trim() || null;
    if (dto.ipCamera !== undefined)
      camera.ipCamera = dto.ipCamera.trim() || null;
    if (dto.streamUrl !== undefined)
      camera.streamUrl = dto.streamUrl.trim() || null;
    if (dto.angleThreshold !== undefined)
      camera.angleThreshold = dto.angleThreshold;
    if (dto.roi !== undefined) camera.roiRegion = serializeRoi(dto.roi);
    const saved = await this.repository.save(camera);
    void this.audit.log(actor, `cập nhật camera ${saved.cameraCode}`);
    const counts = await this.repository.violationCounts();
    return toCameraDto(saved, counts.get(id) ?? 0);
  }

  // Sổ uy tín append-only tham chiếu camera bằng FK RESTRICT - đã ghi vi phạm thì không xóa được
  async remove(id: string, actor: RequestUser): Promise<{ status: string }> {
    const camera = await this.requireCamera(id);
    if ((await this.repository.violationCounts()).get(id)) {
      throw new ConflictException(AdminErrorMessage.CAMERA_IN_USE);
    }
    await this.repository.remove(camera);
    void this.audit.log(actor, `xóa camera ${camera.cameraCode}`);
    return { status: 'deleted' };
  }

  // Trình duyệt không gọi thẳng được camera trong mạng nội bộ -> backend lấy ảnh hộ
  async snapshot(id: string): Promise<Buffer> {
    const camera = await this.requireCamera(id);
    if (!camera.ipCamera)
      throw new BadRequestException(AdminErrorMessage.CAMERA_NO_IP);
    const url = toReachableCameraUrl(
      camera.ipCamera,
      this.configService.get<string>('CAMERA_PROXY_URL'),
    );
    try {
      const response = await firstValueFrom(
        this.httpService.get<ArrayBuffer>(url, {
          responseType: 'arraybuffer',
          timeout: SNAPSHOT_TIMEOUT_MS,
          headers: { 'ngrok-skip-browser-warning': '1' },
        }),
      );
      return Buffer.from(response.data);
    } catch (error) {
      this.logger.warn(
        `Snapshot camera ${camera.cameraCode} thất bại: ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        AdminErrorMessage.CAMERA_UNREACHABLE,
      );
    }
  }

  private async requireCamera(id: string): Promise<CameraConfig> {
    const camera = await this.repository.findById(id);
    if (!camera)
      throw new NotFoundException(AdminErrorMessage.CAMERA_NOT_FOUND);
    return camera;
  }
}
