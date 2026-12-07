# Optimization review

## Changes applied

- Split 16 secondary screens and 12 dialogs into on-demand Next.js chunks. Closed dialogs no longer mount their expensive logic at startup. Overview stays the primary screen.
- Excel parsing/export and markdown rendering load on demand; Copilot no longer prepares customer snapshots or checks AI status while closed.
- Removed redundant forced refreshes after local Dexie mutations; Dexie live queries remain reactive. Added visible local startup and error recovery states. Cloud synchronization starts separately from the local startup.
- Indexed duplicate matching, grouped per-person lookups, deferred collapsed lending details. Shorter tab transition, mobile compositing reductions, reduced-motion preference respected.
- Static public app shell, safer service worker cache scope, bounded navigation fetch, initial asset warm-up, 192/512px install icons. Offline tools still require cached modules.
- Full ledger and CSV history instead of recent-only dashboard preview, and correct zero/actual goal progress instead of a fake funded balance.
- Fresh installations use unique workspace IDs; existing workspace IDs and local IndexedDB are preserved. Supabase calls have timeouts; large people/transaction push lookups and writes use batches of 100. Several swallowed sync errors now surface, and partial sync status no longer automatically claims Synced. Existing cloud engine is not a complete sync solution.
- Updated production run/deployment commands and generated combined migration; added optional storage UPDATE migration without changing existing database records.
- Removed 10 documentation screenshots from public assets; they were not runtime UI assets. Removed the private environment file from the distributed ZIP. Existing functionality and source assets were retained. Original visual style is intended to be preserved but has not been visually regression-tested.

## Verification performed

- All TypeScript/TSX files parsed with the installed TypeScript parser; service worker JavaScript syntax checked.
- Local module path checks.
- Existing 13 calculation/precision/recurrence/performance cases and 4 Quick Add/search/WhatsApp/CSV cases executed through a dependency-free Node assertion adapter, plus one duplicate grouping smoke test: 18 passed, 0 failed. This is not a full Vitest run. The existing 100,000-transaction performance assertion passed on the review machine only, not on a phone.
- npm registry DNS unavailable (`Could not resolve host: registry.npmjs.org`). No dependency-backed typecheck, lint, Vitest IndexedDB suite, full Next.js production build, browser/mobile benchmark, live database, or offline service worker verification completed here.

## Important remaining work

- Run the real install/build/test commands on the development machine. Measure production page load on your actual PC and phone; exact speed improvement cannot be quantified from source inspection.
- Inherited full-entity sync, attachment download/cleanup, tombstone ordering and purge semantics, conflict resolution, account recovery and multi-device identity are incomplete or not verified. Never clear IndexedDB or trust cloud as the sole backup. Validate with dummy records first.
- The original migrations were not executed or modified in any live database. Migration 004 is optional for existing projects and should be tested.
