# Plumb *(formerly `ForemanWalk`)*

Construction field safety walk, PPE checklist, near-miss log, and corrective-action tracking platform.

## Architecture (V2)

| Layer | Technology | Location |
|---|---|---|
| **Backend API** | Go 1.23 (`net/http`, stop-work & overdue evaluator) | `api/main.go` |
| **Database** | Standalone PostgreSQL 17 | `db/schema.sql` |
| **Field Utilities** | Python 3.13 (`incident_severity`, `near_miss_log`, `ppe_check`, `toolbox_talk`) | `tools/` |
| **Web Frontend** | Next.js + Tailwind CSS | `src/` |
| **Infra & Monitoring** | Terraform, Prometheus config, k6 smoke test | `infra/`, `monitoring/`, `loadtest/` |

## Verification

```bash
cd api && go vet ./... && go test -v ./...
```
