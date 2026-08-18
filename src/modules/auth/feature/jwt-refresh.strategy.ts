import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { Strategy } from 'passport-jwt';
import type { Request } from 'express';
import type { RefreshTokenPayload } from './token.service';

export function refreshTokenExtractor(req: Request): string | null {
  const cookieName = process.env.REFRESH_TOKEN_COOKIE_NAME ?? 'refresh_token';
  const cookieToken = (req?.cookies as Record<string, string> | undefined)?.[
    cookieName
  ];
  if (cookieToken) {
    return cookieToken;
  }
  const bodyToken = (req?.body as { refreshToken?: string } | undefined)
    ?.refreshToken;
  return bodyToken ?? null;
}

export interface RefreshRequestUser {
  userId: number;
  tokenVersion: number;
  jti: string;
  raw: string;
}

@Injectable()
export class JwtRefreshStrategy extends PassportStrategy(
  Strategy,
  'jwt-refresh',
) {
  constructor() {
    super({
      jwtFromRequest: refreshTokenExtractor,
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_REFRESH_SECRET as string,
      passReqToCallback: true,
    });
  }

  validate(req: Request, payload: RefreshTokenPayload): RefreshRequestUser {
    return {
      userId: payload.sub,
      tokenVersion: payload.tokenVersion,
      jti: payload.jti,
      raw: refreshTokenExtractor(req) as string,
    };
  }
}
