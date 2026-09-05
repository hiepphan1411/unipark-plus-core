require('dotenv/config');
const { Client } = require('pg');

const host = process.env.POSTGRES_HOST || 'localhost';
const port = Number(process.env.POSTGRES_PORT || 5432);
const user = process.env.POSTGRES_USER || 'postgres';
const password = String(process.env.POSTGRES_PASSWORD || '');
const database = process.env.POSTGRES_DB || 'unipark_core';

async function resetDatabase() {
  const client = new Client({ host, port, user, password, database: 'postgres' });
  await client.connect();

  try {
    console.log(`[db:reset] Ngắt các kết nối hiện có tới database "${database}"...`);
    await client.query(
      'SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()',
      [database],
    );

    console.log(`[db:reset] Xóa database "${database}" (nếu tồn tại)...`);
    await client.query(`DROP DATABASE IF EXISTS "${database}"`);

    console.log(`[db:reset] Tạo lại database "${database}"...`);
    await client.query(`CREATE DATABASE "${database}" OWNER "${user}"`);

    console.log(
      '[db:reset] Hoàn tất. Chạy "npm run start:dev" để TypeORM đồng bộ schema (synchronize) trên database sạch.',
    );
  } finally {
    await client.end();
  }
}

resetDatabase().catch((error) => {
  console.error('[db:reset] Lỗi khi reset database:', error.message);
  process.exit(1);
});
