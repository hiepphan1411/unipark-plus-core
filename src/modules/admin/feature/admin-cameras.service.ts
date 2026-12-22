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
import { isAxiosError } from 'axios';
import { firstValueFrom } from 'rxjs';
import { AdminCameraRepository } from '../data-access/admin-camera.repository';
import {
  AdminCameraDto,
  CameraScanItemDto,
  CameraScanResultDto,
  CameraScanStatus,
  CreateCameraDto,
  ScannedDeviceDto,
  UpdateCameraDto,
} from '../dto/admin-cameras.dto';
import { AdminErrorMessage } from '../util/admin.constants';
import { AdminAuditService } from './admin-audit.service';
import { CameraConfig } from '../../vehicle-checkin/data-access/camera-config.entity';
import {
  isPrivateIpv4,
  toReachableCameraUrl,
  withCameraIp,
} from '../../vehicle-checkin/util/camera-url.util';
import { CameraType } from '../../vehicle-checkin/util/vehicle-checkin.constants';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';

const SNAPSHOT_TIMEOUT_MS = 6000;
// Dài hơn thời gian gateway chờ PowerShell (8s) để nhận được lỗi rõ ràng từ gateway
const SCAN_TIMEOUT_MS = 10_000;

interface GatewayDevices {
  hotspotOn: boolean;
  devices: ScannedDeviceDto[];
}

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
    deviceName: camera.deviceName ?? null,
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
      deviceName: dto.deviceName?.trim() || null,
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
    if (dto.deviceName !== undefined)
      camera.deviceName = dto.deviceName.trim() || null;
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

  // Hotspot cấp IP mới mỗi lần bật nên tìm lại theo tên thiết bị. Chỉ thay phần IP trong URL, camera
  // không thấy thì giữ nguyên để không mất cấu hình đang chạy.
  async scan(actor: RequestUser): Promise<CameraScanResultDto> {
    const devices = await this.fetchHotspotDevices();
    const ipByName = new Map(devices.map((d) => [d.name.toLowerCase(), d.ip]));
    const cameras: CameraScanItemDto[] = [];

    for (const camera of await this.repository.findAll()) {
      if (!camera.deviceName) continue;
      const ip = ipByName.get(camera.deviceName.toLowerCase()) ?? null;
      const status = ip
        ? await this.applyCameraIp(camera, ip)
        : CameraScanStatus.NOT_FOUND;
      cameras.push({
        cameraId: camera.id,
        cameraCode: camera.cameraCode,
        deviceName: camera.deviceName,
        status,
        ip,
      });
    }

    const updated = cameras.filter(
      (c) => c.status === CameraScanStatus.UPDATED,
    );
    if (updated.length > 0) {
      void this.audit.log(
        actor,
        `quét IP camera: ${updated.map((c) => `${c.cameraCode} ${c.ip}`).join(', ')}`,
      );
    }
    return { cameras, devices };
  }

  private async applyCameraIp(
    camera: CameraConfig,
    ip: string,
  ): Promise<CameraScanStatus> {
    const captureUrl = withCameraIp(camera.ipCamera, ip, '/capture');
    // Camera biển số không có stream - chỉ tự thêm cho vai trò có dùng tới
    const hasStream =
      Boolean(camera.streamUrl) ||
      camera.type === CameraType.FACE ||
      camera.type === CameraType.SURVEILLANCE;
    const streamUrl = hasStream
      ? withCameraIp(camera.streamUrl, ip, ':81/stream')
      : null;
    if (
      captureUrl === camera.ipCamera &&
      streamUrl === (camera.streamUrl ?? null)
    ) {
      return CameraScanStatus.UNCHANGED;
    }
    camera.ipCamera = captureUrl;
    camera.streamUrl = streamUrl;
    await this.repository.save(camera);
    return CameraScanStatus.UPDATED;
  }

  private async fetchHotspotDevices(): Promise<ScannedDeviceDto[]> {
    const proxyBase = this.configService.get<string>('CAMERA_PROXY_URL');
    if (!proxyBase) {
      throw new BadRequestException(AdminErrorMessage.CAMERA_SCAN_NO_GATEWAY);
    }
    let data: GatewayDevices;
    try {
      const response = await firstValueFrom(
        this.httpService.get<GatewayDevices>(
          `${proxyBase.replace(/\/+$/, '')}/devices`,
          {
            timeout: SCAN_TIMEOUT_MS,
            headers: { 'ngrok-skip-browser-warning': '1' },
          },
        ),
      );
      data = response.data;
    } catch (error) {
      this.logger.warn(`Quét camera thất bại: ${(error as Error).message}`);
      // Gateway bản cũ coi "devices" là một IP sai nên trả 400
      const outdated = isAxiosError(error) && error.response?.status === 400;
      throw new ServiceUnavailableException(
        outdated
          ? AdminErrorMessage.CAMERA_SCAN_GATEWAY_OUTDATED
          : AdminErrorMessage.CAMERA_SCAN_UNREACHABLE,
      );
    }
    if (!Array.isArray(data?.devices)) {
      throw new ServiceUnavailableException(
        AdminErrorMessage.CAMERA_SCAN_UNREACHABLE,
      );
    }
    if (!data.hotspotOn) {
      throw new ServiceUnavailableException(
        AdminErrorMessage.CAMERA_SCAN_HOTSPOT_OFF,
      );
    }
    return data.devices
      .filter((d) => typeof d.name === 'string' && isPrivateIpv4(d.ip))
      .map(({ name, ip }) => ({ name, ip }));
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
