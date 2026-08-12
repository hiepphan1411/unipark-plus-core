import { Controller, Get } from '@nestjs/common';
import { ReputationService } from './reputation.service';
import { Public } from '../../../common/decorators/public.decorator';

@Controller('reputation')
export class ReputationController {
  constructor(private readonly reputationService: ReputationService) {}

  @Public()
  @Get('ping')
  ping(): { status: string; module: string } {
    return this.reputationService.ping();
  }
}
