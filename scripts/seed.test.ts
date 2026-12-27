import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

function docker(...args: string[]) {
  return execFileSync("docker", args, { encoding: "utf8" }).trim();
}

test("sample setup on disposable Postgres", async (t) => {
  const password = randomUUID();
  const container = docker("run", "--rm", "-d", "-p", "127.0.0.1::5432",
    "-e", `POSTGRES_PASSWORD=${password}`, "postgres:16-alpine");
  t.after(() => { docker("rm", "-f", container); });
  const address = docker("port", container, "5432/tcp");
  const url = `postgres://postgres:${password}@${address}/postgres`;
  const sql = postgres(url);
  t.after(async () => { await sql.end(); });
  for (let attempt = 0; attempt < 50; attempt++) {
    const ready = spawnSync("docker", ["exec", container, "pg_isready", "-h", "127.0.0.1"]);
    if (ready.status === 0) break;
    await delay(200);
  }
  await migrate(drizzle(sql), { migrationsFolder: "drizzle" });

  function seed(org: string) {
    const result = spawnSync(process.execPath, ["--import", "tsx", "src/lib/db/seed.ts"], {
      env: { ...process.env, DATABASE_URL: url, SEED_ORG_ID: org },
      timeout: 10000,
      encoding: "utf8",
    });
    console.log(result.stdout.trim());
    return result;
  }

  const tables = ["sites", "crew", "walks", "photos", "findings", "actions", "daily_logs"];
  async function snapshot(org: string) {
    return Promise.all(tables.map((table) =>
      sql`select * from ${sql(table)} where org_id = ${org} order by id`
    ));
  }

  await sql`insert into walks values ('walk', 'restored', 'site', '2026-01-01', 'Sam', 'Dry', 3, '', 'Round', 'today')`;
  await sql`insert into photos values ('photo', 'restored', 'walk', '/uploads/site.jpg', 'local', 'Site', 'image/jpeg')`;
  await sql`insert into daily_logs values ('log', 'restored', 'site', 'walk', '2026-01-01', 'Round', 3, 'Dry', 'Notes', 'today')`;
  const restored = await snapshot("restored");

  await t.test("seeds an empty company and exits", async () => {
    const result = seed("fresh");
    const rows = await snapshot("fresh");
    assert.equal(rows[0].length, 2);
    assert.ok(rows.every((table) => table.length > 0));
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  });

  await t.test("preserves edits when rerun on a populated company", async () => {
    await sql`update walks set notes = 'Rechecked' where org_id = 'fresh'`;
    const before = await snapshot("fresh");
    const result = seed("fresh");
    assert.deepEqual(await snapshot("fresh"), before);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Skipped/);
  });

  await t.test("leaves even a partial restore unchanged and exits", async () => {
    const result = seed("restored");
    assert.deepEqual(await snapshot("restored"), restored);
    assert.ifError(result.error);
    assert.equal(result.status, 0, result.stderr);
  });

  await t.test("rolls back and exits nonzero on an insert error", async () => {
    await sql`alter table photos add constraint reject_test check (org_id <> 'rejected')`;
    const result = seed("rejected");
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.ok((await snapshot("rejected")).every((table) => table.length === 0));
  });
});
