import './config/network.config';
import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  app.use(cookieParser());

  app.enableCors({
    origin: configService
      .get<string>('CORS_ORIGIN')!
      .split(',')
      .map((origin) => origin.trim()),
    credentials: true,
  });

  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true }));
  app.useGlobalFilters(new HttpExceptionFilter());
  
  // Áp dụng TransformInterceptor để chuẩn hóa Response (đã được sửa lại thành {success, code, data, pagination})
  app.useGlobalInterceptors(new TransformInterceptor());
  app.useGlobalInterceptors(new LoggingInterceptor());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('UniPark+ Core API')
    .setDescription(
      'API backend của UniPark+ - hệ thống quản lý bãi giữ xe thông minh ứng dụng AI Vision tại IUH. ' +
        'Bao gồm xác thực người dùng (AuthModule), ví điện tử & thanh toán qua SePay (PaymentModule), ' +
        'checkin/checkout xe, uy tín người dùng, khách vãng lai, và thông báo.',
    )
    .setVersion('1.0')
    .addBearerAuth(
      { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' },
      'access-token',
    )
    .build();
  const swaggerDocument = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api', app, swaggerDocument);

  const port = process.env.PORT ?? 3000;
  await app.listen(port);
  Logger.log(`UniPark+ Core is listening on port ${port}`, 'Bootstrap');
  Logger.log(`Swagger UI available at /api`, 'Bootstrap');
}
void bootstrap();
