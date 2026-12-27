import assert from "node:assert/strict";
import test from "node:test";
import { saveWalk } from "../src/lib/actions";
import { sampleReading } from "../src/lib/ai";
import { DEMO_ORG_ID } from "../src/lib/brand";
import { walkPayloadSchema } from "../src/lib/schemas";
import { memoryStore } from "../src/lib/memory-store";

delete process.env.DATABASE_URL;
delete process.env.CLERK_SECRET_KEY;
delete process.env.BLOB_READ_WRITE_TOKEN;

for (const role of ["superintendent", "safety", "unknown"] as const) {
  test(`rejects a new ${role} assignment before reading photo bytes`, async () => {
    const [site] = await memoryStore.listSites(DEMO_ORG_ID);
    const crew = await memoryStore.listCrew(DEMO_ORG_ID);
    const member = crew.find((person) => person.role === role);
    if (role !== "unknown") assert.ok(member);
    const [finding] = sampleReading(1).findings;
    const form = new FormData();
    const photo = new File(["sample"], "sample.png", { type: "image/png" });
    photo.arrayBuffer = async () => assert.fail("Invalid assignment reached photo storage");
    form.set("files", photo);
    form.set("payload", JSON.stringify({
      siteId: site.id,
      walkedOn: "2026-12-27",
      conductedBy: "Test walker",
      weather: "Clear",
      crewCount: 4,
      summary: "Sample walk",
      findings: [{
        ...finding,
        action: { title: finding.suggestedAction, assigneeId: member?.id ?? "missing", dueOn: "2026-12-28" },
      }],
    }));
    assert.equal((await saveWalk(form))?.ok, false);
  });
}

test("a saved finding accepts one new lead assignment only while open", async () => {
  const org = DEMO_ORG_ID;
  const [site] = await memoryStore.listSites(org);
  const crew = await memoryStore.listCrew(org);
  const leads = crew.filter((member) => member.role === "crew_lead");
  const [sample] = sampleReading(1).findings;
  const payload = walkPayloadSchema.parse({
    siteId: site.id, walkedOn: "2026-12-27", conductedBy: "Test walker", weather: "Clear",
    crewCount: 4, notes: "", summary: "No lead", unreviewed: false,
    findings: [{ ...sample, sample: true, action: null }],
  });
  const walk = await memoryStore.createWalkBundle(org, { ...payload, photos: [] });
  const finding = (await memoryStore.listFindings(org)).find((row) => row.walkId === walk.id)!;
  assert.equal(finding.suggestedAction, sample.suggestedAction);
  const assign = (assigneeId: string, company = org) =>
    memoryStore.assignFinding(company, finding.id, { assigneeId, title: "Fit guardrail", dueOn: "2026-12-28" });

  assert.equal(await assign(leads[0].id, "other"), false);
  assert.equal(await assign(crew.find((member) => member.role === "safety")!.id), false);
  await memoryStore.updateFindingStatus(org, finding.id, "closed");
  assert.equal(await assign(leads[0].id), false);
  await memoryStore.updateFindingStatus(org, finding.id, "open");

  assert.deepEqual(await Promise.all([assign(leads[0].id), assign(leads[1].id)]), [true, false]);
  const linked = async () => (await memoryStore.listActions(org)).filter((row) => row.findingId === finding.id);
  const [action] = await linked();
  assert.equal(action.title, "Fit guardrail");
  assert.equal(action.assigneeId, leads[0].id);
  assert.equal(action.siteId, site.id);
  assert.equal(action.status, "open");
  assert.equal(await assign(leads[1].id), false);
  assert.deepEqual(await linked(), [action]);
});
