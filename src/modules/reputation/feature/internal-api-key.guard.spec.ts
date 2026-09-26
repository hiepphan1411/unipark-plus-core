import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InternalApiKeyGuard } from './internal-api-key.guard';

function buildContext(headers: Record<string, string> = {}): ExecutionContext {
  const request = { headers, ip: '127.0.0.1' };
  return {
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

describe('InternalApiKeyGuard', () => {
  const EXPECTED_KEY = 'internal-secret';
  let guard: InternalApiKeyGuard;

  beforeEach(() => {
    const configService = {
      getOrThrow: jest.fn().mockReturnValue(EXPECTED_KEY),
    } as unknown as ConfigService;
    guard = new InternalApiKeyGuard(configService);
  });

  it('cho qua khi X-Internal-Key đúng', () => {
    expect(
      guard.canActivate(buildContext({ 'x-internal-key': EXPECTED_KEY })),
    ).toBe(true);
  });

  it('thiếu header → 401', () => {
    expect(() => guard.canActivate(buildContext())).toThrow(
      UnauthorizedException,
    );
  });

  it('sai key → 401', () => {
    expect(() =>
      guard.canActivate(buildContext({ 'x-internal-key': 'wrong' })),
    ).toThrow(UnauthorizedException);
  });

  it('không chấp nhận JWT Bearer thay cho key', () => {
    expect(() =>
      guard.canActivate(
        buildContext({ authorization: `Bearer ${EXPECTED_KEY}` }),
      ),
    ).toThrow(UnauthorizedException);
  });
});
