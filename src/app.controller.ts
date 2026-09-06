import { Controller, Get } from '@nestjs/common';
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
      'Trả về trạng thái kết nối tới Postgres, MongoDB, Redis, và MQTT broker — dùng cho healthcheck (Docker/Nginx).',
  })
  @ApiOkResponse({
    description: 'Trạng thái kết nối của toàn bộ hạ tầng.',
  })
  getHealth(): Promise<HealthStatus> {
    return this.appService.getHealth();
  }
}
