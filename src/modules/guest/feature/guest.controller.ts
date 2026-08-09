import { Controller, Get } from '@nestjs/common';
import { GuestService } from './guest.service';

@Controller('guest')
export class GuestController {
  constructor(private readonly guestService: GuestService) {}

  @Get('ping')
  ping(): { status: string; module: string } {
    return this.guestService.ping();
  }
}
