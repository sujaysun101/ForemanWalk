import { NextResponse, type NextRequest } from "next/server";
import { DEMO_ORG_ID } from "@/lib/brand";
import { getStore } from "@/lib/store";
import { photoUrl, readPhoto, safeFileId } from "@/lib/storage";
import { demoCookieAllowed, getAppSession } from "@/lib/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, context: { params: Promise<{ id: string }> }) {
  const session = await getAppSession();
  const demo = !session && (await demoCookieAllowed());
  if (!session && !demo) return NextResponse.json({ error: "Sign in to view this photo." }, { status: 401 });
  const orgId = demo ? DEMO_ORG_ID : session?.orgId;
  if (!orgId) return NextResponse.json({ error: "Choose a company first." }, { status: 403 });

  const { id } = await context.params;
  const store = getStore({ memory: demo });
  const photo = safeFileId(id) ? await store.getPhotoByUrl(orgId, photoUrl(id)) : null;
  const file = photo && await readPhoto(id, photo.storage);
  if (!file) return NextResponse.json({ error: "Photo not found." }, { status: 404 });
  return new NextResponse(file.body, {
    headers: {
      "Content-Type": file.mediaType,
      "Cache-Control": "private, no-store",
    },
  });
}
