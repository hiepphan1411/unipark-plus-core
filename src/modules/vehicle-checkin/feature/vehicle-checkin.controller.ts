import {
  Body,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { VehicleCheckinService } from './vehicle-checkin.service';
import { CreateParkingSessionDto } from '../dto/create-parking-session.dto';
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
  @Post('sessions')
  @UseInterceptors(FileInterceptor('image'))
  createSession(
    @Body() dto: CreateParkingSessionDto,
    @UploadedFile() image: Express.Multer.File,
  ) {
    return this.vehicleCheckinService.createParkingSession(dto, image);
  }
}
