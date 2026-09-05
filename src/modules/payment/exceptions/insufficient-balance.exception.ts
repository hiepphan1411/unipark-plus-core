import { UnprocessableEntityException } from '@nestjs/common';
import { PaymentErrorMessage } from '../util/payment.constants';

export class InsufficientBalanceException extends UnprocessableEntityException {
  constructor() {
    super(PaymentErrorMessage.INSUFFICIENT_BALANCE);
  }
}
