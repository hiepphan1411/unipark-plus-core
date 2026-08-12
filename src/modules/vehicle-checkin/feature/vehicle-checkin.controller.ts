import { Controller, Get } from '@nestjs/common';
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
}
