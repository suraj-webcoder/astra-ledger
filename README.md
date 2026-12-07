# Astra Ledger — optimized personal finance & lending web app

Astra Ledger retains the TypeUI Doodle hand-drawn sketchbook (Next.js 16, React 19, TypeScript, Tailwind CSS 4, Framer Motion). The lending functionality is adapted from My Ledger Pro. This revision reduces initial loading work, retains the visual design, and includes a mobile-friendly installable PWA.

Original project: https://github.com/Dhuvie/Astra_Ledger — original README identifies an MIT license; retain upstream attribution and verify the original license terms before redistribution. Functional reference: https://github.com/suraj-webcoder/my-lender-2.0. User repository: https://github.com/suraj-webcoder/astra-ledger.

## Features retained

- People, individual ledgers, given/borrowed/received/repaid, income/expenses, transaction CRUD, attachments, duplicate contact matching, EMI and recurring records.
- Dashboard, charts, budgets, goals, subscriptions, simulations, quarantine vault, receipt scratchpad, Quick Add, search, reports, reminders, recycle bin and activity log.
- Local IndexedDB (Dexie), JSON and encrypted backup, optional Supabase cloud sync without a mandatory Google login, optional AI and Plaid.
- Original fonts, notebook colors, border styles, keyboard shortcuts and both themes. Expensive background and modal blur effects are reduced on mobile.

## Run locally (production-speed test)

Use Node.js 20.9+ or Node.js 22 LTS. From this folder:

```powershell
npm ci
Copy-Item .env.example .env.local
```

Edit `.env.local` to contain your existing Supabase configuration (do not commit it):

```env
NEXT_PUBLIC_SUPABASE_URL=https://your-project-ref.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your-public-publishable-key
```

For a **new** database, run SQL files `001`, `002`, `003`, `004` from `supabase/migrations` in order. If you already ran `001`–`003`, **do not rerun them**; only apply `004_attachment_update_policy.sql` if you want the attachment upload retry policy. Enable Supabase anonymous sign-ins. No service-role key is required for core local or ordinary cloud ledger use. See `SUPABASE_SETUP.md`.

```powershell
npm run build
npm run start
```

Open http://localhost:3000. For development only, use `npm run dev`. Development mode may compile pages/modules on demand and is not a valid benchmark of the production web app.

## Vercel deployment

Import the GitHub repository into Vercel. Add `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` to the project's environment variables, then deploy/redeploy. Keep `.env.local` on your own system and out of Git. For optional AI, set GROQ_API_KEY or OPENAI_API_KEY server-side only. Plaid requires its optional credentials and remains disabled by default.

## Update an existing installation safely

1. Export a full JSON backup from the old application and store it privately. Do not clear browser/site data or remove IndexedDB.
2. Back up your old project source and `.env.local`, then replace the source with this revision. Copy your original `.env.local` into the new root.
3. Run `npm ci`, `npm run build`, and `npm run start`; deploy only after checks pass.
4. Open the same site origin and browser profile to keep the existing IndexedDB data. Changing port, hostname, browser profile, or Vercel URL creates a separate browser storage origin. Restore JSON if needed.
5. Refresh once while online to let the service worker update. If needed, unregister the old service worker or clear only its Cache Storage (not IndexedDB or all site data).
6. Test with a dummy person: give ₹5,000, receive ₹2,000, confirm ₹3,000 receivable; edit/delete/restore the transaction, export/import a backup, and check Supabase rows.

## Mobile PWA

Open the deployed HTTPS website on your phone, then use Chrome's Install app/Add to Home screen or Safari's Share → Add to Home Screen. The public shell and previously loaded chunks are cached; visit the relevant screens while online before offline use. First visits to lazily loaded tools require internet until their assets have been cached. Local data stays in IndexedDB subject to browser storage policies; backups remain essential.

## Cloud limitations

Anonymous authentication is browser-session specific; another phone or browser is not automatically signed into the same workspace. Account recovery and multi-device sync must be tested before relying on them. The inherited sync engine covers people, transactions, payment allocations and attachment upload; synchronization of all other record types and full attachment downloads is not complete. Keep local JSON backups and do not rely on cloud as the sole backup. Known database, synchronization and recycle-bin issues require further verification. See `PERFORMANCE_REPORT.md` and `SECURITY_REPORT.md` (historical review).

## Verification

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

This revision received source syntax checks and dependency-free calculation/search assertions. A full dependency installation, Next.js production build, browser profiling, RLS/live Supabase and offline PWA testing were blocked in the review environment by unavailable npm registry DNS. Test locally before using real financial data. No live database was modified during this review.
