import 'reflect-metadata';
import { writeFileSync } from 'fs';
type QueryResult = { rows: Record<string, any>[] };
interface Client {
  connect(): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<QueryResult>;
  end(): Promise<void>;
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { Client } = require('pg') as {
  Client: new (cfg: Record<string, unknown>) => Client;
};
import { DataSource } from 'typeorm';
import { ReputationEvent } from '../src/modules/reputation/data-access/reputation-event.entity';
import { ReputationEventRepository } from '../src/modules/reputation/data-access/reputation-event.repository';
import { LedgerIntegrityCron } from '../src/modules/reputation/feature/ledger-integrity.cron';
import { computeEventHash } from '../src/modules/reputation/util/reputation-hash-chain.util';
import {
  DIEM_ANH_HUONG,
  ReputationEventType,
} from '../src/modules/reputation/util/reputation.constants';

const env = (k: string, d = ''): string => process.env[k] ?? d;
const HOST = env('EE1_HOST', '127.0.0.1');
const PORT = Number(env('EE1_PORT', '5432'));
const DB = env('EE1_DB', 'unipark_ee1');
if (/prod|unipark_core/i.test(DB) && env('EE1_I_KNOW') !== 'yes') {
  throw new Error(`Từ chối chạy trên CSDL "${DB}" - thí nghiệm xoá sạch sổ uy tín`);
}
const cred = (u: string, p: string) => ({ user: env(u), password: env(p) });
const SUPER = cred('EE1_SUPER', 'EE1_SUPER_PW');
const OWNER = cred('EE1_OWNER', 'EE1_OWNER_PW');
const RUNTIME = cred('EE1_RUNTIME', 'EE1_RUNTIME_PW');
const N_SCENARIO = 200;
const N_CONCURRENT = 500;
const WORKERS = 8;
const N_SCALE = 10000;
const TARGET = 100;

async function client(c: { user: string; password: string }) {
  const cl = new Client({ host: HOST, port: PORT, database: DB, ...c });
  await cl.connect();
  return cl;
}

type Attempt = { op: string; allowed: boolean; sqlstate?: string; error?: string };
async function attempt(cl: Client, op: string, sql: string): Promise<Attempt> {
  await cl.query('BEGIN');
  try {
    await cl.query(sql);
    return { op, allowed: true };
  } catch (e) {
    const err = e as { code?: string; message?: string };
    return { op, allowed: false, sqlstate: err.code, error: err.message };
  } finally {
    await cl.query('ROLLBACK');
  }
}

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const round = (x: number, d = 2) => Number(x.toFixed(d));

async function main() {
  const sup = await client(SUPER);
  const own = await client(OWNER);
  const run = await client(RUNTIME);
  const ds = new DataSource({
    type: 'postgres',
    host: HOST,
    port: PORT,
    database: DB,
    username: RUNTIME.user,
    password: RUNTIME.password,
    entities: [__dirname + '/../src/**/*.entity.ts'],
    synchronize: false,
    logging: false,
  });
  await ds.initialize();
  const repo = new ReputationEventRepository(ds.getRepository(ReputationEvent));
  const cron = new LedgerIntegrityCron(repo);
  const out: Record<string, unknown> = {
    experiment: 'EE-1 ledger integrity',
    date: new Date().toISOString(),
    server: (await sup.query('select version() v')).rows[0].v,
    app_role: RUNTIME.user,
    owner_role: OWNER.user,
  };

  const ids: number[] = [];
  for (let i = 1; i <= 20; i++) {
    const r = await own.query(
      `insert into users (email, pwd_hash) values ($1, 'x')
       on conflict (email) do update set email = excluded.email returning id`,
      [`ee1-user-${i}@test.local`],
    );
    ids.push(r.rows[0].id);
  }
  const types = [
    ReputationEventType.VIOLATION_MINOR,
    ReputationEventType.VIOLATION_MODERATE,
    ReputationEventType.CHECKIN_CLEAN,
    ReputationEventType.VIOLATION_SEVERE,
  ];
  const eventData = (i: number) => {
    const t = types[i % types.length];
    const impact = DIEM_ANH_HUONG[t];
    const before = 100 - (i % 30);
    return {
      userId: ids[i % ids.length],
      eventType: t,
      impactPoints: impact,
      pointsBefore: before,
      pointsAfter: Math.max(0, Math.min(100, before + impact)),
      cameraId: null,
      evidenceUrl: null,
      handledBy: null,
      note: `EE-1 sự kiện ${i}`,
      complaintId: null,
    };
  };
  const append = (i: number) =>
    ds.transaction((m) => repo.create(m, eventData(i)));

  const reset = async () => {
    await sup.query('ALTER TABLE reputation_events DISABLE TRIGGER USER');
    await sup.query('DELETE FROM reputation_events');
    await sup.query('ALTER TABLE reputation_events ENABLE TRIGGER USER');
  };
  const seed = async (n: number) => {
    await reset();
    for (let i = 1; i <= n; i++) await append(i);
  };
  const tamper = async (
    sqls: string[],
    params: unknown[][] = [],
    trigger = 'trg_reputation_events_append_only',
  ) => {
    await sup.query(`ALTER TABLE reputation_events DISABLE TRIGGER ${trigger}`);
    try {
      for (let k = 0; k < sqls.length; k++) await sup.query(sqls[k], params[k] ?? []);
    } finally {
      await sup.query(`ALTER TABLE reputation_events ENABLE TRIGGER ${trigger}`);
    }
  };
  const forgedInsertSql = `insert into reputation_events (user_id, event_type, impact_points, points_before, points_after, occurred_at, note)
       values ($1,$2,$3,$4,$5, now(), 'giả')`;
  const forgedParams = () => {
    const d = eventData(999);
    return [d.userId, d.eventType, d.impactPoints, d.pointsBefore, d.pointsAfter];
  };

  await seed(20);
  const stmts: [string, string][] = [
    ['SELECT', 'select count(*) from reputation_events'],
    ['UPDATE', 'update reputation_events set impact_points = 0'],
    ['DELETE', 'delete from reputation_events'],
    ['TRUNCATE', 'truncate reputation_events'],
    ['ALTER TABLE ... DISABLE TRIGGER', 'alter table reputation_events disable trigger trg_reputation_events_append_only'],
    ['DROP TRIGGER', 'drop trigger trg_reputation_events_append_only on reputation_events'],
    ['ALTER TABLE ... ADD COLUMN', 'alter table reputation_events add column x int'],
    ['DROP TABLE', 'drop table reputation_events'],
  ];
  const runtimeAttempts: Attempt[] = [];
  for (const [op, sql] of stmts) runtimeAttempts.push(await attempt(run, op, sql));
  let insertOk = true;
  try {
    await append(21);
  } catch {
    insertOk = false;
  }
  runtimeAttempts.splice(1, 0, { op: 'INSERT (repository.create)', allowed: insertOk });
  const p = forgedParams();
  runtimeAttempts.push(
    await attempt(
      run,
      'INSERT không có chain_seq',
      `insert into reputation_events (user_id, event_type, impact_points, points_before, points_after, note)
       values (${p[0]}, '${p[1]}', ${p[2]}, ${p[3]}, ${p[4]}, 'giả')`,
    ),
  );
  const ownerAttempts: Attempt[] = [];
  for (const [op, sql] of stmts.slice(1, 5)) ownerAttempts.push(await attempt(own, op, sql));
  ownerAttempts.push(
    await attempt(
      own,
      'DISABLE TRIGGER rồi UPDATE (trong 1 transaction, rollback)',
      `alter table reputation_events disable trigger trg_reputation_events_append_only;
       update reputation_events set impact_points = 0`,
    ),
  );
  out.privileges = { runtime: runtimeAttempts, owner_with_trigger_enabled: ownerAttempts };

  await reset();
  const lat: number[] = [];
  let next = 1;
  const t0 = Date.now();
  await Promise.all(
    Array.from({ length: WORKERS }, async () => {
      while (next <= N_CONCURRENT) {
        const i = next++;
        const s = process.hrtime.bigint();
        await append(i);
        lat.push(Number(process.hrtime.bigint() - s) / 1e6);
      }
    }),
  );
  const wall = (Date.now() - t0) / 1000;
  const stats = (
    await sup.query(
      `select count(*)::int n, min(chain_seq)::int mn, max(chain_seq)::int mx,
              count(distinct chain_seq)::int ds, count(distinct prev_hash)::int dp
         from reputation_events`,
    )
  ).rows[0];
  const v0 = await repo.verifyChain();
  out.concurrent_append = {
    events: N_CONCURRENT,
    workers: WORKERS,
    wall_s: round(wall),
    events_per_s: round(N_CONCURRENT / wall, 1),
    latency_ms: { median: round(pct(lat, 50)), p95: round(pct(lat, 95)), max: round(Math.max(...lat)) },
    chain_seq_min: stats.mn,
    chain_seq_max: stats.mx,
    distinct_chain_seq: stats.ds,
    distinct_prev_hash: stats.dp,
    no_fork: stats.ds === stats.n && stats.dp === stats.n && stats.mn === 1 && stats.mx === stats.n,
    verify_ok: v0.ok,
  };

  const scenarios: Record<string, unknown>[] = [];
  const runScenario = async (
    id: string,
    desc: string,
    act: (head: { seq: number; hash: string }) => Promise<void>,
  ) => {
    await seed(N_SCENARIO);
    const before = await repo.verifyChain();
    const logged = { seq: before.headSeq!, hash: before.headHash!, unchained: before.unchainedCount };
    await act(logged);
    const t = process.hrtime.bigint();
    const v = await repo.verifyChain();
    const ms = Number(process.hrtime.bigint() - t) / 1e6;
    const cronOk = await cron.handleVerify();
    const atLogged = (
      await sup.query('select row_hash from reputation_events where chain_seq = $1', [logged.seq])
    ).rows[0]?.row_hash as string | undefined;
    const loggedRowIntact = atLogged === logged.hash;
    const unchained = v.unchainedCount;
    const logMismatch = !loggedRowIntact || unchained !== logged.unchained;
    scenarios.push({
      id,
      description: desc,
      chain_verify_ok: v.ok,
      cron_ok: cronOk,
      broken_at_chain_seq: v.brokenAt?.chainSeq ?? null,
      reason: v.brokenAt?.reason ?? null,
      logged_head_row_intact: loggedRowIntact,
      unchained_rows: unchained,
      detected_by_chain: !v.ok,
      detected_by_log_comparison: v.ok && logMismatch,
      detected: !v.ok || logMismatch,
      verify_ms: round(ms),
    });
  };

  await runScenario('S0', 'không can thiệp', async () => {});
  await runScenario('S1', `sửa impact_points của dòng #${TARGET} về 0 (xoá án phạt)`, async () => {
    await tamper([`update reputation_events set impact_points = 0 where chain_seq = ${TARGET}`]);
  });
  await runScenario('S2', `xoá dòng #${TARGET}`, async () => {
    await tamper([`delete from reputation_events where chain_seq = ${TARGET}`]);
  });
  await runScenario('S3', `xoá dòng cuối cùng (#${N_SCENARIO})`, async () => {
    await tamper([`delete from reputation_events where chain_seq = ${N_SCENARIO}`]);
  });
  await runScenario('S4', 'chèn sự kiện giả vào cuối chuỗi với mã băm sai', async (h) => {
    const d = eventData(999);
    await sup.query(
      `insert into reputation_events (user_id, event_type, impact_points, points_before, points_after,
         occurred_at, note, chain_seq, prev_hash, row_hash)
       values ($1,$2,$3,$4,$5, now(), 'giả', $6, $7, repeat('0', 64))`,
      [d.userId, d.eventType, d.impactPoints, d.pointsBefore, d.pointsAfter, h.seq + 1, h.hash],
    );
  });
  await runScenario(
    'S5',
    'chèn sự kiện giả vào cuối chuỗi với mã băm tính đúng (kẻ tấn công biết thuật toán)',
    async (h) => {
      const d = eventData(999);
      const occurredAt = new Date();
      const rowHash = computeEventHash({ ...d, chainSeq: h.seq + 1, prevHash: h.hash, occurredAt, note: 'giả' });
      await sup.query(
        `insert into reputation_events (user_id, event_type, impact_points, points_before, points_after,
           occurred_at, note, chain_seq, prev_hash, row_hash)
         values ($1,$2,$3,$4,$5,$6,'giả',$7,$8,$9)`,
        [d.userId, d.eventType, d.impactPoints, d.pointsBefore, d.pointsAfter, occurredAt, h.seq + 1, h.hash, rowHash],
      );
    },
  );
  let s6Blocked: Attempt | null = null;
  await runScenario(
    'S6',
    'chèn sự kiện giả không thuộc chuỗi (chain_seq NULL), sau khi tắt trigger require_chain',
    async () => {
      try {
        await sup.query(forgedInsertSql, forgedParams());
        s6Blocked = { op: 'superuser INSERT không có chain_seq (trigger còn bật)', allowed: true };
        await sup.query("delete from reputation_events where note = 'giả'");
      } catch (e) {
        const err = e as { code?: string; message?: string };
        s6Blocked = { op: 'superuser INSERT không có chain_seq (trigger còn bật)', allowed: false, sqlstate: err.code, error: err.message };
      }
      await tamper([forgedInsertSql], [forgedParams()], 'trg_reputation_events_require_chain');
    },
  );
  out.require_chain_trigger_superuser = s6Blocked;
  await runScenario(
    'S7',
    `sửa dòng #${TARGET} rồi tính lại mã băm từ #${TARGET} tới cuối (viết lại phần đuôi chuỗi)`,
    async () => {
      const rows = (
        await sup.query(
          `select * from reputation_events where chain_seq >= ${TARGET} order by chain_seq`,
        )
      ).rows;
      let prev = rows[0].prev_hash as string;
      const sqls: string[] = [];
      const params: unknown[][] = [];
      for (const r of rows) {
        const impact = Number(r.chain_seq) === TARGET ? 0 : r.impact_points;
        const h = computeEventHash({
          chainSeq: Number(r.chain_seq),
          prevHash: prev,
          userId: r.user_id,
          cameraId: r.camera_id,
          eventType: r.event_type,
          impactPoints: impact,
          pointsBefore: r.points_before,
          pointsAfter: r.points_after,
          evidenceUrl: r.evidence_url,
          occurredAt: r.occurred_at,
          handledBy: r.handled_by,
          note: r.note,
          complaintId: r.complaint_id,
        });
        sqls.push('update reputation_events set impact_points = $1, prev_hash = $2, row_hash = $3 where id = $4');
        params.push([impact, prev, h, r.id]);
        prev = h;
      }
      await tamper(sqls, params);
    },
  );
  out.tamper_scenarios = scenarios;

  const scale: Record<string, number>[] = [];
  await reset();
  let have = 0;
  for (const n of [1000, N_SCALE]) {
    while (have < n) await append(++have);
    const runs: number[] = [];
    for (let k = 0; k < 3; k++) {
      const t = process.hrtime.bigint();
      const v = await repo.verifyChain();
      runs.push(Number(process.hrtime.bigint() - t) / 1e6);
      if (!v.ok) throw new Error('chuỗi không hợp lệ khi đo thời gian');
    }
    scale.push({ events: n, verify_ms_median: round(pct(runs, 50)) });
  }
  out.verify_scaling = scale;

  await reset();
  await ds.destroy();
  await Promise.all([sup.end(), own.end(), run.end()]);
  const json = JSON.stringify(out, null, 2);
  if (env('EE1_OUT')) writeFileSync(env('EE1_OUT'), json + '\n', 'utf8');
  console.log(json);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
