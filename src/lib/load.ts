import { getStore, type Store } from "@/lib/store";

export async function loadFindingsAndActions(store: Store, orgId: string, siteId?: string) {
  const [findings, actions] = await Promise.all([
    store.listFindings(orgId, siteId),
    store.listActions(orgId, siteId),
  ]);
  // Older records may already be closed over unfinished work.
  const unfinished = new Set(actions.filter((item) => item.status !== "closed").map((item) => item.findingId));
  return {
    findings: findings.map((item) => unfinished.has(item.id) ? { ...item, status: "open" as const } : item),
    actions,
  };
}

export async function loadOrg(orgId: string, memory = false) {
  const store = getStore({ memory });
  const [sites, crew, walks, { findings, actions }, logs, photos] = await Promise.all([
    store.listSites(orgId),
    store.listCrew(orgId),
    store.listWalks(orgId),
    loadFindingsAndActions(store, orgId),
    store.listLogs(orgId),
    store.listPhotos(orgId),
  ]);
  return { sites, crew, walks, findings, actions, logs, photos };
}

export type OrgData = Awaited<ReturnType<typeof loadOrg>>;
