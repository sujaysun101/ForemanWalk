import assert from "node:assert/strict";
import test from "node:test";
import { saveWalk } from "../src/lib/actions";
import { sampleReading } from "../src/lib/ai";
import { DEMO_ORG_ID } from "../src/lib/brand";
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
