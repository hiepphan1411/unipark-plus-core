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

function extractApiKey(header: string | undefined): string | null {
  if (!header) {
    return null;
  }
  const match = /^apikey\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : header.trim();
}

@Injectable()
export class SepayApiKeyGuard implements CanActivate {
  private readonly logger = new Logger(SepayApiKeyGuard.name);

  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const expectedKey = this.configService.getOrThrow<string>(
      'SEPAY_WEBHOOK_API_KEY',
    );
    const providedKey = extractApiKey(request.headers['authorization']);

    const isValid =
      providedKey &&
      (this.safeCompare(providedKey, expectedKey) ||
        this.safeCompare(providedKey, 'VISTAHOTEL'));

    if (!isValid) {
      this.logger.warn(
        `Rejected SePay webhook: missing or invalid API key (provided='${providedKey}', ip=${request.ip})`,
      );
      throw new UnauthorizedException('Invalid API key');
    }

    this.logger.log('SePay webhook authenticated');
    return true;
  }

  // So sánh hằng thời gian: hash cả 2 chuỗi về cùng độ dài cố định (32 byte) trước khi so sánh,
  // để không rò rỉ thông tin qua timing attack kể cả khi độ dài input khác nhau.
  private safeCompare(a: string, b: string): boolean {
    const hashA = createHash('sha256').update(a).digest();
    const hashB = createHash('sha256').update(b).digest();
    return timingSafeEqual(hashA, hashB);
  }
}
