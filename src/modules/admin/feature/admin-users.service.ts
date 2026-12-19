import { REPUTATION_POLICY } from '../../reputation/util/reputation-parameters.policy';
import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { SystemParametersService } from '../../system/feature/parameters/system-parameters.service';
import { ADMIN_POLICY } from '../util/admin-parameters.policy';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { AdminUserRepository } from '../data-access/admin-user.repository';
import {
  AccountSearchItemDto,
  AdminUserDetailDto,
  AdminUserItemDto,
  CreateUserDto,
  ListUsersQueryDto,
  UpdateUserDto,
} from '../dto/admin-users.dto';
import type { Paginated } from '../dto/admin-common.dto';
import { AdminErrorMessage } from '../util/admin.constants';
import { toAccountSearchItem, toAdminUserItem } from '../util/admin.mapper';
import { AdminAuditService } from './admin-audit.service';
import {
  User,
  USER_ID_NUMBER_UNIQUE_INDEX,
} from '../../auth/data-access/user.entity';
import { UserStatus } from '../../auth/util/auth.constants';
import { AuthService } from '../../auth/feature/auth.service';
import { TokenService } from '../../auth/feature/token.service';
import { SystemSettingsService } from '../../system/feature/settings/system-settings.service';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import { isUniqueViolation } from '../../../common/utils/db-error.util';

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly repository: AdminUserRepository,
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
    private readonly settingsService: SystemSettingsService,
    private readonly configService: ConfigService,
    private readonly audit: AdminAuditService,
    private readonly parameters: SystemParametersService,
  ) {}

  async list(query: ListUsersQueryDto): Promise<Paginated<AdminUserItemDto>> {
    const threshold = (await this.parameters.readPolicy(REPUTATION_POLICY))
      .improvementThreshold;
    const [users, total] = await this.repository.findPage(
      query,
      query.page,
      query.limit,
    );
    return {
      items: users.map((user) => toAdminUserItem(user, threshold)),
      total,
      page: query.page,
      limit: query.limit,
    };
  }

  async search(q: string): Promise<AccountSearchItemDto[]> {
    if (!q?.trim()) return [];
    const policy = await this.parameters.readPolicy(ADMIN_POLICY);
    const users = await this.repository.search(q, policy.accountSearchLimit);
    return users.map(toAccountSearchItem);
  }

  async detail(id: number): Promise<AdminUserDetailDto> {
    const user = await this.requireUser(id);
    const threshold = (await this.parameters.readPolicy(REPUTATION_POLICY))
      .improvementThreshold;
    const extras = await this.repository.detailExtras(id);
    return {
      ...toAdminUserItem(user, threshold),
      gender: user.gender,
      dateOfBirth: user.dateOfBirth,
      walletBalance: extras.walletBalance ?? '0.00',
      vehicles: extras.vehicles,
      rfidCards: extras.rfidCards,
      stats: {
        totalSessions: extras.totalSessions,
        inLot: extras.inLot,
        violations30d: extras.violations30d,
        violationsWindowDays: extras.violationsWindowDays,
        transactions: extras.transactions,
      },
      recentReputation: extras.recentReputation,
    };
  }

  // Tài khoản do Admin tạo coi như đã xác thực email - người dùng đăng nhập được ngay
  async create(
    dto: CreateUserDto,
    actor: RequestUser,
  ): Promise<AdminUserDetailDto> {
    const email = dto.email.trim().toLowerCase();
    if (await this.repository.existsByEmail(email)) {
      throw new ConflictException(AdminErrorMessage.EMAIL_TAKEN);
    }
    const userIdNumber = dto.userIdNumber?.trim() || null;
    await this.assertIdNumberFree(userIdNumber);
    const saltRounds =
      Number(this.configService.get<number>('BCRYPT_SALT_ROUNDS')) || 10;
    const user = Object.assign(new User(), {
      email,
      pwdHash: await bcrypt.hash(dto.password, saltRounds),
      fullName: dto.fullName.trim(),
      phoneNumber: dto.phoneNumber?.trim() || null,
      userIdNumber,
      role: dto.role,
      status: UserStatus.ACTIVE,
      emailVerified: true,
      reputationPoint: await this.settingsService.getNumber(
        'reputation.initialPoints',
      ),
    });
    const saved = await this.saveUser(user);
    void this.audit.log(
      actor,
      `tạo tài khoản #${saved.id} (${saved.email}, ${saved.role})`,
    );
    return this.detail(saved.id);
  }

  async update(
    id: number,
    dto: UpdateUserDto,
    actor: RequestUser,
  ): Promise<AdminUserDetailDto> {
    const user = await this.requireUser(id);
    const roleChanged = dto.role !== undefined && dto.role !== user.role;
    if (roleChanged && id === actor.userId) {
      throw new BadRequestException('Không thể tự đổi vai trò của chính mình');
    }
    if (dto.fullName !== undefined) user.fullName = dto.fullName.trim();
    if (dto.phoneNumber !== undefined)
      user.phoneNumber = dto.phoneNumber.trim() || null;
    if (dto.userIdNumber !== undefined) {
      const userIdNumber = dto.userIdNumber.trim() || null;
      await this.assertIdNumberFree(userIdNumber, id);
      user.userIdNumber = userIdNumber;
    }
    if (dto.role !== undefined) user.role = dto.role;
    await this.saveUser(user);
    // Token cũ còn mang vai trò cũ - thu hồi để lần gọi sau phải đăng nhập lại
    if (roleChanged) await this.tokenService.invalidateAllSessions(id);
    void this.audit.log(
      actor,
      `cập nhật tài khoản #${id}${roleChanged ? ` (vai trò → ${dto.role})` : ''}`,
    );
    return this.detail(id);
  }

  async setLocked(
    id: number,
    locked: boolean,
    actor: RequestUser,
  ): Promise<AdminUserDetailDto> {
    if (locked && id === actor.userId) {
      throw new BadRequestException(AdminErrorMessage.CANNOT_LOCK_SELF);
    }
    await this.requireUser(id);
    await this.authService.updateUserStatus(
      id,
      locked ? UserStatus.LOCKED : UserStatus.ACTIVE,
    );
    void this.audit.log(
      actor,
      `${locked ? 'khóa' : 'mở khóa'} tài khoản #${id}`,
    );
    return this.detail(id);
  }

  // #region Kiểm tra trùng mã số
  private async assertIdNumberFree(
    userIdNumber: string | null,
    exceptId?: number,
  ): Promise<void> {
    if (
      userIdNumber &&
      (await this.repository.existsByIdNumber(userIdNumber, exceptId))
    ) {
      throw new ConflictException(AdminErrorMessage.USER_ID_NUMBER_TAKEN);
    }
  }

  private async saveUser(user: User): Promise<User> {
    try {
      return await this.repository.save(user);
    } catch (error) {
      if (isUniqueViolation(error, USER_ID_NUMBER_UNIQUE_INDEX)) {
        throw new ConflictException(AdminErrorMessage.USER_ID_NUMBER_TAKEN);
      }
      throw error;
    }
  }
  // #endregion

  private async requireUser(id: number): Promise<User> {
    const user = await this.repository.findById(id);
    if (!user) throw new NotFoundException(AdminErrorMessage.USER_NOT_FOUND);
    return user;
  }
}
