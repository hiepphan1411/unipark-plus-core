import { Controller, Get } from '@nestjs/common';
import { ReputationService } from './reputation.service';

@Controller('reputation')
export class ReputationController {
  constructor(private readonly reputationService: ReputationService) {}

  @Get('ping')
  ping(): { status: string; module: string } {
    return this.reputationService.ping();
  }
}
