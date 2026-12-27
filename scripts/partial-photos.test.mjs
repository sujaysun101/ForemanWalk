import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import cache from "next/cache";
import { memoryStore as store } from "../src/lib/memory-store.ts";

delete process.env.DATABASE_URL;
delete process.env.BLOB_READ_WRITE_TOKEN;
mock.method(globalThis, "fetch", () => assert.fail("Unexpected network request"));
mock.method(cache, "revalidatePath", () => {});
const orgId = "upload-test";
mock.module("../src/lib/session.ts", {
  exports: { getAppSession: async () => ({ orgId }), demoCookieAllowed: async () => false },
});
const put = mock.fn(async () => ({ etag: "new-version" }));
const del = mock.fn(async () => {});
mock.module("@vercel/blob", { exports: { put, del } });
const { saveWalk } = await import("../src/lib/actions.ts");
await store.importSample(orgId);
const siteId = (await store.listSites(orgId))[0].id;

function walk(secondType = "image/jpeg") {
  const data = new FormData();
  data.set("payload", JSON.stringify({
    submissionId: randomBytes(16).toString("hex"), siteId, walkedOn: "2026-10-10",
    conductedBy: "Foreman", weather: "Clear", crewCount: 3, summary: "Test walk", findings: [],
  }));
  data.append("files", new File(["first"], "one.jpg", { type: "image/jpeg" }));
  data.append("files", new File(["second"], "two.jpg", { type: secondType }));
  return data;
}

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "partial-photos-"));
  t.after(() => rm(dir, { recursive: true }));
  t.mock.method(process, "cwd", () => dir);
  const uploads = join(dir, "data", "uploads");
  await mkdir(uploads, { recursive: true });
  return uploads;
}

test("invalid batches are rejected before the first upload", async (t) => {
  const uploads = await fixture(t);
  const invalid = walk("text/plain");
  const oversized = walk();
  oversized.append("files", new File([new Uint8Array(4_500_001)], "big.jpg", { type: "image/jpeg" }));
  for (const data of [invalid, oversized]) {
    const first = t.mock.method(data.get("files"), "arrayBuffer");
    assert.equal((await saveWalk(data)).ok, false);
    assert.equal(first.mock.callCount(), 0);
  }
  assert.deepEqual(await readdir(uploads), []);
});

test("a failed second read rolls back only this attempt before retry", async (t) => {
  const uploads = await fixture(t);
  await writeFile(join(uploads, "existing.jpg"), "keep");
  const data = walk();
  const second = data.getAll("files")[1];
  t.mock.method(second, "arrayBuffer", async () => { throw new Error("read failed"); }, { times: 1 });
  await assert.rejects(saveWalk(data), /read failed/);
  assert.deepEqual(await readdir(uploads), ["existing.jpg"]);
  const firstRead = t.mock.method(data.get("files"), "arrayBuffer");
  const secondRead = t.mock.method(second, "arrayBuffer");
  const retry = () => assert.rejects(saveWalk(data), /NEXT_REDIRECT/);
  await Promise.all([retry(), retry()]);
  assert.equal(firstRead.mock.callCount(), 1);
  assert.equal(secondRead.mock.callCount(), 1);
  const files = await readdir(uploads);
  assert.equal(files.length, 3);
  const contents = await Promise.all(files.map((file) => readFile(join(uploads, file), "utf8")));
  assert.deepEqual(contents.sort(), ["first", "keep", "second"]);
});

test("an existing destination cannot be overwritten or removed", async (t) => {
  const uploads = await fixture(t);
  await writeFile(join(uploads, "existing.jpg"), "keep");
  const uuid = t.mock.method(crypto, "randomUUID", () => "existing");
  uuid.mock.mockImplementationOnce(() => "new");
  await assert.rejects(saveWalk(walk()), { code: "EEXIST" });
  assert.deepEqual(await readdir(uploads), ["existing.jpg"]);
  assert.equal(await readFile(join(uploads, "existing.jpg"), "utf8"), "keep");
});

test("a lost commit response preserves both linked photos", async (t) => {
  const uploads = await fixture(t);
  const create = store.createWalkBundle.bind(store);
  t.mock.method(store, "createWalkBundle", async (...args) => {
    await create(...args);
    throw new Error("response lost");
  });
  const data = walk();
  await assert.rejects(saveWalk(data), /response lost/);
  await assert.rejects(saveWalk(data), /NEXT_REDIRECT/);
  const urls = (await store.listPhotos(orgId)).map((photo) => photo.url);
  const files = await readdir(uploads);
  assert.equal(files.length, 2);
  for (const file of files) assert.ok(urls.includes(`/api/files/${file}`));
});

test("only the confirmed Blob put is undone, even when deletion fails", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = "synthetic";
  put.mock.mockImplementationOnce(async () => { throw new Error("put failed"); }, 1);
  del.mock.mockImplementationOnce(async () => { throw new Error("delete failed"); });
  await assert.rejects(saveWalk(walk()), /put failed/);
  assert.equal(del.mock.callCount(), 1);
  const [key, options] = del.mock.calls[0].arguments;
  assert.equal(key, put.mock.calls[0].arguments[0]);
  assert.equal(options.ifMatch, "new-version");
});
