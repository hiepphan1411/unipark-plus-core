import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import { ApiOperation, ApiOkResponse, ApiTags } from '@nestjs/swagger';
import { AppService, HealthStatus } from './app.service';
import { Public } from './common/decorators/public.decorator';

@ApiTags('Health')
@Controller()
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Public()
  @Get()
  @ApiOperation({
    summary: 'Health "Hello World" mặc định của Nest',
    description: 'Endpoint gốc, chỉ dùng để xác nhận server đang chạy.',
  })
  @ApiOkResponse({ description: 'Server đang chạy.', type: String })
  getHello(): string {
    return this.appService.getHello();
  }

  @Public()
  @Get('health')
  @ApiOperation({
    summary: 'Kiểm tra trạng thái kết nối hạ tầng',
    description:
      'Trả về trạng thái kết nối tới Postgres, Redis và MQTT broker. Có thành phần hỏng thì trả ' +
      'HTTP 503 để công cụ giám sát bên ngoài (GitHub Actions uptime-check) nhận ra ngay.',
  })
  @ApiOkResponse({
    description: 'Trạng thái kết nối của toàn bộ hạ tầng.',
  })
  async getHealth(): Promise<HealthStatus> {
    const health = await this.appService.getHealth();
    if (health.status !== 'ok') {
      throw new ServiceUnavailableException(health);
    }
    return health;
  }
}
