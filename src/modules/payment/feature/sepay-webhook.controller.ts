import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { PaymentService } from './payment.service';
import { SepayWebhookPayloadDto } from '../dto/sepay-webhook-payload.dto';
import { SepayApiKeyGuard } from './sepay-api-key.guard';
import { Public } from '../../../common/decorators/public.decorator';

// Endpoint riêng cho SePay - tách khỏi PaymentController vì cơ chế xác thực khác hẳn
// (API Key của SePay, không phải JWT của UniPark+).
@ApiTags('Payment')
@Controller('payment')
export class SepayWebhookController {
  private readonly logger = new Logger(SepayWebhookController.name);

  constructor(private readonly paymentService: PaymentService) {}

  @Public()
  @UseGuards(SepayApiKeyGuard)
  @HttpCode(HttpStatus.OK)
  @Post('sepay-webhook')
  @ApiOperation({
    summary: 'Webhook nhận xác nhận giao dịch từ SePay',
    description:
      'Không dùng JWT - xác thực bằng API Key riêng (xem header Authorization bên dưới). ' +
      'Chống trùng lặp qua sepayTransactionId, đối soát reference_code (trích từ content) + ' +
      'số tiền, rồi cộng tiền vào ví trong 1 DB transaction có khóa dòng. Luôn trả 200 kể cả ' +
      'khi không khớp được giao dịch nào (để SePay không retry vô ích) - chi tiết xem log.',
  })
  @ApiHeader({
    name: 'Authorization',
    description: 'API Key cấu hình trên dashboard SePay.',
    example: 'Apikey <SEPAY_WEBHOOK_API_KEY>',
  })
  @ApiOkResponse({
    description:
      'Đã nhận webhook (không đồng nghĩa với đã cộng tiền - xem log server).',
  })
  @ApiUnauthorizedResponse({ description: 'API Key thiếu hoặc sai.' })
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
