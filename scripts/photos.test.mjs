import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mock, test } from "node:test";
import { memoryStore } from "../src/lib/memory-store.ts";
import { DEMO_ORG_ID } from "../src/lib/brand.ts";

delete process.env.DATABASE_URL;
delete process.env.BLOB_READ_WRITE_TOKEN;
mock.method(globalThis, "fetch", () => assert.fail("Unexpected network request"));

let session = null;
let demo = false;
mock.module("../src/lib/session.ts", {
  exports: { getAppSession: async () => session, demoCookieAllowed: async () => demo },
});

const bytes = Buffer.from("synthetic photo");
const put = mock.fn(async () => ({ url: "https://storage.invalid/photo" }));
const get = mock.fn(async () => ({
  statusCode: 200, stream: new Blob([bytes]).stream(), blob: { contentType: "image/png" },
}));
mock.module("@vercel/blob", { exports: { put, get } });

const { GET } = await import("../src/app/api/files/[id]/route.ts");
const { storePhoto } = await import("../src/lib/storage.ts");

async function save(orgId) {
  const photo = await storePhoto(bytes, "image/png");
  await memoryStore.createWalkBundle(orgId, {
    walkId: crypto.randomUUID(),
    photos: [{ ...photo, mediaType: "image/png", caption: "fixture" }], findings: [],
  });
  return photo;
}

function read(id, orgId, cookie = false) {
  session = orgId === undefined ? null : { orgId };
  demo = cookie;
  return GET(null, { params: Promise.resolve({ id }) });
}

test("local reads require the owning company, including in demo mode", async (t) => {
  delete process.env.BLOB_READ_WRITE_TOKEN;
  const dir = await mkdtemp(join(tmpdir(), "photos-"));
  t.after(() => rm(dir, { recursive: true }));
  t.mock.method(process, "cwd", () => dir);
  const { id } = await save("owner");
  assert.equal((await read(id)).status, 401);
  assert.equal((await read(id, "other")).status, 404);
  assert.equal((await read(id, null)).status, 403);
  assert.equal((await read(id, undefined, true)).status, 404);
  const response = await read(id, "owner");
  assert.equal(await response.text(), bytes.toString());
  assert.equal(response.headers.get("content-type"), "image/png");
  assert.match(response.headers.get("cache-control"), /no-store/);
  const sample = await save(DEMO_ORG_ID);
  assert.equal((await read(sample.id, undefined, true)).status, 200);
});

test("private Blob uploads use the same company check before fetching bytes", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = "synthetic";
  put.mock.resetCalls();
  get.mock.resetCalls();
  const { id, url } = await save("owner");
  assert.equal(put.mock.calls[0].arguments[2].access, "private");
  assert.equal(url, `/api/files/${id}`);
  assert.equal((await read(id, "other")).status, 404);
  assert.equal(get.mock.callCount(), 0);
  assert.equal(await (await read(id, "owner")).text(), bytes.toString());
  assert.equal(get.mock.calls[0].arguments[0], put.mock.calls[0].arguments[0]);
  assert.equal(get.mock.calls[0].arguments[1].access, "private");
});

test("duplicate destinations deny both companies before any Blob read", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = "synthetic";
  const photo = await save("first");
  await memoryStore.createWalkBundle("second", {
    walkId: crypto.randomUUID(),
    photos: [{ ...photo, mediaType: "image/png", caption: "duplicate" }], findings: [],
  });
  const before = get.mock.callCount();
  const statuses = [];
  for (const org of ["first", "second"]) {
    statuses.push((await read(photo.id, org)).status);
  }
  assert.deepEqual(statuses, [404, 404]);
  assert.equal(get.mock.callCount(), before);
});

test("noncanonical filename aliases cannot reach storage", async () => {
  process.env.BLOB_READ_WRITE_TOKEN = "synthetic";
  const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.png".toUpperCase();
  await memoryStore.createWalkBundle("owner", {
    walkId: crypto.randomUUID(),
    photos: [{ url: `/api/files/${id}`, storage: "blob", mediaType: "image/png", caption: "alias" }],
    findings: [],
  });
  const before = get.mock.callCount();
  assert.equal((await read(id, "owner")).status, 404);
  assert.equal(get.mock.callCount(), before);
});
