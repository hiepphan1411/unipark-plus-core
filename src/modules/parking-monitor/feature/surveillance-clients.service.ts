import {
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpService } from '@nestjs/axios';
import { firstValueFrom } from 'rxjs';
import { toReachableCameraUrl } from '../../vehicle-checkin/util/camera-url.util';
import { ParkingMonitorErrorMessage } from '../util/parking-monitor.constants';

export type CaptureSize = 'svga' | 'uxga';

// --- Hợp đồng với AI service (snake_case như các endpoint /plate, /face sẵn có) ---

export interface AiCellConfig {
  index: number;
  row: number;
  col: number;
  polygon: [number, number][];
  heading_deg: number;
  disabled: boolean;
}

export interface AiZoneConfig {
  image_quad: [number, number][];
  length_cm: number;
  depth_cm: number;
  cells: AiCellConfig[];
  vehicle_length_cm: number;
  vehicle_width_cm: number;
  camera_foot_cm: [number, number] | null;
  detector: string;
  angle_gain: number;
  angle_tolerance_deg: number;
  return_overlay: boolean;
  blur_faces: boolean;
}

export interface AiVehicle {
  id: number;
  cls: string;
  confidence: number;
  bbox: [number, number, number, number];
  bbox_norm: [number, number, number, number];
  heading_deg: number;
  elongation: number;
  reliable: boolean;
  occluded: boolean;
  center_cm: [number, number];
  footprint_cm: [number, number][];
  cell_index: number | null;
  row: number | null;
  col: number | null;
  metrics: {
    d_theta: number;
    signed_dev: number;
    lateral: number;
    outside: number;
    neighbor: number;
    aisle: number;
    no_parking: boolean;
  } | null;
}

export interface AiAnalysis {
  success: boolean;
  message: string | null;
  detector_used: 'yolo' | 'background' | 'none';
  image_size: [number, number];
  vehicles: AiVehicle[];
  rows: {
    row: number;
    count: number;
    median_dev_deg: number | null;
    mad_deg: number | null;
  }[];
  brightness: number;
  overlay_image: string | null;
  birdseye_image: string | null;
  processing_time_ms: number;
}

export interface AiCalibration {
  homography: number[][];
  image_size: [number, number];
  birdseye_image: string;
  overlay_image: string;
  checks: { distance_cm: number; measured_cm: number; error_cm: number }[];
  max_error_cm: number | null;
}

export interface AiDrift {
  ok: boolean;
  message: string | null;
  shift_px: number | null;
  inliers: number;
  matches: number;
  suggested_quad: [number, number][] | null;
}

export interface AiPlate {
  success: boolean;
  plate_text: string | null;
  confidence: number | null;
  annotated_image: string | null;
}

function dataUriToBuffer(dataUri: string): Buffer {
  const comma = dataUri.indexOf(',');
  return Buffer.from(comma >= 0 ? dataUri.slice(comma + 1) : dataUri, 'base64');
}

export function bufferToDataUri(buffer: Buffer): string {
  return `data:image/jpeg;base64,${buffer.toString('base64')}`;
}

function jpegBlob(buffer: Buffer): Blob {
  return new Blob([new Uint8Array(buffer)], { type: 'image/jpeg' });
}

/** Lấy ảnh từ ESP32-CAM giám sát (firmware espcam_giamsat nhận ?size=svga|uxga&flash=0|1). */
@Injectable()
export class SurveillanceCameraClient {
  private readonly logger = new Logger(SurveillanceCameraClient.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  async capture(
    captureUrl: string,
    size: CaptureSize = 'svga',
    flash = false,
  ): Promise<Buffer> {
    const url = new URL(
      /^https?:\/\//i.test(captureUrl) ? captureUrl : `http://${captureUrl}`,
    );
    url.searchParams.set('size', size);
    if (flash) url.searchParams.set('flash', '1');
    const reachable = toReachableCameraUrl(
      url.toString(),
      this.configService.get<string>('CAMERA_PROXY_URL'),
    );
    try {
      const response = await firstValueFrom(
        this.httpService.get<ArrayBuffer>(reachable, {
          responseType: 'arraybuffer',
          timeout: size === 'uxga' ? 12000 : 8000,
          headers: { 'ngrok-skip-browser-warning': '1' },
        }),
      );
      return Buffer.from(response.data);
    } catch (error) {
      this.logger.warn(
        `Chụp ảnh giám sát thất bại (${reachable}): ${(error as Error).message}`,
      );
      throw new ServiceUnavailableException(
        ParkingMonitorErrorMessage.CAMERA_UNREACHABLE,
      );
    }
  }
}

@Injectable()
export class ParkingAiClient {
  private readonly logger = new Logger(ParkingAiClient.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly configService: ConfigService,
  ) {}

  private get baseUrl(): string {
    return this.configService.getOrThrow<string>('AI_SERVICE_URL');
  }

  private async post<T>(
    path: string,
    form: FormData,
    timeout: number,
  ): Promise<T> {
    try {
      const response = await firstValueFrom(
        this.httpService.post<T>(`${this.baseUrl}${path}`, form, { timeout }),
      );
      return response.data;
    } catch (error) {
      this.logger.error(`Gọi AI ${path} thất bại: ${(error as Error).message}`);
      throw new ServiceUnavailableException(
        ParkingMonitorErrorMessage.AI_UNAVAILABLE,
      );
    }
  }

  analyze(
    image: Buffer,
    config: AiZoneConfig,
    referenceImage: string | null,
  ): Promise<AiAnalysis> {
    const form = new FormData();
    form.append('image', jpegBlob(image), 'zone.jpg');
    form.append('config', JSON.stringify(config));
    if (referenceImage) {
      form.append(
        'reference',
        jpegBlob(dataUriToBuffer(referenceImage)),
        'reference.jpg',
      );
    }
    return this.post<AiAnalysis>('/api/v1/parking/analyze', form, 60000);
  }

  calibrate(
    image: Buffer,
    config: Omit<
      AiZoneConfig,
      | 'vehicle_length_cm'
      | 'vehicle_width_cm'
      | 'camera_foot_cm'
      | 'detector'
      | 'angle_gain'
      | 'angle_tolerance_deg'
      | 'return_overlay'
      | 'blur_faces'
    > & {
      check_segments: {
        a: [number, number];
        b: [number, number];
        distance_cm: number;
      }[];
    },
  ): Promise<AiCalibration> {
    const form = new FormData();
    form.append('image', jpegBlob(image), 'zone.jpg');
    form.append('config', JSON.stringify(config));
    return this.post<AiCalibration>('/api/v1/parking/calibrate', form, 30000);
  }

  drift(
    image: Buffer,
    referenceImage: string,
    imageQuad: [number, number][],
  ): Promise<AiDrift> {
    const form = new FormData();
    form.append('image', jpegBlob(image), 'zone.jpg');
    form.append(
      'reference',
      jpegBlob(dataUriToBuffer(referenceImage)),
      'reference.jpg',
    );
    form.append('image_quad', JSON.stringify(imageQuad));
    return this.post<AiDrift>('/api/v1/parking/drift', form, 30000);
  }

  /** Cắt vùng xe trên ảnh UXGA rồi đọc biển số - nhiều xe cùng khung nên phải cắt đúng xe. */
  recognizePlate(
    image: Buffer,
    bboxNorm: [number, number, number, number],
  ): Promise<AiPlate> {
    const form = new FormData();
    form.append('image', jpegBlob(image), 'vehicle.jpg');
    form.append('bbox_norm', JSON.stringify(bboxNorm));
    return this.post<AiPlate>('/api/v1/parking/plate', form, 30000);
  }
}
