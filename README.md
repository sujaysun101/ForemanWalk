# HiVis

HiVis is a daily safety walk for small construction contractors. A superintendent uploads the photos from the morning round. HiVis files what it sees — missing PPE, fall hazards, housekeeping, and electrical — then assigns the fix to a crew lead with a due date. The site keeps the trend, and the daily log exports as a branded PDF.

## Features

- Companies are Clerk organizations. Sites and crews live inside the company.
- A walk takes several photos. Photos go to private Vercel Blob when `BLOB_READ_WRITE_TOKEN` is set, and to local disk otherwise.
- Claude vision (server-side only) returns findings with severity, a plain-language place in the frame, and an OSHA construction citation (`29 CFR 1926`).
- Corrective actions have an assignee, a due date, and a status: open, in progress, or closed.
- Each walk writes a daily log entry.
- Each site has a trend: findings over time, and open versus closed actions.
- Export a branded PDF safety report for the job file.
- A sample company, Ridge & Co. Builders, is loaded when there is no database. Sample photos are site sketches, not pictures of people.

## Stack

Next.js 16 (App Router), TypeScript, Tailwind CSS v4, shadcn/ui, Lucide, Framer Motion, Clerk, Drizzle ORM, Postgres, Recharts, pdf-lib.

## Local setup

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Without Clerk keys, the app opens the sample company and labels it **Demo data**. With keys, app routes require a signed-in user via `clerkMiddleware`.

Keyless Clerk (no account) for local development:

```bash
npx clerk@latest init
```

That writes temporary dev keys to `.env.local`. Enable Organizations in the Clerk dashboard so a company can be created from the header switcher.

## Environment

See `.env.example` for names. None are required to click through the sample company.

| Name | Used for |
| --- | --- |
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Sign-in and organizations. Without them, routes stay on the labeled sample company. |
| `NEXT_PUBLIC_CLERK_SIGN_IN_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_URL` | Optional. The app also sets `/sign-in` and `/sign-up` on the provider. |
| `NEXT_PUBLIC_CLERK_SIGN_IN_FALLBACK_REDIRECT_URL`, `NEXT_PUBLIC_CLERK_SIGN_UP_FALLBACK_REDIRECT_URL` | Optional post-auth redirects. Default in code is `/dashboard`. |
| `DATABASE_URL` | Postgres (Neon or Supabase). Without it, data stays in memory for the server process. |
| `SEED_ORG_ID` | Clerk organization id to load the sample into. Defaults to the built-in demo org id. |
| `ANTHROPIC_API_KEY` | Live photo readings. Without it, the walk returns a labeled sample reading. |
| `AI_MODEL` | Claude model. Default `claude-sonnet-4-6`. |
| `AI_MAX_TOKENS` | Cap for a reading. Clamped between 256 and 2000. Default 1200. |
| `BLOB_READ_WRITE_TOKEN` | Use a **private** Vercel Blob store for walk photos. Without it, photos are written under `data/uploads`. |
| `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` | Shared rate limit. Without them, each server process keeps its own limit of 8 readings an hour per user. |
| `DEMO_SCREENSHOT` | Set to `1` only while capturing portfolio screenshots. Opens `/demo` without sign-in. Do not set this in production. |
| `NEXT_PUBLIC_APP_URL` | Absolute URL used for metadata. |

### Moving existing public walk photos to private storage

Changing the token does not revoke public links. Keep the app in maintenance mode and pause writes through verification. Back up the database and source bytes securely before changing anything.

1. **Save a restricted manifest before copying.** For every public Blob row record photo row ID, company ID, walk ID, exact original URL, source key, destination key, new app URL, media type, byte count and SHA-256. Verify the walk belongs to that company. The row ID and upload UUID are generated separately: use the filename from the original URL, **not** the row ID.
2. **Validate the entire mapping.** Require the trusted public store’s exact HTTPS origin and canonical path `/walks/<filename>` without escapes, query or fragment. The filename is a lowercase UUIDv4 plus `.jpg`, `.png`, `.webp` or `.gif`. Map it to private `walks/<filename>` and app `/api/files/<filename>`. Stop on missing sources, repeated rows, duplicate sources or destinations across any companies, or conflicts with existing app URLs or private objects. Resolve discrepancies against the backup; never pick the first match or overwrite.
3. **Copy without overwrite.** Read back each private object and compare its length, digest and media type with the manifest. Keep the public originals until verification. In one transaction lock against concurrent changes, recheck uniqueness and ownership, and update only rows matching the recorded ID, company, walk, Blob storage and old URL. Require exactly one update per entry and reconcile all counts before commit; roll back on any mismatch.
4. **Verify and retire.** With the private store configured, verify the owning company receives the expected bytes and a different company receives 404. Retire public copies, confirm public access is gone (including cached copies), then resume traffic.
5. **If interrupted**, keep traffic paused. Reconcile the saved manifest with current rows and objects before retrying. Reuse only verified copies from this run; copy missing ones. If all rows still match the old URLs, retry the transaction; if all match the new URLs, resume verification and cleanup. Stop for mixed or unexpected state. Restore missing private bytes from the verified backup, never by reopening public access.

## Database

For a **new** database:

```bash
npm run db:generate
npm run db:migrate
```

Optional sample setup only — **never run as part of a restore**. `npm run db:seed` loads Ridge & Co. Builders (Harborline Apartments and Cedar Street Clinic) into `SEED_ORG_ID` only when that company is empty. If any company records exist, including a partial restore, setup reports a skip and leaves them unchanged. Use a new, empty organization for a fresh sample. If `DATABASE_URL` is missing, the seed command exits without writing anything — the in-memory store already has that company.

Run `node --import tsx --test scripts/seed.test.ts` with Docker running to test setup against disposable local Postgres. The test ignores your configured database.

### Back up and restore local walk photos and records

Use this for Postgres (`DATABASE_URL` set) and local disk (`BLOB_READ_WRITE_TOKEN` unset), not the in-memory demo or hosted photos. Postgres holds walks, daily logs and photo URLs. The bytes for `/api/files/<filename>` live in `data/uploads/<filename>` under the app's working directory.

**Back up together.** Pause writes. For verification, privately record a walk's notes, daily log, photo URLs and the SHA-256 of each downloaded original. Stop the app and all other writers until both copies finish.

Run from the app root in Bash with PostgreSQL tools, tar and sha256sum. Export `PGHOST`, `PGPORT`, `PGUSER` and `PGDATABASE` to match the local source in `DATABASE_URL`. Set `backup` to a new absolute directory outside the project on private backup storage.

```bash
(
  set -eu
  umask 077
  mkdir "${backup:?}"
  pg_dump -Fc -d "${PGDATABASE:?}" -f "$backup/records.dump"
  tar -cf "$backup/photos.tar" data/uploads
  cd "$backup"
  sha256sum records.dump photos.tar > SHA256SUMS
)
```

Keep the three files together. Stop on any error; never use a partial backup or mix dates.

**Restore offline.** Use a clean copy of the same app version with no `data/uploads`. Set `backup` to the trusted backup directory and point the PostgreSQL tools at the local recovery server. The example creates a new database named `hivis_recovered`; use a role that can create it. Run from the clean app root as the app user:

```bash
(
  set -eu
  umask 077
  (cd "${backup:?}" && sha256sum -c SHA256SUMS)
  mkdir -p data
  mkdir data/uploads
  createdb -T template0 hivis_recovered
  pg_restore --exit-on-error --no-owner --no-acl -d hivis_recovered "$backup/records.dump"
  tar -xf "$backup/photos.tar"
)
```

**Verify before reopening.** Point `DATABASE_URL` at `hivis_recovered`, leave Blob disabled and restart the app privately. In the original organization, compare a known walk's notes and linked daily log with the originals. Fetch its original photo URLs without browser cache and compare each download's SHA-256 with the source. A matching PDF alone doesn't verify photos. If a photo fails, check its exact filename and the app user's read access under `data/uploads` before allowing writes.

## Scripts

- `npm run dev` — local app
- `npm run build` — production build
- `npm run lint` — ESLint
- `npm run screenshot` — write `public/portfolio-screenshot.png` and `public/portfolio-screenshot-landing.png` (dev server must be running with `DEMO_SCREENSHOT=1`)

## What is real, and what is sample

- **Real when configured:** Clerk organizations, Postgres rows, Vercel Blob uploads, Claude vision on the photos you upload, Upstash rate limits, PDF export from stored walks.
- **Sample when unconfigured:** the Ridge & Co. company (clearly labeled Demo data), sketch photos, and a sample photo reading when `ANTHROPIC_API_KEY` is absent. The sample reading is not a vision result for the uploaded file.
- OSHA citations are a filing aid. HiVis does not certify compliance.
