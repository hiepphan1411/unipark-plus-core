import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { OtpCode } from './otp-code.entity';
import { OtpPurpose } from '../util/auth.constants';

@Injectable()
export class OtpCodeRepository {
  constructor(
    @InjectRepository(OtpCode)
    private readonly repository: Repository<OtpCode>,
  ) {}

  create(data: Partial<OtpCode>): Promise<OtpCode> {
    const entity = this.repository.create(data);
    return this.repository.save(entity);
  }

  findLatestActive(
    userId: number,
    purpose: OtpPurpose,
  ): Promise<OtpCode | null> {
    return this.repository.findOne({
      where: { userId, purpose, used: false },
      order: { createdAt: 'DESC' },
    });
  }

  save(otp: OtpCode): Promise<OtpCode> {
    return this.repository.save(otp);
  }

  // Vô hiệu mọi OTP cùng (userId, purpose) còn hiệu lực trước khi sinh mã mới - tránh trường
  // hợp có nhiều OTP "đang sống" cùng lúc gây mơ hồ khi xác thực (gửi lại OTP phải huỷ mã cũ).
  async invalidateAllActive(
    userId: number,
    purpose: OtpPurpose,
  ): Promise<void> {
    await this.repository.update(
      { userId, purpose, used: false },
      { used: true },
    );
  }
}
