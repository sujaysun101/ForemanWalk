import Link from "next/link";
import { appHref } from "@/lib/brand";
import { formatDay } from "@/lib/dates";
import { reviewNotice } from "@/lib/metrics";
import type { Site, Walk } from "@/lib/types";

export function UnreviewedWalks({ walks, sites, basePath }: { walks: Walk[]; sites?: Site[]; basePath: string }) {
  const pending = walks.filter((walk) => walk.unreviewed);
  if (!pending.length) return null;

  const siteNames = new Map(sites?.map((site) => [site.id, site.name]));
  return (
    <section className="rounded-2xl bg-hivis/50 px-4 py-3 text-ink">
      <h2 className="font-heading text-xl font-semibold">{reviewNotice(pending.length)}</h2>
      <p className="text-sm">Photo analysis incomplete. Check for hazards manually.</p>
      <ul className="mt-2 max-h-32 space-y-1 overflow-y-auto text-sm">
        {pending.map((walk) => (
          <li key={walk.id}>
            <Link href={appHref(basePath, `/walks/${walk.id}`)} className="font-medium underline underline-offset-2">
              {sites ? `${siteNames.get(walk.siteId)} · ` : ""}
              {formatDay(walk.walkedOn, { year: "numeric" })} · {walk.conductedBy}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
