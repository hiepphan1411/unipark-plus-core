import { Controller, Get } from '@nestjs/common';
import { VehicleCheckinService } from './vehicle-checkin.service';

@Controller('vehicle-checkin')
export class VehicleCheckinController {
  constructor(private readonly vehicleCheckinService: VehicleCheckinService) {}

  @Get('ping')
  ping(): { status: string; module: string } {
    return this.vehicleCheckinService.ping();
  }
}
