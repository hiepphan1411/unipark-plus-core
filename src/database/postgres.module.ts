import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';

function isPostgresSslEnabled(value: unknown): boolean {
  return value === true || value === 'true' || value === '1';
}

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        host: configService.get<string>('POSTGRES_HOST'),
        port: configService.get<number>('POSTGRES_PORT'),
        username: configService.get<string>('POSTGRES_USER'),
        password: configService.get<string>('POSTGRES_PASSWORD'),
        database: configService.get<string>('POSTGRES_DB'),
        ssl: isPostgresSslEnabled(configService.get('POSTGRES_SSL'))
          ? { rejectUnauthorized: false }
          : false,
        autoLoadEntities: true,
        // Khi start source ở môi trường development hoặc có TYPEORM_SYNC=true, TypeORM tự động mapping schema xuống DB
        synchronize:
          configService.get<string>('NODE_ENV') !== 'production' ||
          configService.get<boolean>('TYPEORM_SYNC') === true,
      }),
    }),
  ],
})
export class PostgresModule {}
