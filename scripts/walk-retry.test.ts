import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import cache from "next/cache";
import { saveWalk } from "@/lib/actions";
import { DEMO_ORG_ID as org } from "@/lib/brand";
import { getStore } from "@/lib/store";

delete process.env.CLERK_SECRET_KEY;
delete process.env.BLOB_READ_WRITE_TOKEN;
delete process.env.DATABASE_URL;
const url = process.env.TEST_DATABASE_URL;
if (url) {
  assert.equal(new URL(url).hostname, "127.0.0.1", "Use a disposable local database");
  process.env.DATABASE_URL = url;
}

const store = getStore();

test(`${store.mode}: interrupted saves create one bundle per submission`, async (t) => {
  const cwd = process.cwd();
  const dir = await mkdtemp(join(tmpdir(), "walk-retry-"));
  process.chdir(dir);
  t.after(async () => {
    process.chdir(cwd);
    await rm(dir, { recursive: true });
    await (globalThis as { __hivisPg?: { end(): Promise<void> } }).__hivisPg?.end();
  });
  t.mock.method(cache, "revalidatePath", () => {});
  await store.importSample(org);
  const siteId = (await store.listSites(org))[0].id;
  const assigneeId = (await store.listCrew(org))[0].id;
  const payload = {
    siteId, walkedOn: "2026-10-10", conductedBy: "Test Foreman", weather: "Clear", crewCount: 3,
    summary: "Test walk", findings: [{
      photoIndex: 0, category: "ppe", severity: "low", title: "Missing helmet",
      description: "Helmet missing", boundingDescription: "Left side", oshaCategory: "PPE",
      action: { title: "Wear helmet", assigneeId, dueOn: "2026-10-11" },
    }],
  };

  async function deliver(submissionId: string) {
    const data = new FormData();
    data.set("payload", JSON.stringify({ ...payload, submissionId }));
    data.append("files", new File(["test"], "photo.jpg", { type: "image/jpeg" }));
    let destination = "";
    await assert.rejects(saveWalk(data), (error: Error & { digest: string }) => {
      destination = error.digest.split(";")[2];
      return destination.startsWith("/walks/");
    });
    return destination;
  }

  async function counts() {
    const tables = await Promise.all([store.listWalks(org), store.listLogs(org), store.listPhotos(org),
      store.listFindings(org), store.listActions(org)]);
    return tables.map((rows) => rows.length);
  }
  const before = await counts();
  async function check(expected: number) {
    assert.deepEqual(await counts(), before.map((n) => n + expected));
  }

  const key = randomBytes(16).toString("hex");
  // A dropped request never reaches the action. Retry it, then lose its response.
  await check(0);
  const original = await deliver(key);
  await check(1);
  const retry = await deliver(key);
  await check(1);
  assert.equal(retry, original);
  assert.equal((await readdir("data/uploads")).length, 1);

  // Same details, new walk. Two deliveries race for its first save.
  const next = randomBytes(16).toString("hex");
  // Force both deliveries past the early lookup before either can commit.
  const lookup = t.mock.method(store, "getWalk", async () => null);
  const [first, second] = await Promise.all([deliver(next), deliver(next)]);
  lookup.mock.restore();
  assert.equal(first, second);
  assert.notEqual(first, original);
  await check(2);
  const linked = await Promise.all([original, first].map(async (path) => {
    const photos = await store.listPhotos(org, path.slice("/walks/".length));
    assert.equal(photos.length, 1);
    return photos[0].url.slice("/api/files/".length);
  }));
  assert.deepEqual((await readdir("data/uploads")).sort(), linked.sort());
  for (const file of linked) assert.equal(await readFile(join("data/uploads", file), "utf8"), "test");
});
