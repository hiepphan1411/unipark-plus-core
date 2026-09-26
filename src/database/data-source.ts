import 'dotenv/config';
import '../config/network.config';
import { DataSource } from 'typeorm';

export default new DataSource({
  type: 'postgres',
  host: process.env.POSTGRES_HOST ?? 'localhost',
  port: Number(process.env.POSTGRES_PORT ?? 5432),
  username: process.env.POSTGRES_USER ?? 'postgres',
  password: String(process.env.POSTGRES_PASSWORD ?? ''),
  database: process.env.POSTGRES_DB ?? 'unipark_core',
  ssl:
    process.env.POSTGRES_SSL === 'true' ? { rejectUnauthorized: false } : false,
  entities: ['src/**/*.entity.ts'],
  migrations: ['src/database/migrations/*.ts'],
  synchronize:
    process.env.TYPEORM_SYNC === 'true' ||
    process.env.NODE_ENV !== 'production',
});
