import { Injectable } from '@nestjs/common';
import { PAYMENT_MODULE_NAME } from '../util/payment.constants';

@Injectable()
export class PaymentService {
  ping(): { status: string; module: string } {
    return { status: 'ok', module: PAYMENT_MODULE_NAME };
  }

  // TODO: implement wallet top-up, fee calculation, and transaction settlement
}
