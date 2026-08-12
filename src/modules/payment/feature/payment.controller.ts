import { Controller, Get } from '@nestjs/common';
import { PaymentService } from './payment.service';
import { Public } from '../../../common/decorators/public.decorator';

@Controller('payment')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Public()
  @Get('ping')
  ping(): { status: string; module: string } {
    return this.paymentService.ping();
  }
}
