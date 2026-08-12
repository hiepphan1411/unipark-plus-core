import { Injectable } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import type { Request } from 'express';
import type { RequestUser } from '../../../common/decorators/current-user.decorator';
import type { AccessTokenPayload } from './token.service';

function accessTokenExtractor(req: Request): string | null {
  const cookieName = process.env.ACCESS_TOKEN_COOKIE_NAME ?? 'access_token';
  const cookieToken = (req?.cookies as Record<string, string> | undefined)?.[
    cookieName
  ];
  if (cookieToken) {
    return cookieToken;
  }
  return ExtractJwt.fromAuthHeaderAsBearerToken()(req);
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy, 'jwt') {
  constructor() {
    super({
      jwtFromRequest: accessTokenExtractor,
      ignoreExpiration: false,
      secretOrKey: process.env.JWT_ACCESS_SECRET as string,
    });
  }

  validate(payload: AccessTokenPayload): RequestUser {
    return {
      userId: payload.sub,
      role: payload.role,
      tokenVersion: payload.tokenVersion,
      jti: payload.jti,
    };
  }
}
