import { Controller, Get } from '@nestjs/common';
import { GuestService } from './guest.service';
import { Public } from '../../../common/decorators/public.decorator';

@Controller('guest')
export class GuestController {
  constructor(private readonly guestService: GuestService) {}

  @Public()
  @Get('ping')
  ping(): { status: string; module: string } {
    return this.guestService.ping();
  }
}
