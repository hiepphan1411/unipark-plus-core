import {
  CanActivate,
  ExecutionContext,
  Injectable,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { INTERNAL_API_KEY_HEADER } from '../util/reputation.constants';

// Xác thực webhook nội bộ (AI Service) bằng header X-Internal-Key - cùng pattern SepayApiKeyGuard
@Injectable()
export class InternalApiKeyGuard implements CanActivate {
  private readonly logger = new Logger(InternalApiKeyGuard.name);

  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const expectedKey =
      this.configService.getOrThrow<string>('INTERNAL_API_KEY');
    const header = request.headers[INTERNAL_API_KEY_HEADER];
    const providedKey = typeof header === 'string' ? header.trim() : null;

    if (!providedKey || !this.safeCompare(providedKey, expectedKey)) {
      this.logger.warn(
        `Rejected internal webhook: missing or invalid key (ip=${request.ip})`,
      );
      throw new UnauthorizedException('Invalid internal API key');
    }
    return true;
  }

  // Hash về cùng độ dài trước khi so sánh hằng thời gian
  private safeCompare(a: string, b: string): boolean {
    const hashA = createHash('sha256').update(a).digest();
    const hashB = createHash('sha256').update(b).digest();
    return timingSafeEqual(hashA, hashB);
  }
}
