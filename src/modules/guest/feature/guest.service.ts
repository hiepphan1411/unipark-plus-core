import { Injectable } from '@nestjs/common';
import { GUEST_MODULE_NAME } from '../util/guest.constants';

@Injectable()
export class GuestService {
  ping(): { status: string; module: string } {
    return { status: 'ok', module: GUEST_MODULE_NAME };
  }

  // TODO: implement guest pre-registration and visit approval flow
}
