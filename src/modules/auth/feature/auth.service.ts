import { Injectable } from '@nestjs/common';
import { AUTH_MODULE_NAME } from '../util/auth.constants';

@Injectable()
export class AuthService {
  ping(): { status: string; module: string } {
    return { status: 'ok', module: AUTH_MODULE_NAME };
  }

  // TODO: implement JWT-based registration/login flow
}
