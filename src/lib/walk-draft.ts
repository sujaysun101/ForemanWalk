import { createStore, del, get, keys, set } from "idb-keyval";
import { z } from "zod";
import { CATEGORIES, SEVERITIES } from "@/lib/types";

const slot = "hivis.walk.v1";
const lifetime = 30 * 60 * 1000;
const photos = createStore("hivis-walk", "photos");

// Browsers copy sessionStorage into duplicated tabs. Only the original document
// may use or delete its photo record. Navigation releases its Web Lock.
let ownership: Promise<void> | undefined;

async function claimTab(): Promise<void> {
  const key = slot + ".tab";
  const id = sessionStorage.getItem(key) ?? crypto.randomUUID();
  sessionStorage.setItem(key, id);
  return new Promise((resolve, reject) => {
    navigator.locks.request(key + id, { ifAvailable: true }, lock => {
      if (!lock) {
        sessionStorage.removeItem(slot);
        sessionStorage.removeItem(key);
        resolve(claimTab());
        return;
      }
      resolve();
      return new Promise<void>(() => {});
    }).catch(reject);
  });
}

export async function ownWalkTab(creating = false) {
  if (!creating && !sessionStorage.getItem(slot)) return;
  return ownership ??= claimTab().catch(error => {
    sessionStorage.removeItem(slot);
    throw error;
  });
}

const fields = z.object({
  step: z.number().int().min(0).max(2),
  siteId: z.string(), walkedOn: z.string(), walker: z.string(), weather: z.string(),
  crewCount: z.number(), notes: z.string(), summary: z.string(), sample: z.boolean(),
  drafts: z.array(z.object({
    key: z.string(), photoIndex: z.number().int().nonnegative(),
    category: z.enum(CATEGORIES), severity: z.enum(SEVERITIES),
    title: z.string(), description: z.string(), boundingDescription: z.string(),
    oshaCategory: z.string(), sample: z.boolean(), include: z.boolean(),
    assigneeId: z.string(), dueOn: z.string(), actionTitle: z.string(),
  })),
  analysisError: z.string().default(""),
  pending: z.string().refine(value => {
    try {
      return /^[a-f0-9]{32}$/.test(JSON.parse(value).submissionId);
    } catch {
      return false;
    }
  }).nullable(),
});

const record = fields.extend({
  scope: z.string(), expires: z.number(),
  image: z.object({
    id: z.string(), secret: z.array(z.number()).length(32),
    files: z.array(z.object({ name: z.string(), type: z.string(), size: z.number() })).min(1).max(6),
  }).nullable(),
});

export type WalkFields = z.infer<typeof fields>;
type RecordData = z.infer<typeof record>;
export type Recovered = RecordData & { files: File[] };

function read() {
  const raw = sessionStorage.getItem(slot);
  if (!raw) return null;
  try {
    return record.parse(JSON.parse(raw));
  } catch {
    sessionStorage.removeItem(slot);
    return null;
  }
}

function remove(image: RecordData["image"]) {
  if (image) void del(image.id, photos).catch(() => {});
}

export function clearWalk(expectedPayload?: string) {
  let saved;
  try {
    saved = read();
    if (expectedPayload && saved?.pending !== expectedPayload) return;
    sessionStorage.removeItem(slot);
  } catch { return; }
  remove(saved?.image ?? null);
}

export function expireWalk(scope?: string, includeDemo = false) {
  let saved;
  try { saved = read(); } catch { return; }
  if (!saved) return;
  const wrongSession = scope !== undefined && saved.scope !== scope && !(includeDemo && saved.scope === "demo:" + scope);
  if (saved.expires <= Date.now() || wrongSession) {
    clearWalk();
    window.dispatchEvent(new Event(wrongSession ? "walk-reset" : "walk-backup-expired"));
  }
}

// Closed tabs lose their keys. Sweep orphaned ciphertext without reading photo bytes.
export async function sweepPhotos() {
  for (const id of await keys<string>(photos)) {
    if (Number(id.split(":")[0]) <= Date.now()) await del(id, photos);
  }
}

function photoKey(secret: number[]) {
  return crypto.subtle.importKey("raw", new Uint8Array(secret), "AES-GCM", false, ["encrypt", "decrypt"]);
}

export async function recoverWalk(scope: string): Promise<Recovered | null> {
  await ownWalkTab(true);
  expireWalk(scope);
  const saved = read();
  if (!saved) return null;
  if ((saved.step === 2 || saved.pending) && !saved.image) throw new Error("Missing walk photos");
  const { image } = saved;
  if (!image) return { ...saved, files: [] };
  const { iv, bytes } = await get(image.id, photos);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, await photoKey(image.secret), bytes);
  let offset = 0;
  const files = image.files.map(({ name, type, size }) => {
    const file = new File([plain.slice(offset, offset + size)], name, { type });
    offset += size;
    return file;
  });
  if (offset !== plain.byteLength || read()?.image?.id !== image.id || saved.expires <= Date.now()) return null;
  return { ...saved, files };
}

// Only the tab holds the key. Editing text never rewrites the photos.
export async function storeWalk(scope: string, data: WalkFields, files: File[], changed: boolean) {
  await ownWalkTab(true);
  const previous = read();
  if (previous && previous.scope !== scope) throw new Error("Walk session changed");
  if (!changed && files.length && !previous?.image) throw new Error("Missing walk photos");
  const expires = previous?.expires ?? Date.now() + lifetime;
  let image = changed ? null : previous?.image ?? null;
  if (changed && files.length) {
    image = {
      id: expires + ":" + crypto.randomUUID(),
      secret: Array.from(crypto.getRandomValues(new Uint8Array(32))),
      files: files.map(({ name, size, type }) => ({ name, size, type })),
    };
  }
  sessionStorage.setItem(slot, JSON.stringify({ ...data, scope, expires, image }));
  if (!changed) return;
  remove(previous?.image ?? null);
  if (!image) return;
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const bytes = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, await photoKey(image.secret), await new Blob(files).arrayBuffer());
  if (read()?.image?.id === image.id) await set(image.id, { iv, bytes }, photos);
}
