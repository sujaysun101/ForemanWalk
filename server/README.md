# ForemanWalk API (in server/)

First slice of the ForemanWalk rewrite to the stack assigned in the Dec 18, 2026 stack audit (section 4.22): a Go API that a local-first Flutter field app syncs against. The Next.js app stays in place until the new stack covers the flow end to end. The Flutter app is the other half of this rewrite and lands as its own slice; this API is what it will sync against.

## What this slice does

Sites and safety inspection records, with offline sync as a first-class part of the API rather than an afterthought:

- POST /api/v1/sync/push takes records a device collected offline, each with a client id and a version.
- A push at the current version updates the record. A re-push of the same version is a duplicate and changes nothing, so a retried upload never creates a second record.
- A push carrying an older version than the server's is a conflict. Safety records are never silently overwritten: the incoming copy is stored in a conflicts table for a person to review, and the server copy stays authoritative.
- GET /api/v1/sync/pull?since= returns every record changed after a timestamp, so a device can catch up.

## Run it

```
cd server
go build -o foremanwalk-api .
FOREMANWALK_API_TOKEN=dev-token FOREMANWALK_DB=./foremanwalk.db ./foremanwalk-api
```

Requests need the header Authorization: Bearer dev-token (the token comes from FOREMANWALK_API_TOKEN). /healthz is open.

## Tests

```
cd server
go test ./...
```

6 tests: the sync engine (first push, duplicate retry, sequential update, stale-push conflict with the server copy preserved) and the HTTP layer (auth rejection in the standard error format, and the site plus push plus pull flow).

## Honest limits of this slice

- The store runs on SQLite here so the sync semantics are testable anywhere. The spec's production store is Postgres; the schema is portable SQL and the move is a driver and DSN change, recorded here so nobody has to guess later.
- Auth is one shared bearer token from the environment. Per-person device enrolment replaces it in the next slice.
- No Flutter app yet, no photo upload yet. Photos are core data in the spec and arrive with the app slice.
