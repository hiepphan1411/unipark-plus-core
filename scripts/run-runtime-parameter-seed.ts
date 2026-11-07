import '../src/config/network.config';
import { config } from 'dotenv';
import { DataSource, MigrationInterface, QueryRunner } from 'typeorm';

/** Runs only the requested data-only seed, never the pending application migration chain. */
export async function runRuntimeParameterSeed(
  migration: MigrationInterface,
): Promise<void> {
  config({ quiet: true });
  const sslOptions = {
    rejectUnauthorized: false,
    servername: process.env.POSTGRES_HOST,
  };
  const source = new DataSource({
    type: 'postgres',
    host: process.env.PARAMETER_SEED_HOSTADDR ?? process.env.POSTGRES_HOST,
    port: Number(process.env.POSTGRES_PORT ?? 5432),
    username: process.env.POSTGRES_USER,
    password: process.env.POSTGRES_PASSWORD,
    database: process.env.POSTGRES_DB,
    ssl: /^(true|1)$/i.test(process.env.POSTGRES_SSL ?? '')
      ? sslOptions
      : false,
    entities: [],
    synchronize: false,
    migrationsRun: false,
    dropSchema: false,
    extra: {
      connectionTimeoutMillis: 60000,
      statement_timeout: 15000,
      application_name: 'unipark-runtime-parameter-seed',
    },
  });
  const runner = source.createQueryRunner();
  try {
    await source.initialize();
    await runner.connect();
    await runner.startTransaction();
    await runner.query(
      "SELECT pg_advisory_xact_lock(hashtext('unipark-runtime-parameter-seed'))",
    );
    let inserted = 0;
    const seedRunner = {
      query: async (sql: string, args?: unknown[]) => {
        const result = await runner.query(sql, args, true);
        if (/^\s*INSERT/i.test(sql)) inserted += result.affected ?? 0;
        return result.records;
      },
    } as QueryRunner;
    await migration.up(seedRunner);
    await runner.commitTransaction();
    console.log(
      JSON.stringify({
        seed: migration.name,
        inserted,
        existingValuesPreserved: true,
      }),
    );
  } catch (error) {
    if (runner.isTransactionActive)
      await runner.rollbackTransaction().catch(() => undefined);
    // Do not echo connection parameters, SQL arguments or credentials.
    console.error(
      `Seed thất bại: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  } finally {
    await runner.release().catch(() => undefined);
    if (source.isInitialized) await source.destroy();
  }
}
