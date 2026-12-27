import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { DEMO_ORG_ID } from "@/lib/brand";
import { actions, crew, dailyLogs, findings, photos, sites, walks } from "@/lib/db/schema";
import { buildDemo } from "@/lib/demo-data";

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.log("DATABASE_URL is not set. HiVis is using the in-memory demo company (Ridge & Co. Builders). Nothing to seed.");
    return;
  }
  const orgId = process.env.SEED_ORG_ID?.trim() || DEMO_ORG_ID;
  const client = postgres(url, { prepare: false, max: 1 });
  try {
    const sample = await drizzle(client).transaction(async (tx) => {
      // A partial restore can contain records even without a site.
      for (const table of [sites, crew, walks, photos, findings, actions, dailyLogs]) {
        const [existing] = await tx.select({ id: table.id }).from(table).where(eq(table.orgId, orgId)).limit(1);
        if (existing) return null;
      }

      const data = buildDemo(orgId);
      await tx.insert(sites).values(data.sites);
      await tx.insert(crew).values(data.crew);
      await tx.insert(walks).values(data.walks);
      await tx.insert(photos).values(data.photos);
      await tx.insert(findings).values(data.findings);
      await tx.insert(actions).values(data.actions);
      await tx.insert(dailyLogs).values(data.logs);
      return data;
    });
    if (!sample) {
      console.log(`Skipped sample setup for ${orgId}: existing records found. Nothing changed.`);
      return;
    }
    console.log(`Seeded ${sample.sites.length} sites, ${sample.findings.length} findings, and ${sample.actions.length} actions for ${orgId}.`);
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
