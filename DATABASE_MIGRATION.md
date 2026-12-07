# Database Migration Guide — MongoDB/Prisma → Supabase + IndexedDB

## Architecture Shift

Astra Ledger originally relied on **MongoDB via Prisma** (`prisma/schema.prisma`) with a server JSON fallback (`data/workspace-state.json` / `/tmp`). That architecture has been replaced with:

- **Primary Local Store**: Browser **IndexedDB** via Dexie (`src/database/dexie.ts`), workspace-scoped (`AstraLedger_${workspaceId}`) for immediate zero-latency offline reads/writes.
- **Primary Cloud Database**: **Supabase PostgreSQL** (`supabase/migrations/`) with Row-Level Security (`owner_id = auth.uid()`), monotonic `revision` cursors, soft deletion, 30-day Recycle Bin, and `deletion_tombstones`.

## Legacy Persistence Removed

- Removed `prisma/schema.prisma`, `src/lib/db.ts`, `src/lib/db-availability.ts`, `src/lib/workspace-store.ts`, `src/lib/dashboard.ts`, `src/lib/budgets.ts`, `src/lib/goals.ts`, `src/lib/recurring-items.ts`, and `src/lib/manual-transactions.ts`.
- Uninstalled `@prisma/client`, `prisma`, `three`, `@types/three`, and `nano` from `package.json`.
- Removed `prisma generate` from `package.json`, `vercel.json`, and `Dockerfile`.

## Schema & Data Normalization

| Concept | Legacy MongoDB / Astra JSON | Unified Supabase & IndexedDB |
| :--- | :--- | :--- |
| IDs | String / ObjectID / timestamps | Canonical RFC4122 UUIDs (deterministic SHA-256-derived mapping via `legacyIdToUuid`) |
| Monetary Values | Floating-point floats (`number`) | `BIGINT` minor units (`amount_minor` / `amountMinor`, e.g., paise/cents) + explicit `currency` |
| Transactions | `amount > 0` expense, `< 0` income | 6 canonical types (`income`, `expense`, `given`, `borrowed`, `received`, `repaid` + `transfer`) with always-positive magnitudes |
| Workspaces | Global single workspace | Multi-workspace isolated DB (`workspaces` + `owner_id` composite FK) |
| Deletions | Hard deletes | Soft delete (`deleted`, `deleted_at`) -> `recycle_bin` (30d) -> `deletion_tombstones` |
| Attachments | Inline strings / unpersisted | Dexie `attachments` + Private Supabase Storage (`attachments` bucket, signed URLs) |

## Migrating Existing Data

1. **From Legacy Astra `workspace-state.json`**: Open **Settings & Backups → Restore / Import Backup**, upload `workspace-state.json`. The normalizer (`validateAndNormalizeBackup`) maps opening cash, manual transactions, budgets, goals, and recurring rules cleanly into IndexedDB.
2. **From My Ledger Pro v1.0.0 / v2.0.0 Backups (Plain or Encrypted)**: Upload `.json` (including `my-ledger-pro-backup-2026-12-01-final.json` or encrypted `2.0-aes-gcm` bundles). Non-UUID IDs and embedded attachment/audit arrays are normalized idempotently without duplicate rows.
