import { Body, Controller, Get, Post } from '@nestjs/common';
import { VehicleCheckinService } from './vehicle-checkin.service';
import { Public } from '../../../common/decorators/public.decorator';

@Controller('vehicle-checkin')
export class VehicleCheckinController {
  constructor(private readonly vehicleCheckinService: VehicleCheckinService) {}

  @Public()
  @Get('ping')
  ping(): { status: string; module: string } {
    return this.vehicleCheckinService.ping();
  }

  @Public()
  @Post('gate-event')
  handleGateEvent(
    @Body()
    body: {
      gateId: string;
      eventType: string;
      cardUid: string;
      licensePlate: string;
      timestamp: string;
    },
  ) {
    return this.vehicleCheckinService.handleGateEvent(body);
  }
}
