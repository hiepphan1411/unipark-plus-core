import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { UserRepository } from '../data-access/user.repository';
import { TokenService } from './token.service';
import { User } from '../data-access/user.entity';
import { UserResponseDto } from '../dto/user-response.dto';
import { RegisterDto } from '../dto/register.dto';
import { toUserResponseDto } from '../util/auth.mapper';
import {
  AUTH_MODULE_NAME,
  AuthErrorMessage,
  UserRole,
} from '../util/auth.constants';

@Injectable()
export class AuthService {
  constructor(
    private readonly userRepository: UserRepository,
    private readonly tokenService: TokenService,
    private readonly configService: ConfigService,
  ) {}

  ping(): { status: string; module: string } {
    return { status: 'ok', module: AUTH_MODULE_NAME };
  }

  async register(dto: RegisterDto): Promise<UserResponseDto> {
    const existing = await this.userRepository.findByEmail(dto.email);
    if (existing) {
      throw new ConflictException(AuthErrorMessage.EMAIL_ALREADY_REGISTERED);
    }

    const saltRounds = this.configService.get<number>('BCRYPT_SALT_ROUNDS')!;
    const pwdHash = await bcrypt.hash(dto.password, saltRounds);

    const user = new User();
    user.email = dto.email;
    user.pwdHash = pwdHash;
    user.role = UserRole.STUDENT;
    user.fullName = dto.fullName ?? null;
    user.phoneNumber = dto.phoneNumber ?? null;

    const saved = await this.userRepository.save(user);
    return toUserResponseDto(saved);
  }

  async validateUserCredentials(
    email: string,
    password: string,
  ): Promise<User | null> {
    const user = await this.userRepository.findByEmail(email);
    if (!user) {
      return null;
    }
    const matches = await bcrypt.compare(password, user.pwdHash);
    return matches ? user : null;
  }

  async getMe(userId: number): Promise<UserResponseDto> {
    const user = await this.userRepository.findById(userId);
    if (!user) {
      throw new NotFoundException(AuthErrorMessage.USER_NOT_FOUND);
    }
    return toUserResponseDto(user);
  }

  async updateUserRole(
    userId: number,
    role: UserRole,
  ): Promise<UserResponseDto> {
    const updated = await this.userRepository.updateRoleAndBumpVersion(
      userId,
      role,
    );
    if (!updated) {
      throw new NotFoundException(AuthErrorMessage.USER_NOT_FOUND);
    }
    await this.tokenService.syncTokenVersionCache(
      updated.id,
      updated.tokenVersion,
    );
    return toUserResponseDto(updated);
  }
}
