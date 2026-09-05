import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  UseGuards,
} from '@nestjs/common';
import { PaymentService } from './payment.service';
import { SepayWebhookPayloadDto } from '../dto/sepay-webhook-payload.dto';
import { SepayApiKeyGuard } from './sepay-api-key.guard';
import { Public } from '../../../common/decorators/public.decorator';

// Endpoint riêng cho SePay — tách khỏi PaymentController vì cơ chế xác thực khác hẳn
// (API Key của SePay, không phải JWT của UniPark+).
@Controller('payment')
export class SepayWebhookController {
  private readonly logger = new Logger(SepayWebhookController.name);

  constructor(private readonly paymentService: PaymentService) {}

  @Public()
  @UseGuards(SepayApiKeyGuard)
  @HttpCode(HttpStatus.OK)
  @Post('sepay-webhook')
  async handleWebhook(
    @Body() payload: SepayWebhookPayloadDto,
  ): Promise<{ success: true }> {
    this.logger.log(
      `Nhận webhook SePay: id=${payload.id} content="${payload.content}" transferAmount=${payload.transferAmount}`,
    );
    await this.paymentService.handleSepayWebhook(payload);
    // Luôn trả 200 OK kể cả khi không khớp được giao dịch nào, để SePay không retry vô ích.
    return { success: true };
  }
}
