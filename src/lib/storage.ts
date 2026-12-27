import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import type { PhotoStorage } from "@/lib/types";

const EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
};

export function extensionFor(mediaType: string): string {
  return EXTENSIONS[mediaType] ?? "bin";
}

export function uploadDir(): string {
  return path.join(process.cwd(), "data", "uploads");
}

export function safeFileId(id: string): string | null {
  const filename = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|png|webp|gif)$/;
  return filename.test(id) ? id : null;
}

export function photoUrl(id: string): string {
  return `/api/files/${id}`;
}

export async function storePhoto(bytes: Buffer, mediaType: string): Promise<{ url: string; storage: PhotoStorage; id: string }> {
  const id = `${crypto.randomUUID()}.${extensionFor(mediaType)}`;
  const url = photoUrl(id);
  if (process.env.BLOB_READ_WRITE_TOKEN) {
    const { put } = await import("@vercel/blob");
    await put(`walks/${id}`, bytes, {
      access: "private",
      contentType: mediaType,
      token: process.env.BLOB_READ_WRITE_TOKEN,
    });
    return { url, storage: "blob", id };
  }
  const dir = uploadDir();
  await mkdir(dir, { recursive: true });
  await writeFile(path.join(dir, id), bytes);
  return { url, storage: "local", id };
}

export async function readPhoto(id: string, storage: PhotoStorage) {
  if (storage === "blob" && process.env.BLOB_READ_WRITE_TOKEN) {
    const { get } = await import("@vercel/blob");
    const result = await get(`walks/${id}`, { access: "private" });
    if (result?.statusCode !== 200) return null;
    return { body: result.stream, mediaType: result.blob.contentType };
  }
  if (storage !== "local") return null;
  try {
    const bytes = await readFile(path.join(uploadDir(), id));
    const ext = id.split(".").pop();
    const mediaType = Object.entries(EXTENSIONS).find(([, value]) => value === ext)?.[0] ?? "application/octet-stream";
    return { body: new Uint8Array(bytes), mediaType };
  } catch {
    return null;
  }
}
