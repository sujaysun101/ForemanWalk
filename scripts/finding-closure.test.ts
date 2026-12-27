import assert from "node:assert/strict";
import test from "node:test";
import { buildDemo } from "../src/lib/demo-data";
import { loadOrg } from "../src/lib/load";
import { memoryStore as store } from "../src/lib/memory-store";

const org = "closure-test";

async function fixture() {
  const data = buildDemo(org);
  const action = data.actions.find((item) => item.status === "open")!;
  const finding = data.findings.find((item) => item.id === action.findingId)!;
  await store.replaceAll(data);
  return { data, action, finding };
}

for (const status of ["open", "in_progress"] as const) {
  test(`cannot close over ${status} work, even after another action closes`, async () => {
    const { data, action, finding } = await fixture();
    data.actions.unshift({ ...action, id: "done", status: "closed" });
    await store.updateAction(org, action.id, { status });
    const before = structuredClone(action);
    const result = await store.updateFindingStatus(org, finding.id, "closed");
    assert.equal(finding.status, "open");
    assert.deepEqual(action, before);
    assert.equal(result, "unfinished_actions");
  });

  test(`moving finished work to ${status} requires a fresh manual closure`, async () => {
    const { action, finding } = await fixture();
    await store.updateAction(org, action.id, { status: "closed" });
    assert.equal(finding.status, "open");
    await store.updateFindingStatus(org, finding.id, "closed");
    assert.equal(finding.status, "closed");
    await store.updateAction(org, action.id, { status });
    assert.equal(finding.status, "open");
    assert.equal(action.closedOn, null);
    await store.updateAction(org, action.id, { status: "closed" });
    assert.equal(finding.status, "open");
  });
}

test("legacy contradictions stay open even after the last action closes", async () => {
  const { action, finding } = await fixture();
  finding.status = "closed";
  const reload = async () => (await loadOrg(org, true)).findings.find((item) => item.id === finding.id)?.status;
  assert.equal(await reload(), "open");
  await store.updateAction(org, action.id, { status: "closed" });
  assert.equal(await reload(), "open");
});

test("no linked work in this company permits manual close and reopen", async () => {
  const { action, finding } = await fixture();
  action.orgId = "other";
  assert.equal(await store.updateFindingStatus("other", finding.id, "closed"), null);
  await store.updateFindingStatus(org, finding.id, "closed");
  assert.equal(finding.status, "closed");
  await store.updateAction("other", action.id, { status: "in_progress" });
  assert.equal(finding.status, "closed");
  await store.updateFindingStatus(org, finding.id, "open");
  assert.equal(finding.status, "open");
});
