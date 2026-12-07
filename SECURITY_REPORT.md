# Security & Hardening Report — Astra Ledger Upgrade

## 1. Authentication & Authorization Model

- **Zero Mandatory Login Wall**: Local IndexedDB works offline immediately; no Google/OAuth gate blocks dashboard entry.
- **Background Anonymous Supabase Auth**: When Supabase is configured, `ensureCloudSession()` establishes an anonymous `auth.uid()` session silently and scopes every PostgreSQL query, trigger, storage object, and RPC call to `owner_id = auth.uid()`.
- **Row-Level Security (`002_rls_and_storage.sql`)**: Enabled across all tables (`workspaces`, `user_preferences`, `people`, `transactions`, `payment_allocations`, `attachments`, `emi_schedules`, `recurring_definitions`, `budgets`, `goals`, `goal_contributions`, `quarantine_items`, `saved_simulations`, `audit_logs`, `recycle_bin`, `deletion_tombstones`).
- **Workspace Isolation**: IndexedDB uses separate databases per workspace (`AstraLedger_${workspaceId}`), verified by automated isolation tests. Isolated Demo Workspace (`00000000-0000-4000-8000-0000000000de`) cannot pollute personal user data.

## 2. Cryptographic & Backup Security

- **Modern Encrypted Backups (`3.0-aes-gcm`)**: AES-256-GCM authenticated encryption with PBKDF2-SHA256 at **310,000 iterations**, unique 16-byte CSPRNG salt, and unique 12-byte IV.
- **Backward Compatibility (`2.0-aes-gcm`)**: Legacy encrypted backups decrypt with exact `100,000` PBKDF2-SHA256 iterations when `version === "2.0-aes-gcm"`.
- **Zero Secrets Exported**: Auth tokens, internal keys, and cloud session identifiers are stripped before backup serialization.
- **Private Attachment Bucket**: Supabase `attachments` bucket is private (`public = false`) with 10 MB size cap, MIME restrictions, and short-lived 120-second signed URLs (`createSignedUrl`).

## 3. Input Validation, Integrity & Injection Prevention

- **Zod Schema Validation**: Strict Zod validation enforced across person/transaction/budget/goal/quarantine mutations, backup envelopes, and API routes.
- **Monetary Precision**: Financial calculations convert floats to exact integer minor units (`toMinorUnitsInt`) prior to addition/subtraction/FIFO/explicit allocation to prevent IEEE-754 rounding drift.
- **CWE-1236 Formula Injection Defense**: CSV (`sanitizeCSVField`) and Excel (`sanitizeSpreadsheetValue`) exports neutralise dangerous leading formula triggers (`=`, `+`, `-`, `@`, tab, CR) by prefixing an apostrophe `'`.
- **WhatsApp Output Encoding & Preview**: Phone digits are sanitized (stripping Unicode LTR/RTL directional marks and non-digits) and reminder messages use `encodeURIComponent` with editable preview before opening `wa.me`.
- **Service Worker Scope (`public/sw.js`)**: Never caches `/api/*`, `/auth/*`, or Supabase URLs.
- **Copilot Privacy Minimization (`finance-chat-panel.tsx`)**: Copilot receives minimized workspace aggregates and counterparty names/balances only; attachment binary data, phone numbers, emails, and backup payloads are excluded, and Copilot tools remain strictly read-only.
