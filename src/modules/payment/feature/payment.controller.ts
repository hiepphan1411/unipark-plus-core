import { Controller, Get } from '@nestjs/common';
import { PaymentService } from './payment.service';

@Controller('payment')
export class PaymentController {
  constructor(private readonly paymentService: PaymentService) {}

  @Get('ping')
  ping(): { status: string; module: string } {
    return this.paymentService.ping();
  }
}
