import { Injectable, Logger, OnApplicationBootstrap } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import * as bcrypt from 'bcrypt';
import { User } from '../../auth/data-access/user.entity';
import { UserRole } from '../../auth/util/auth.constants';
import { VehicleCheckinRepository } from '../data-access/vehicle-checkin.repository';
import { Vehicle } from '../data-access/vehicle.entity';
import { RfidCard } from '../data-access/rfid-card.entity';
import { CameraConfig } from '../data-access/camera-config.entity';
import { CameraType } from '../util/vehicle-checkin.constants';

interface PresetCard {
  cardUid: string;
  plate: string;
  email: string;
  fullName: string;
  role: UserRole;
}

// Khop voi PRESET_VEHICLES trong unipark-plus-web/src/features/iot-simulator/models/iot-simulator.model.ts
// de trang IoT Simulator (cong cu upload anh thu cong thay CAM) test duoc ngay khong can seed tay.
const PRESET_CARDS: PresetCard[] = [
  {
    cardUid: 'RFID_ADMIN_01',
    plate: '59F1-987.65',
    email: 'master@unipark.edu.vn',
    fullName: 'Master Admin',
    role: UserRole.ADMIN,
  },
  {
    cardUid: 'RFID_STD_102',
    plate: '29A-123.45',
    email: 'sinhvien.demo@unipark.edu.vn',
    fullName: 'Nguyễn Văn An',
    role: UserRole.STUDENT,
  },
  {
    cardUid: 'RFID_LEC_205',
    plate: '30E-888.88',
    email: 'giangvien.demo@unipark.edu.vn',
    fullName: 'Trần Thị Bình',
    role: UserRole.LECTURER,
  },
  {
    cardUid: 'RFID_GUEST_99',
    plate: '51G-567.89',
    email: 'khach.demo@unipark.edu.vn',
    fullName: 'Lê Hoàng Cường',
    role: UserRole.STUDENT,
  },
];

@Injectable()
export class VehicleCheckinSeederService implements OnApplicationBootstrap {
  private readonly logger = new Logger(VehicleCheckinSeederService.name);

  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly vehicleCheckinRepository: VehicleCheckinRepository,
    private readonly configService: ConfigService,
  ) {}

  async onApplicationBootstrap() {
    this.logger.log('Checking demo RFID card/vehicle seed data...');
    for (const preset of PRESET_CARDS) {
      await this.seedPreset(preset);
    }
    await this.seedEntryCamera();
    await this.seedWalkInCameras();
  }

  /**
   * Camera cho luồng khách vãng lai - chỉ tạo dòng khi CHƯA có, sau đó chỉnh IP thẳng trong
   * camera_configs. Hiện bãi có 2 ESP32-CAM: 1 đọc biển dùng chung vào/ra (EXIT_GATE mặc định
   * trỏ cùng URL với ENTRY_GATE) + 1 khuôn mặt dùng chung vào/ra.
   */
  private async seedWalkInCameras(): Promise<void> {
    // Biến để trống trong .env là chuỗi rỗng - coi như chưa cấu hình
    const env = (key: string): string | null =>
      this.configService.get<string>(key) || null;
    const entryUrl = env('ENTRY_CAMERA_CAPTURE_URL');
    const presets: Array<{
      code: string;
      type: CameraType;
      captureUrl: string | null;
      streamUrl: string | null;
    }> = [
      {
        code: 'EXIT_GATE_CAM_01',
        type: CameraType.EXIT_GATE,
        captureUrl: env('EXIT_CAMERA_CAPTURE_URL') ?? entryUrl,
        streamUrl: null,
      },
      {
        code: 'FACE_CAM_01',
        type: CameraType.FACE,
        captureUrl: env('FACE_CAMERA_CAPTURE_URL'),
        streamUrl: env('FACE_CAMERA_STREAM_URL'),
      },
    ];

    for (const preset of presets) {
      try {
        if (await this.vehicleCheckinRepository.findCameraByType(preset.type)) {
          continue;
        }
        const camera = new CameraConfig();
        camera.cameraCode = preset.code;
        camera.type = preset.type;
        camera.ipCamera = preset.captureUrl;
        camera.streamUrl = preset.streamUrl;
        await this.vehicleCheckinRepository.saveCameraConfig(camera);
        this.logger.log(
          `>>> CameraConfig [${preset.code}] SEEDED (ipCamera: ${preset.captureUrl ?? 'chua cau hinh'}).`,
        );
      } catch (error) {
        this.logger.error(
          `Failed to seed CameraConfig ${preset.code}: ${(error as Error).message}`,
        );
      }
    }
  }

  private async seedPreset(preset: PresetCard) {
    try {
      const user = await this.findOrCreateUser(preset);
      await this.findOrCreateVehicle(preset, user.id);
      await this.findOrCreateCard(preset, user.id);
    } catch (error) {
      this.logger.error(
        `Failed to seed demo card [${preset.cardUid}]: ${(error as Error).message}`,
      );
    }
  }

  private async findOrCreateUser(preset: PresetCard): Promise<User> {
    const existing = await this.userRepository.findOne({
      where: { email: preset.email },
    });
    if (existing) {
      return existing;
    }

    const saltRounds =
      Number(this.configService.get<number>('BCRYPT_SALT_ROUNDS')) || 10;
    const passwordHash = await bcrypt.hash('@Demo123', saltRounds);

    const user = new User();
    user.email = preset.email;
    user.pwdHash = passwordHash;
    user.fullName = preset.fullName;
    user.role = preset.role;
    user.emailVerified = true;
    user.reputationPoint = 100;

    const saved = await this.userRepository.save(user);
    this.logger.log(
      `>>> Demo user [${preset.email}] SEEDED (Role: ${preset.role}).`,
    );
    return saved;
  }

  private async findOrCreateVehicle(
    preset: PresetCard,
    userId: number,
  ): Promise<void> {
    const existing = await this.vehicleCheckinRepository.findVehicleByPlate(
      preset.plate,
    );
    if (existing) {
      return;
    }

    const vehicle = new Vehicle();
    vehicle.plate = preset.plate;
    vehicle.ownerId = userId;
    await this.vehicleCheckinRepository.saveVehicle(vehicle);
    this.logger.log(`>>> Demo vehicle [${preset.plate}] SEEDED.`);
  }

  private async findOrCreateCard(
    preset: PresetCard,
    userId: number,
  ): Promise<void> {
    const existing = await this.vehicleCheckinRepository.findCardByUid(
      preset.cardUid,
    );
    if (existing) {
      return;
    }

    const card = new RfidCard();
    card.cardUid = preset.cardUid;
    card.userId = userId;
    card.isActive = true;
    await this.vehicleCheckinRepository.saveCard(card);
    this.logger.log(`>>> Demo RFID card [${preset.cardUid}] SEEDED.`);
  }

  private async seedEntryCamera(): Promise<void> {
    try {
      const existing = await this.vehicleCheckinRepository.findCameraByType(
        CameraType.ENTRY_GATE,
      );
      if (existing) {
        return;
      }

      const camera = new CameraConfig();
      camera.cameraCode = 'ENTRY_GATE_CAM_01';
      camera.type = CameraType.ENTRY_GATE;
      camera.ipCamera =
        this.configService.get<string>('ENTRY_CAMERA_CAPTURE_URL') ?? null;
      await this.vehicleCheckinRepository.saveCameraConfig(camera);
      this.logger.log(
        `>>> Demo CameraConfig [ENTRY_GATE_CAM_01] SEEDED (ipCamera: ${camera.ipCamera ?? 'chua cau hinh'}).`,
      );
    } catch (error) {
      this.logger.error(
        `Failed to seed entry CameraConfig: ${(error as Error).message}`,
      );
    }
  }
}
