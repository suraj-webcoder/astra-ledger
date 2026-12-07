# Changelog — Astra Ledger × My Ledger Pro Integration

## [2.0.0] — Major Architecture & Lending Upgrade

### Added
- **Unified Database & Sync**: Supabase PostgreSQL schema (`supabase/migrations/001..003`), Row-Level Security, Private Storage attachments, atomic SQL RPCs, and background multi-device sync engine (`src/database/syncEngine.ts`) with revision cursors, deletion tombstones, and conflict resolver UI.
- **Offline-First IndexedDB Persistence**: Workspace-scoped Dexie database (`src/database/dexie.ts`), reactive hooks (`src/components/workspace-provider.tsx`), Zustand store (`src/store/useLedgerStore.ts`), BroadcastChannel cross-tab sync, and PWA manifest/service worker (`src/app/manifest.ts`, `public/sw.js`) with locally bundled `@fontsource` fonts.
- **Lending & Counterparty Ledger System**:
  - People & Ledgers directory (`PeopleTab`), individual drawer (`PersonLedgerDrawer`), contact modal (`PersonFormModal`), duplicate contact detector & atomic merger (`DuplicateMergeModal`), and Overview Lending section (`LendingOverviewSection`).
  - Full 6-type canonical transactions (`income`, `expense`, `given`, `borrowed`, `received`, `repaid` + `transfer`) with Transaction modal (`TransactionModal`), attachments (`AttachmentViewerModal`), explicit payment-to-loan allocation, and explicit net settlement.
  - Interest & EMI Schedule Engine (`LoansEmiTab`) supporting interest-free default, simple interest, and reducing balance schedules.
  - WhatsApp Payment Reminders (`RemindersTab`) with customizable token templates and audit logging.
  - Universal Typo-Tolerant Search (`UniversalSearchTab`, Levenshtein matching + multi-filters).
  - Financial Reports & Printable Statements (`ReportsTab`) with formula-safe CSV/XLSX export.
  - Append-Only Activity & Audit Log (`ActivityLogTab`) and 30-day Recycle Bin (`RecycleBinTab`).
  - Settings, Sync & Encrypted Backups (`SettingsTab`, `backupEngine.ts`) supporting plain/encrypted AES-GCM exports and legacy `1.0.0`/`2.0.0`/`2.0-aes-gcm` + Astra `workspace-state.json` imports.
- **Automated Verification Suite (`tests/`)**: Vitest suite covering lending balances, FIFO + explicit allocations, cashflow separation, multi-currency minor units, EMI schedules, 100k-row performance benchmark, Dexie offline persistence, real v1.0.0 backup import, AES-GCM encryption, workspace isolation, Quick-Add NLP, fuzzy search, WhatsApp, and CWE-1236 sanitization.

### Changed
- Upgraded Astra Ledger's Quick-Add (`quick-add-modal.tsx`), Ledger (`ledger-tab.tsx`), Budgets (`budget-modal.tsx`), Goals (`goal-modal.tsx`), Quarantine Vault (`quarantine-vault.tsx`), Receipt Splitter (`receipt-scanner-modal.tsx`), Subscriptions (`recurring-tab.tsx`), What-If Simulator (`what-if-simulator.tsx`), and AI Copilot (`finance-copilot-context.ts`, `finance-copilot-tools.ts`) to run offline-first on Dexie with full lending awareness.
- Preserved the TypeUI Doodle visual system verbatim across light sketchbook and dark chalkboard themes, refining mobile header top clearance so mobile tabs never overlap the DepthHero tape.

### Removed
- Removed MongoDB/Prisma (`prisma/`, `@prisma/client`, `prisma`), legacy server JSON/memory stores (`src/lib/workspace-store.ts`, `src/lib/db*.ts`), and unused heavy packages (`three`, `@types/three`, `nano`).

## Performance-focused web app revision

Secondary views/dialogs and spreadsheet tools load on demand; reduce mobile compositing, defer unused calculations, preserve local data and update PWA shell caching. Correct recent-only journal/CSV and empty-goal display. Update setup instructions and include owner-scoped attachment update policy. See PERFORMANCE_REPORT.md for actual checks and limitations.
