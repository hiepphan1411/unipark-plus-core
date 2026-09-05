require('dotenv/config');
const { Client } = require('pg');

const host = process.env.POSTGRES_HOST || 'localhost';
const port = Number(process.env.POSTGRES_PORT || 5432);
const user = process.env.POSTGRES_USER || 'postgres';
const password = String(process.env.POSTGRES_PASSWORD || '');

const MAX_RETRIES = 30;
const RETRY_DELAY_MS = 2000;

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForPostgres() {
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
    const client = new Client({ host, port, user, password, database: 'postgres' });
    try {
      await client.connect();
      await client.end();
      console.log(`[db:wait] Postgres sẵn sàng tại ${host}:${port} (lần thử ${attempt}).`);
      return;
    } catch (error) {
      await client.end().catch(() => {});
      console.log(
        `[db:wait] Chưa kết nối được Postgres (lần thử ${attempt}/${MAX_RETRIES}): ${error.message}`,
      );
      await delay(RETRY_DELAY_MS);
    }
  }
  console.error('[db:wait] Hết thời gian chờ Postgres sẵn sàng. Kiểm tra "docker compose ps".');
  process.exit(1);
}

waitForPostgres();
