# Backup Format Specification — Astra Ledger × My Ledger Pro

## Supported Backup Formats

Astra Ledger's backup engine (`src/database/backupEngine.ts`) natively reads and writes:

1. **Astra Ledger Plain JSON (`formatVersion: "3.0.0"`)**
   - Full export of `workspace`, `people`, `transactions`, `paymentAllocations`, `attachments`, `emiSchedules`, `recurringDefinitions`, `budgets`, `goals`, `goalContributions`, `quarantineItems`, `savedSimulations`, `categories`, `paymentMethods`, `auditLogs`, `recycleBin`, `tombstones`, and sanitized `preferences`.
   - Zero secret/token fields (`userId` tokens, auth credentials) are ever included.
   - Selective scoped exports supported for chosen contacts or transactions.

2. **Astra Ledger Encrypted Backup (`version: "3.0-aes-gcm"`)**
   - Envelope fields:
     - `encrypted: true`
     - `version: "3.0-aes-gcm"`
     - `kdf: "PBKDF2-SHA256"`
     - `iterations: 310000` (OWASP PBKDF2-SHA256 recommendation)
     - `salt`: Base64 16-byte CSPRNG salt
     - `iv`: Base64 12-byte CSPRNG IV
     - `ciphertext`: Base64 AES-256-GCM ciphertext

3. **Legacy My Ledger Pro Encrypted (`version: "2.0-aes-gcm"`)**
   - Decrypted faithfully using `100,000` PBKDF2-SHA256 iterations without breaking historical exports.

4. **Legacy Plain JSON Formats**
   - My Ledger Pro `1.0.0` (e.g., `my-ledger-pro-backup-2026-12-01-final.json` with non-UUID IDs, Unicode directional phone characters, inline transaction attachments, and date-time or date-only fields).
   - My Ledger Pro `2.0.0` (`recordCounts`, `paymentAllocations`, `recycleBin`, `auditLogs`).
   - Astra Ledger `workspace-state.json` (version 2 personal finance snapshots).

## Deterministic ID Mapping & Idempotent Re-Import

- Non-UUID IDs from v1 exports are deterministically mapped via `legacyIdToUuid(rawId, domainPrefix)` so re-importing the same v1 backup produces identical UUIDs and merges idempotently without duplicate contacts or transactions.
- Phone numbers strip invisible Unicode directional marks (`\u202a`–`\u202e`, `\u200e`–`\u200f`, `\u00a0`).
- Two safe restore modes are provided:
  - **Merge**: Upserts new records, preserves local records that have newer `updatedAt` timestamps, and logs skipped conflicts.
  - **Replace**: Automatically creates an in-memory recoverable pre-import snapshot (`recoverableSnapshot`) before clearing workspace stores atomically inside a Dexie `rw` transaction.
