# Supabase Setup Guide — Astra Ledger

Astra Ledger uses **IndexedDB (Dexie.js)** as its immediate offline-first browser store and **Supabase PostgreSQL + RLS + Private Storage** for background synchronization for supported records—with **no mandatory login wall** and **no Google login requirement**.

## 1. Create a Supabase Project

1. Sign in to [Supabase](https://supabase.com) and create a new project.
2. In **Project Settings → API**, copy:
   - `Project URL` (`NEXT_PUBLIC_SUPABASE_URL`)
   - `Publishable` / `anon` public key (`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or `NEXT_PUBLIC_SUPABASE_ANON_KEY`)
   - Optional server-only `service_role` key (`SUPABASE_SERVICE_ROLE_KEY`, needed only if storing Plaid bank tokens server-side).

## 2. Enable Anonymous Sign-Ins (No Mandatory Login Gate)

1. Open **Authentication → Providers → Anonymous Sign-Ins**.
2. Toggle **Enable Anonymous Sign-Ins** ON.
3. This allows each browser workspace to obtain an isolated PostgreSQL `auth.uid()` automatically in the background without forcing any Google/OAuth login prompt.
4. For optional multi-device sync recovery, keep **Email** provider enabled so users can link an email via OTP inside **Settings → Cloud Sync & Account**.

## 3. Apply Database Schema, RLS, Storage & RPCs

Open the **SQL Editor** in Supabase and execute:

1. `supabase/migrations/001_initial_schema.sql` — Normalized PostgreSQL schema (UUID primary keys, integer minor-unit amounts `BIGINT`, workspace/owner foreign keys, constraints, revision sequence, append-only audit triggers, 30-day recycle purge).
2. `supabase/migrations/002_rls_and_storage.sql` — Row-Level Security (`owner_id = auth.uid()` across every table), private `attachments` storage bucket (`10 MB` limit), and owner-scoped storage policies.
3. `supabase/migrations/003_rpc_atomic_operations.sql` — Server-side atomic PostgreSQL RPC functions (`merge_people`, `allocate_payment`, `reverse_allocation`, `restore_recycle_item`, `purge_record_with_tombstone`, `check_sync_conflicts`).
4. `supabase/migrations/004_attachment_update_policy.sql` — owner-scoped UPDATE for private attachment upload retries.

For an existing installation that already ran 001–003, run only 004; do not reapply the initial schema and policies.

Alternatively, execute `supabase/setup_combined.sql` in one run **only for a new empty database**.

## 4. Configure Environment Variables

Copy `.env.example` to `.env.local`:

```env
NEXT_PUBLIC_SUPABASE_URL="https://your-project-ref.supabase.co"
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="your-publishable-or-anon-key"

# Optional AI Copilot (Free tier: Groq)
GROQ_API_KEY="your-groq-api-key"
```

## 5. Offline-First & Local-Only Mode

If Supabase environment variables are omitted, Astra Ledger continues operating in **Local Only** offline-first mode backed by browser IndexedDB, with full JSON backup export/import (plain & AES-GCM encrypted).

## 6. Verification and limitations

Do not assume every local record type syncs to the cloud. The current implementation is partial; keep JSON backups. Anonymous sessions do not automatically recover on a second device. Check dummy data, owner isolation and attachment uploads before using real data. See PERFORMANCE_REPORT.md.
