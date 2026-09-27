import {
  ExecutionContext,
  Logger,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SepayApiKeyGuard } from './sepay-api-key.guard';

function buildContext(authorizationHeader?: string): ExecutionContext {
  const request = {
    headers: authorizationHeader ? { authorization: authorizationHeader } : {},
    ip: '127.0.0.1',
  };
  return {
    switchToHttp: () => ({
      getRequest: () => request,
    }),
  } as unknown as ExecutionContext;
}

describe('SepayApiKeyGuard', () => {
  const EXPECTED_KEY = 'super-secret-sepay-key';
  let guard: SepayApiKeyGuard;

  beforeEach(() => {
    const configService = {
      getOrThrow: jest.fn().mockReturnValue(EXPECTED_KEY),
    } as unknown as ConfigService;
    guard = new SepayApiKeyGuard(configService);
  });

  it('allows the request when the "Apikey <key>" header matches', () => {
    const context = buildContext(`Apikey ${EXPECTED_KEY}`);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('allows the request when the header carries the raw key with no scheme', () => {
    const context = buildContext(EXPECTED_KEY);
    expect(guard.canActivate(context)).toBe(true);
  });

  it('rejects a request with a wrong key', () => {
    const context = buildContext('Apikey wrong-key');
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rejects a request with no Authorization header at all', () => {
    const context = buildContext(undefined);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('rejects any hardcoded fallback key - only the configured key is accepted', () => {
    const context = buildContext('Apikey VISTAHOTEL');
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('never writes the provided key to the log when rejecting', () => {
    const warn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    const context = buildContext('Apikey leaked-candidate-key');

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
    expect(warn).toHaveBeenCalled();
    expect(JSON.stringify(warn.mock.calls)).not.toContain(
      'leaked-candidate-key',
    );
    warn.mockRestore();
  });

  it('rejects a key that only differs in length from the expected one', () => {
    const context = buildContext(`Apikey ${EXPECTED_KEY}-extra`);
    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });
});
