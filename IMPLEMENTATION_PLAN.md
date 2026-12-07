# Astra Ledger × My Ledger Pro — Implementation Plan & Feature Parity Matrix

## 1. Executive Summary

This document captures the baseline inspection of **Astra Ledger** (`Next.js 16.2.1`, `React 19.2.4`, `Tailwind CSS 4`, `TypeUI Doodle`, `Framer Motion 12`) and the functional reference **My Ledger Pro** (`Dexie.js`, `Supabase PostgreSQL`, `Zustand`, `Zod`, personal lending & borrowing engine), and establishes the concrete upgrade plan.

### Core Architectural Goals
1. **100% UI & Design Preservation**: Keep Astra Ledger's TypeUI Doodle sketchbook UI (`#FBF9F4` cream paper / `#151922` dark chalkboard, `Delius Swash Caps` + `Patrick Hand` + `JetBrains Mono`, 28px grid, binder punch-holes, pink margin rule, washi tape, Framer Motion animations, 3-item right command header) intact.
2. **True Offline-First Persistence**: Replace Astra Ledger's server-file / ephemeral memory (`workspace-store.ts`) and MongoDB/Prisma layer with **workspace-scoped IndexedDB (Dexie.js)** as the immediate local source of truth and **Supabase PostgreSQL + RLS + Private Storage** as the unified cloud persistence layer.
3. **No Mandatory Login / No Google OAuth**: Open directly to the dashboard. Run in local-only mode without Supabase configuration, or seamlessly establish an anonymous Supabase session in the background when Supabase is configured, with optional Email OTP / account linking in Settings.
4. **Complete Personal Lending & Borrowing Engine**: Support all 6 transaction types (`income`, `expense`, `given`, `borrowed`, `received`, `repaid`) with integer-minor-unit (paise/cent) precision, strict per-person balance isolation, corrected FIFO + explicit payment allocation (no double-spending), EMI & interest schedules, and recurring transaction generation.
5. **Complete Backup Compatibility**: Import real My Ledger Pro v1.0.0 and v2.0.0 JSON backups (including non-UUID legacy IDs and `2.0-aes-gcm` encrypted backups), export plain and encrypted backups, and preserve Excel/CSV import and sanitized CSV/Excel/PDF/print exports.

---

## 2. Feature Parity Matrix

| Feature Area | Astra Ledger (Baseline) | My Ledger Pro (Reference) | Target Status | Action Required |
| :--- | :--- | :--- | :--- | :--- |
| **UI / TypeUI Doodle Design** | Full (`globals.css`, `DepthHero`, 10 tabs/modals) | Apple-inspired UI (to be excluded) | Preserve Astra UI | Keep all Astra visual tokens, fonts, SVG doodles, and Framer Motion transitions; style all new features in TypeUI Doodle |
| **Overview Dashboard** | Net liquidity, inflow, burn, runway, goal progress, recent activity, 6m trend, TemporalWarp | Receivable, payable, net balance, overdue dues | Combined | Retain Overview cards/charts; add collapsible/compact Personal Lending Overview section (Will Receive, Need to Pay, Net Position, Overdue) |
| **Trends / Analytics** | Cashflow curves, category breakdown, top merchants | Payment method breakdown | Combined | Preserve Trends; add lending/repayment monthly trends & payment method breakdown |
| **Budgets** | Category caps, daily pace, embedded Copilot | N/A | Migrated to Dexie/Supabase | Persist budgets in IndexedDB & Supabase; ensure loan principal repayments never consume category budgets |
| **Goals** | Savings targets, contributions, confetti | N/A | Migrated to Dexie/Supabase | Persist goals & contributions in IndexedDB & Supabase |
| **Subscriptions / Recurring** | Recurring commitments, pruning simulator | Recurring `given`/`borrowed`/`received`/`repaid` | Combined & Fixed | Persist recurring definitions in IndexedDB/Supabase; add daily/weekly/monthly/quarterly/yearly generation with idempotent occurrence IDs |
| **Ledger (Transactions)** | Searchable journal, Excel import, CSV export; **no edit/single-delete** | Create/edit/delete/restore 4 lending types, attachments, allocations | Complete 6-type Ledger | Support `income`, `expense`, `given`, `borrowed`, `received`, `repaid`; add edit, soft-delete, duplicate, bulk delete, allocations, attachments |
| **People & Individual Ledgers** | Missing | Full People directory, favorite/archive, duplicate merge, individual person ledger | New (Doodle UI) | Add `People` tab + Individual Person Ledger drawer/panel + Duplicate Merge modal in Doodle style |
| **What-If Multiverse** | Interactive branching, compound yield, presets | N/A | Preserved + Persistable | Keep interactive simulator; support saving/loading scenarios in local/cloud workspace & backups |
| **Leak Audit Sentinel** | Weekend burn, micro-splurges, vampire subs, 50/30/20/FIRE/Bootstrapper | N/A | Preserved | Keep intact, exclude lending principal from expense leak calculations |
| **Quarantine Vault** | 72h cooling locker, life-energy wage (**ephemeral `useState`**) | N/A | Preserved + Persisted | Persist quarantine items in IndexedDB/Supabase; fix `/api/quick-add` payload bug |
| **Crisis Stress-Test** | Macro shock sliders, Defcon rating, Austerity toggle | N/A | Preserved | Keep intact, powered by live reactive workspace data |
| **Receipt Scratchpad** | Interactive strike-through splitter + quick-add log | N/A | Preserved | Keep intact, route logging through unified Dexie + API persistence |
| **Quick Add (NLP)** | Basic expense/income parsing; **structured form posts to non-existent `/api/transactions`** | N/A | Upgraded + Fixed | Support lending phrases ("Gave Rahul 5000", "Borrowed 20000 from Mohan", etc.), editable preview, inline person creation, offline parser |
| **Astra Doodle Copilot** | Streaming Groq/OpenAI + 7 tools | N/A | Extended | Add deterministic lending/people/overdue tools; keep read-only by default & require confirmation for writes |
| **Database & Persistence** | MongoDB/Prisma + `/tmp` or `data/workspace-state.json` + memory fallback | Dexie.js + Supabase PostgreSQL + RLS + Storage | Unified Dexie + Supabase | Remove Prisma/MongoDB; implement versioned SQL migrations (`supabase/migrations/`) + workspace-scoped Dexie DB |
| **Auth Model** | None (single shared workspace) | Mandatory Google OAuth | No Login Screen | Direct dashboard entry; local workspace offline; background Supabase Anonymous Auth + optional Email OTP linking in Settings |
| **Cloud Sync** | None | `syncEngine.ts` (needs fixes) | Hardened Sync | Queue, incremental push/pull, pagination, conflict detection & UI, tombstones, cross-tab `BroadcastChannel`, browser-safe attachment upload |
| **Financial Engine** | Signed float amounts (`amount < 0` income) | `calculationEngine.ts` (has double-allocation & archive bugs) | Audited Engine | Integer paise/minor-unit arithmetic, explicit allocation reservation before FIFO, archived people kept in totals, single canonical engine |
| **Loans, Interest & EMI** | Missing | Partial (`calculateEMIAmount`, `generateEMISchedule`, `trackInstallments`) | Complete | Full EMI schedule generation, installment tracking, early payment/settlement, rounding residual adjustment |
| **Universal Search** | Basic substring filter in Ledger | Levenshtein fuzzy search (`searchEngine.ts`) | Integrated | Typo-tolerant search modal/view across people, transactions, tags, notes, amounts, dates, refNumbers, with full filters |
| **WhatsApp Reminders** | Missing | `whatsapp.ts` + `RemindersView` | Integrated | Editable templates, `+91` default, phone sanitizer (strips directional marks), logged reminder actions |
| **Attachments / Proofs** | Missing | Base64 in Dexie + private Supabase bucket (**broken `Buffer` check in browser**) | Fixed & Integrated | Multi-file images/PDFs, preview modal, browser `Uint8Array` upload, short-lived signed URLs, coordinated deletion |
| **Recycle Bin (30-Day)** | Missing | Soft-delete + 30-day expiry + restore/purge | Integrated | Search/filter, individual/bulk restore, permanent delete with tombstones, safer Archive prompt on people with balances |
| **Audit Log** | Missing (only Leak Audit) | Append-only audit log timeline | Integrated | Chronological Doodle timeline for all entity changes, merges, reminders, imports, settings |
| **JSON Backup & Encryption** | Missing (Excel/CSV only) | v2.0.0 JSON + `2.0-aes-gcm` | Complete | Import v1.0.0 & v2.0.0 & `2.0-aes-gcm` legacy backups (with non-UUID ID mapping), export plain & encrypted backups, merge/replace preview |
| **Reports & Statements** | CSV export only | Per-person CSV with CWE-1236 defense | Complete | Person statement, receivable/payable/overdue/EMI/method/income-expense reports; CSV, XLSX, Print/PDF with formula-injection sanitization |
| **PWA & Offline Shell** | Icons only; no manifest/SW | `manifest.ts` + `sw.js` | Complete | Web app manifest, Astra Doodle icons, safe versioned Service Worker (never caches Supabase/API auth data) |

---

## 3. Existing Bugs & Gaps Discovered in Code Audit

### Astra Ledger Bugs
1. **Broken Structured Quick-Add Route**: `src/components/quick-add-modal.tsx` line 124 posts to `/api/transactions` (404 — actual route is `/api/manual-transactions`).
2. **Broken Quarantine Approval Payload**: `src/components/quarantine-vault.tsx` line 162 sends `{ rawText }` to `/api/quick-add`, whereas `/api/quick-add` expects `{ command }`.
3. **Ephemeral Quarantine & Simulator State**: `QuarantineVault` stores items only in `useState`, losing data on refresh.
4. **Destructive Collection-Wide DELETE**: `src/app/api/manual-transactions/route.ts` `DELETE` wipes all manual transactions; no per-record edit/delete exists.
5. **No True Offline Browser Persistence**: `workspace-store.ts` writes to server filesystem or `/tmp`/in-memory cache, which fails offline and loses data on serverless cold starts.
6. **Layout Font Mismatch**: `src/app/layout.tsx` loads `DM_Sans` while `globals.css` uses `Delius Swash Caps`, `Patrick Hand`, and `JetBrains Mono` via Google Fonts `@import`.

### My Ledger Pro Bugs (to Fix During Integration)
1. **Allocation Double-Counting Bug**: `calculationEngine.ts` `calculateCustomerOverdue()` does not deduct explicitly allocated payment amounts from the `totalReceived` / `totalRepaid` FIFO pool.
2. **Archived People Totals Bug**: `calculateDashboardSummary()` filters out `archivedPersonIds` from active transactions, silently hiding real outstanding receivables/payables.
3. **Zod Schema vs Form Type Mismatch**: `TransactionFormModal.tsx` passes `tags: string[]` to `transactionSchema` which expects `z.string().optional()`.
4. **Browser Attachment Upload Bug**: `syncEngine.ts` line 288 uses `typeof Buffer !== "undefined"`, causing attachment uploads to silently skip in browser environments.
5. **Sync Gaps**: `syncEngine.ts` lacks pagination (`.range()`), lacks conflict detection when local unsynced changes collide with bumped remote `version`, and omits pulling `recycleBin`, `auditLogs`, `emiSchedules`, `userSettings`, and `tombstones`.
6. **Recurring Generator Gaps**: `generateRecurringTransactions()` ignores `"quarterly"`, lacks unique occurrence IDs (allowing duplicate generation across tabs/devices), and uses `new Date(t.date)` instead of `parseDateOnly`.
7. **WhatsApp Phone Sanitization**: Real backup phone numbers contain invisible Unicode directional marks (`\u202a`, `\u202c`) and non-breaking spaces; `replace(/[^0-9]/g, "")` handles digits, and display/formatting must handle them cleanly.

---

## 4. Database & Persistence Architecture

### Canonical Local IndexedDB (`AstraLedger_${workspaceId}`) via Dexie.js
- `workspaces`: workspace metadata, opening cash balance, display currency, cloud link state
- `people`: counterparties (`id`, `workspaceId`, `name`, `phone`, `email`, `company`, `address`, `birthday`, `notes`, `tags`, `favorite`, `archived`, `deleted`, `version`, `createdAt`, `updatedAt`, `syncedAt`)
- `transactions`: unified canonical model covering `income`, `expense`, `given`, `borrowed`, `received`, `repaid`, with `amountMinor` (integer minor units) + `amount` (safe decimal), `currency`, `personId?`, `date`, `dueDate?`, `paymentMethod`, `category`, `merchantName?`, `notes?`, `tags`, `refNumber?`, `priority`, `status`, `recurring`, `recurringInterval`, `recurringGroupId`, `occurrenceId`, `source` (`manual` | `plaid` | `import` | `recurring` | `quarantine`), `deleted`, `version`, `createdAt`, `updatedAt`, `syncedAt`
- `paymentAllocations`: explicit links between `paymentTxId` and `loanTxId`
- `attachments`: metadata + `dataUrl`/Blob bytes + `storagePath`
- `emiSchedules` & `emiInstallments`: interest & installment tracking
- `recurringDefinitions`: recurring templates & pause/cancel state
- `budgets`: monthly category limits
- `goals` & `goalContributions`: savings milestones
- `quarantineItems`: 72h cooling-off items
- `savedSimulations`: What-If multiverse saved scenarios
- `categories` & `paymentMethods`: custom + default lists
- `auditLogs`: append-only activity log
- `recycleBin`: 30-day soft-delete records
- `syncQueue` & `syncState` & `tombstones`: idempotent mutation queue, cursor tracking, permanent deletion tombstones
- `settings`: user preferences

### Supabase PostgreSQL Schema (`supabase/migrations/`)
- `001_initial_schema.sql`: All tables with `UUID` / `TEXT` keys, `workspace_id`, `owner_id` (`auth.uid()`), `amount_minor BIGINT`, `version INTEGER`, `deleted BOOLEAN`, foreign keys, constraints (`CHECK`), indexes, triggers (`increment_record_version`, `prevent_audit_log_modification`, `purge_expired_recycle_items`).
- `002_rls_and_storage.sql`: Granular `SELECT`, `INSERT`, `UPDATE`, `DELETE` RLS policies with `WITH CHECK` on every table; private `attachments` storage bucket scoped to `${auth.uid()}/...`.
- `003_rpc_atomic_operations.sql`: Atomic PostgreSQL RPC functions (`merge_people`, `allocate_payment`, `reverse_allocation`, `restore_recycle_item`, `purge_record_with_tombstone`, `finalize_backup_import`, `check_sync_conflicts`).
- `supabase/setup_combined.sql`: Combined idempotent script for single-paste Supabase SQL Editor setup.

---

## 5. Implementation Phases
- **Phase 1**: Inspect repos, capture baseline screenshots & build check, document plan.
- **Phase 2**: Install packages (`@supabase/supabase-js`, `@supabase/ssr`, `dexie`, `dexie-react-hooks`, `zod`, `zustand`, `vitest`, `@playwright/test`), remove Prisma/MongoDB scripts, define types, Zod schemas, Dexie schema, Supabase SQL migrations.
- **Phase 3**: Implement integer-minor-unit math, corrected calculation engine, EMI engine, recurring generator, validation, and unit tests.
- **Phase 4**: Build local-first workspace provider + Zustand store + People tab, Individual Person Ledger, 6-type Transaction CRUD, and Overview Personal Lending summary.
- **Phase 5**: Implement Bidirectional Sync Engine, Conflict Resolution UI, Attachment Storage, Duplicate Merge, Audit Log, 30-day Recycle Bin, and Legacy + New JSON/Encrypted Backup Import/Export.
- **Phase 6**: Implement EMI/Loans view, WhatsApp Reminders, Universal Fuzzy Search, Financial Reports (CSV/XLSX/Print/PDF), and upgraded NLP Quick Add.
- **Phase 7**: Migrate Budgets, Goals, Subscriptions, Multiverse Simulator, Leak Audit, Quarantine Vault, Receipt Scratchpad, Copilot Tools, Plaid/Groq optional routes, Settings view, and PWA manifest/SW.
- **Phase 8–10**: Visual regression comparison against `public/screenshots/*`, full automated test suite execution, `tsc --noEmit`, `eslint`, `npm run build`, and final documentation deliverables.
