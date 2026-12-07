import {
  getActiveDb,
  getActiveWorkspaceId,
  setActiveIdentity,
  broadcastWorkspaceChange,
  DEMO_WORKSPACE_ID,
} from "@/database/dexie";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "@/lib/supabase/client";
import { useLedgerStore } from "@/store/useLedgerStore";
import type {
  Person,
  CanonicalTransaction,
  PaymentAllocation,
  SyncConflict,
} from "@/lib/types";
import { toMinorUnitsInt, fromMinorUnitsInt } from "@/lib/money";

export interface SyncRunResult {
  success: boolean;
  pushedCount: number;
  pulledCount: number;
  conflictCount: number;
  error?: string;
}

let isSyncRunning = false;
let autoSyncTimer: ReturnType<typeof setTimeout> | null = null;
let retryBackoffMs = 3000;

/**
 * Converts a browser dataUrl (e.g. "data:image/png;base64,...") into a Uint8Array
 * without relying on Node's `Buffer`.
 */
export function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return null;
  const base64 = dataUrl.slice(commaIdx + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Ensures an authenticated Supabase session (anonymous by default if no email session exists)
 * without blocking local usage or showing any login wall.
 */
export async function ensureCloudSession(): Promise<{
  userId: string | null;
  email: string | null;
  authMode: "local" | "anonymous" | "linked";
}> {
  if (!isSupabaseConfigured()) {
    return { userId: null, email: null, authMode: "local" };
  }

  const supabase = getSupabaseBrowserClient();
  if (!supabase) {
    return { userId: null, email: null, authMode: "local" };
  }

  try {
    const { data: sessionData } = await supabase.auth.getSession();
    let user = sessionData.session?.user ?? null;

    if (!user) {
      // Background anonymous session (requires Anonymous Sign-Ins enabled in Supabase)
      const { data: anonData, error: anonErr } = await supabase.auth.signInAnonymously();
      if (anonErr || !anonData.user) {
        return { userId: null, email: null, authMode: "local" };
      }
      user = anonData.user;
    }

    const isAnon = Boolean(user.is_anonymous || !user.email);
    return {
      userId: user.id,
      email: user.email || null,
      authMode: isAnon ? "anonymous" : "linked",
    };
  } catch {
    return { userId: null, email: null, authMode: "local" };
  }
}

/**
 * Links an optional Email OTP to the current anonymous or local account for recovery across devices.
 */
export async function sendEmailOtpForRecovery(email: string): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return { ok: false, error: "Supabase is not configured." };
  try {
    // If anonymous user exists, updateUser links email; otherwise signInWithOtp
    const { data: sessionData } = await supabase.auth.getSession();
    if (sessionData.session?.user?.is_anonymous) {
      const { error } = await supabase.auth.updateUser({ email });
      if (error) return { ok: false, error: error.message };
      return { ok: true };
    }
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: true },
    });
    if (error) return { ok: false, error: error.message };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Failed to send OTP" };
  }
}

export async function verifyEmailOtpForRecovery(
  email: string,
  token: string
): Promise<{ ok: boolean; error?: string }> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return { ok: false, error: "Supabase is not configured." };
  try {
    const { data, error } = await supabase.auth.verifyOtp({
      email,
      token,
      type: "email",
    });
    if (error) return { ok: false, error: error.message };
    if (data.user) {
      useLedgerStore.getState().setSyncState({
        authMode: "linked",
        ownerId: data.user.id,
        ownerEmail: data.user.email || email,
      });
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "OTP verification failed" };
  }
}

export function triggerSyncAfterChange(): void {
  const wsId = getActiveWorkspaceId();
  if (wsId === DEMO_WORKSPACE_ID) return;

  const store = useLedgerStore.getState();
  const prefs = store.preferences;

  if (!isSupabaseConfigured()) {
    store.setSyncState({ status: "local_only", cloudEnabled: false });
    return;
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    store.setSyncState({ status: "offline" });
    return;
  }

  if (prefs && prefs.autoSync === false) {
    store.setSyncState({
      status: "pending",
      pendingCount: store.syncState.pendingCount + 1,
    });
    return;
  }

  if (autoSyncTimer) clearTimeout(autoSyncTimer);
  store.setSyncState({ status: "pending" });
  autoSyncTimer = setTimeout(() => {
    void syncWorkspaceWithCloud();
  }, 2000);
}

/**
 * Ensures the active local workspace exists in Supabase and belongs to the authenticated owner.
 * Never attaches another user's workspace or overwrites local data.
 */
async function ensureRemoteWorkspace(workspaceId: string, ownerId: string): Promise<boolean> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase) return false;

  const activeDb = getActiveDb();
  const localWs = await activeDb.workspaces.get(workspaceId);
  const { data: existing, error: lookupError } = await supabase
    .from("workspaces")
    .select("id, owner_id")
    .eq("id", workspaceId)
    .maybeSingle();

  if (lookupError) throw new Error(`Workspace lookup failed: ${lookupError.message}`);
  if (existing) {
    if (existing.owner_id !== ownerId) {
      // Never attach another user's workspace!
      throw new Error("Workspace ownership mismatch. Local workspace belongs to another cloud identity.");
    }
    return true;
  }

  const { error } = await supabase.from("workspaces").insert({
    id: workspaceId,
    owner_id: ownerId,
    name: localWs?.name || "Personal Sketchbook",
    default_currency: localWs?.defaultCurrency || "INR",
    opening_cash_minor: localWs?.openingCashMinor || 0,
    timezone: localWs?.timezone || "Asia/Kolkata",
    default_country_code: localWs?.defaultCountryCode || "+91",
    is_demo: false,
  });

  return !error;
}

export async function syncWorkspaceWithCloud(): Promise<SyncRunResult> {
  const store = useLedgerStore.getState();
  const workspaceId = getActiveWorkspaceId();

  if (workspaceId === DEMO_WORKSPACE_ID) {
    return { success: true, pushedCount: 0, pulledCount: 0, conflictCount: 0 };
  }

  if (!isSupabaseConfigured()) {
    store.setSyncState({ status: "local_only", cloudEnabled: false });
    return { success: false, pushedCount: 0, pulledCount: 0, conflictCount: 0, error: "Supabase not configured" };
  }

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    store.setSyncState({ status: "offline", error: "Browser is offline" });
    return { success: false, pushedCount: 0, pulledCount: 0, conflictCount: 0, error: "Offline" };
  }

  if (isSyncRunning) {
    return { success: false, pushedCount: 0, pulledCount: 0, conflictCount: 0, error: "Sync already running" };
  }

  isSyncRunning = true;
  store.setSyncState({ status: "syncing", error: null, cloudEnabled: true });

  const activeDb = getActiveDb();

  try {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) throw new Error("Supabase browser client unavailable.");
    const session = await ensureCloudSession();
    if (!session.userId) {
      store.setSyncState({
        status: "offline",
        error: "Unable to establish cloud session. Continuing in local-first mode.",
      });
      return { success: false, pushedCount: 0, pulledCount: 0, conflictCount: 0, error: "No cloud session" };
    }

    const ownerId = session.userId;
    if (getActiveWorkspaceId() !== workspaceId) throw new Error("Workspace changed during synchronization. Retry from the active workspace.");
    const localWorkspace = await activeDb.workspaces.get(workspaceId);
    if (localWorkspace?.ownerId && localWorkspace.ownerId !== "local" && localWorkspace.ownerId !== ownerId) {
      throw new Error("This local workspace belongs to a different cloud session. Recover the original account before syncing.");
    }
    setActiveIdentity(workspaceId, ownerId);
    store.setSyncState({
      authMode: session.authMode,
      ownerId,
      ownerEmail: session.email,
    });

    const wsOk = await ensureRemoteWorkspace(workspaceId, ownerId);
    if (!wsOk) {
      throw new Error("Could not initialize remote workspace.");
    }

    if (localWorkspace?.ownerId === "local") {
      await activeDb.workspaces.update(workspaceId, { ownerId, cloudLinked: true });
    }
    let pushedCount = 0;
    let pulledCount = 0;
    const detectedConflicts: SyncConflict[] = [];

    // 1. Process permanent deletion tombstones from syncQueue
    const deleteQueue = await activeDb.syncQueue
      .filter((q) => q.action === "delete" && (q.status === "pending" || (q.status === "failed" && q.retryCount < 5)))
      .toArray();

    for (const item of deleteQueue) {
      try {
        const { error: purgeError } = await supabase.rpc("purge_record_with_tombstone", {
          p_workspace_id: workspaceId,
          p_table_name: item.table,
          p_record_id: item.recordId,
        });
        if (purgeError) throw new Error(purgeError.message);
        await activeDb.syncQueue.delete(item.id);
        pushedCount++;
      } catch (err) {
        await activeDb.syncQueue.update(item.id, {
          retryCount: item.retryCount + 1,
          lastAttemptAt: new Date().toISOString(),
          error: err instanceof Error ? err.message : "Delete sync failed",
          status: item.retryCount + 1 >= 5 ? "failed" : "pending",
        });
      }
    }

    // 2. Push unsynced people (with conflict check)
    const unsyncedPeople = await activeDb.people
      .filter((p) => !p.syncedAt || p.updatedAt > p.syncedAt)
      .toArray();

    if (unsyncedPeople.length > 0) {
      const remoteExistingPeople: Array<Record<string, unknown>> = [];
      for (let offset = 0; offset < unsyncedPeople.length; offset += 100) {
        const { data, error } = await supabase.from("people").select("*").eq("workspace_id", workspaceId)
          .in("id", unsyncedPeople.slice(offset, offset + 100).map(row => row.id));
        if (error) throw new Error(`people lookup failed: ${error.message}`);
        remoteExistingPeople.push(...(data || []));
      }

      const remoteMap = new Map<string, Record<string, unknown>>(
        ((remoteExistingPeople as Array<Record<string, unknown>>) || []).map((r) => [
          String(r.id),
          r,
        ])
      );
      const toUpsert: Array<Record<string, unknown>> = [];

      for (const p of unsyncedPeople) {
        const remote = remoteMap.get(p.id);
        const remoteVer = Number(remote?.version ?? 1);
        const remoteUpdated = String(remote?.updated_at ?? "");
        if (remote && p.syncedAt && remoteVer > (p.version || 1) - 1 && remoteUpdated > p.syncedAt) {
          detectedConflicts.push({
            id: `conflict_person_${p.id}`,
            table: "people",
            recordId: p.id,
            localRecord: p as unknown as Record<string, unknown>,
            remoteRecord: remote,
            localUpdatedAt: p.updatedAt,
            remoteUpdatedAt: remoteUpdated,
            localVersion: p.version || 1,
            remoteVersion: remoteVer,
          });
          continue;
        }
        toUpsert.push({
          id: p.id,
          workspace_id: workspaceId,
          owner_id: ownerId,
          name: p.name,
          phone: p.phone || null,
          email: p.email || null,
          company: p.company || null,
          address: p.address || null,
          birthday: p.birthday || null,
          notes: p.notes || null,
          tags: p.tags || [],
          favorite: p.favorite,
          archived: p.archived,
          deleted: p.deleted,
          deleted_at: p.deletedAt || null,
          created_at: p.createdAt,
          updated_at: p.updatedAt,
        });
      }

      if (toUpsert.length > 0) {
        for (let offset = 0; offset < toUpsert.length; offset += 100) {
          const batch = toUpsert.slice(offset, offset + 100);
          const { data: written, error } = await supabase.from("people").upsert(batch, { onConflict: "id" }).select("id,version,updated_at");
          if (error) throw new Error(`people push failed: ${error.message}`);
          const results = new Map((written || []).map(row => [String(row.id), row]));
          await activeDb.transaction("rw", [activeDb.people, activeDb.syncQueue], async () => {
            for (const row of batch) {
              const rid = String(row.id);
              const local = await activeDb.people.get(rid);
              const remote = results.get(rid);
              if (!local || !remote || local.updatedAt !== row.updated_at) continue;
              await activeDb.people.update(rid, { syncedAt: String(remote.updated_at), updatedAt: String(remote.updated_at), version: Number(remote.version) });
              await activeDb.syncQueue.where("recordId").equals(rid).filter(q => q.table === "people" && q.action === "upsert").delete();
            }
          });
          pushedCount += batch.length;
        }
      }
    }

    // 3. Push unsynced transactions (with conflict check)
    const unsyncedTxs = await activeDb.transactions
      .filter((t) => !t.syncedAt || t.updatedAt > t.syncedAt)
      .toArray();

    if (unsyncedTxs.length > 0) {
      const remoteExistingTxs: Array<Record<string, unknown>> = [];
      for (let offset = 0; offset < unsyncedTxs.length; offset += 100) {
        const { data, error } = await supabase.from("transactions").select("*").eq("workspace_id", workspaceId)
          .in("id", unsyncedTxs.slice(offset, offset + 100).map(row => row.id));
        if (error) throw new Error(`transactions lookup failed: ${error.message}`);
        remoteExistingTxs.push(...(data || []));
      }

      const remoteMap = new Map<string, Record<string, unknown>>(
        ((remoteExistingTxs as Array<Record<string, unknown>>) || []).map((r) => [
          String(r.id),
          r,
        ])
      );
      const toUpsert: Array<Record<string, unknown>> = [];

      for (const t of unsyncedTxs) {
        const remote = remoteMap.get(t.id);
        const remoteVer = Number(remote?.version ?? 1);
        const remoteUpdated = String(remote?.updated_at ?? "");
        if (remote && t.syncedAt && remoteVer > (t.version || 1) - 1 && remoteUpdated > t.syncedAt) {
          detectedConflicts.push({
            id: `conflict_tx_${t.id}`,
            table: "transactions",
            recordId: t.id,
            localRecord: t as unknown as Record<string, unknown>,
            remoteRecord: remote,
            localUpdatedAt: t.updatedAt,
            remoteUpdatedAt: remoteUpdated,
            localVersion: t.version || 1,
            remoteVersion: remoteVer,
          });
          continue;
        }
        toUpsert.push({
          id: t.id,
          workspace_id: workspaceId,
          owner_id: ownerId,
          person_id: t.personId || null,
          tx_type: t.type,
          amount_minor: t.amountMinor || toMinorUnitsInt(t.amount, t.currency),
          currency: t.currency || "INR",
          tx_date: t.date,
          due_date: t.dueDate || null,
          name: t.name,
          merchant_name: t.merchantName || null,
          category: t.category,
          detailed_category: t.detailedCategory || null,
          payment_method: t.paymentMethod || "Cash",
          notes: t.notes || null,
          tags: t.tags || [],
          ref_number: t.refNumber || null,
          priority: t.priority || "normal",
          status: t.status || "pending",
          source: t.source || "manual",
          recurring: Boolean(t.recurring),
          recurring_interval: t.recurringInterval || null,
          recurring_definition_id: t.recurringDefinitionId || null,
          occurrence_id: t.occurrenceId || null,
          is_interest: Boolean(t.isInterest),
          interest_kind: t.interestKind || null,
          pending: Boolean(t.pending),
          deleted: Boolean(t.deleted),
          deleted_at: t.deletedAt || null,
          created_at: t.createdAt,
          updated_at: t.updatedAt,
        });
      }

      if (toUpsert.length > 0) {
        for (let offset = 0; offset < toUpsert.length; offset += 100) {
          const batch = toUpsert.slice(offset, offset + 100);
          const { data: written, error } = await supabase.from("transactions").upsert(batch, { onConflict: "id" }).select("id,version,updated_at");
          if (error) throw new Error(`transactions push failed: ${error.message}`);
          const results = new Map((written || []).map(row => [String(row.id), row]));
          await activeDb.transaction("rw", [activeDb.transactions, activeDb.syncQueue], async () => {
            for (const row of batch) {
              const rid = String(row.id);
              const local = await activeDb.transactions.get(rid);
              const remote = results.get(rid);
              if (!local || !remote || local.updatedAt !== row.updated_at) continue;
              await activeDb.transactions.update(rid, { syncedAt: String(remote.updated_at), updatedAt: String(remote.updated_at), version: Number(remote.version) });
              await activeDb.syncQueue.where("recordId").equals(rid).filter(q => q.table === "transactions" && q.action === "upsert").delete();
            }
          });
          pushedCount += batch.length;
        }
      }
    }

    // 4. Push unsynced payment allocations
    const unsyncedAllocs = await activeDb.paymentAllocations
      .filter((a) => !a.syncedAt || a.updatedAt > a.syncedAt)
      .toArray();

    if (unsyncedAllocs.length > 0) {
      const payload = unsyncedAllocs.map((a) => ({
        id: a.id,
        workspace_id: workspaceId,
        owner_id: ownerId,
        payment_tx_id: a.paymentTxId,
        loan_tx_id: a.loanTxId,
        amount_minor: a.amountMinor || toMinorUnitsInt(a.amount, a.currency),
        currency: a.currency || "INR",
        is_manual: a.isManual,
        allocated_at: a.allocatedAt,
        deleted: Boolean(a.deleted),
        created_at: a.createdAt,
        updated_at: a.updatedAt,
      }));
      const { error: aErr } = await supabase.from("payment_allocations").upsert(payload, { onConflict: "id" });
      if (aErr) throw new Error(`Allocations push failed: ${aErr.message}`);
      const now = new Date().toISOString();
      for (const a of unsyncedAllocs) {
        await activeDb.paymentAllocations.update(a.id, { syncedAt: now });
      }
      pushedCount += unsyncedAllocs.length;
    }

    // 5. Push unsynced attachments using browser-safe Uint8Array upload
    const unsyncedAtts = await activeDb.attachments.filter((a) => !a.syncedAt).toArray();
    for (const att of unsyncedAtts) {
      try {
        let storagePath = att.storagePath;
        if (!storagePath && att.dataUrl && att.dataUrl.startsWith("data:")) {
          const bytes = dataUrlToUint8Array(att.dataUrl);
          if (bytes) {
            const safeName = att.name.replace(/[^a-zA-Z0-9._-]/g, "_");
            const filePath = `${ownerId}/${workspaceId}/${att.txId || "general"}/${att.id}_${safeName}`;
            const { error: upErr } = await supabase.storage
              .from("attachments")
              .upload(filePath, bytes, { contentType: att.type, upsert: true });
            if (upErr) throw new Error(upErr.message);
            storagePath = filePath;
          }
        }
        if (storagePath && att.txId) {
          const { error: attachmentError } = await supabase.from("attachments").upsert(
            {
              id: att.id,
              workspace_id: workspaceId,
              owner_id: ownerId,
              tx_id: att.txId,
              name: att.name,
              size_bytes: att.size,
              mime_type: att.type,
              storage_path: storagePath,
              deleted: Boolean(att.deleted),
              created_at: att.createdAt,
            },
            { onConflict: "id" }
          );
          if (attachmentError) throw new Error(attachmentError.message);
          await activeDb.attachments.update(att.id, {
            storagePath,
            syncedAt: new Date().toISOString(),
          });
          await activeDb.syncQueue.where("recordId").equals(att.id).filter(q => q.table === "attachments" && q.action === "upsert").delete();
          pushedCount++;
        }
      } catch (attErr) {
        console.warn("Attachment upload skipped:", attErr);
      }
    }

    // 6. Pull tombstones first so deleted records never resurrect
    const { data: remoteTombstones } = await supabase
      .from("deletion_tombstones")
      .select("*")
      .eq("workspace_id", workspaceId)
      .limit(2000);

    const tombstonedKeys = new Set<string>();
    if (remoteTombstones) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const rt of remoteTombstones as Array<Record<string, any>>) {
        const key = `${rt.table_name}:${rt.record_id}`;
        tombstonedKeys.add(key);
        await activeDb.tombstones.put({
          id: `tombstone_${rt.table_name}_${rt.record_id}`,
          workspaceId,
          userId: ownerId,
          table: rt.table_name,
          recordId: rt.record_id,
          deletedAt: rt.deleted_at,
          syncedAt: new Date().toISOString(),
        });
        if (rt.table_name === "people") await activeDb.people.delete(rt.record_id);
        if (rt.table_name === "transactions") await activeDb.transactions.delete(rt.record_id);
      }
    }

    // 7. Paginated Pull of People ordered by revision
    const cursorRec = await activeDb.syncCursors.get(`cursor_${workspaceId}`);
    let maxRevision = cursorRec?.lastRevision || 0;

    let offset = 0;
    const PAGE_SIZE = 500;
    while (true) {
      const { data: remotePeople, error: pullPErr } = await supabase
        .from("people")
        .select("*")
        .eq("workspace_id", workspaceId)
        .gt("revision", cursorRec?.lastRevision || 0)
        .order("revision", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (pullPErr) throw new Error(`Pull people failed: ${pullPErr.message}`);
      if (!remotePeople || remotePeople.length === 0) break;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const rp of remotePeople as Array<Record<string, any>>) {
        if (rp.revision > maxRevision) maxRevision = rp.revision;
        const localTomb = await activeDb.tombstones.get(`tombstone_people_${rp.id}`);
        if (localTomb || tombstonedKeys.has(`people:${rp.id}`)) continue;

        const local = await activeDb.people.get(rp.id);
        if (!local || (local.syncedAt && local.updatedAt <= local.syncedAt && rp.version > (local.version || 1))) {
          const obj: Person = {
            id: rp.id,
            workspaceId,
            userId: rp.owner_id,
            name: rp.name,
            phone: rp.phone || undefined,
            email: rp.email || undefined,
            company: rp.company || undefined,
            address: rp.address || undefined,
            birthday: rp.birthday || undefined,
            notes: rp.notes || undefined,
            tags: rp.tags || [],
            favorite: Boolean(rp.favorite),
            archived: Boolean(rp.archived),
            deleted: Boolean(rp.deleted),
            deletedAt: rp.deleted_at || undefined,
            version: rp.version || 1,
            createdAt: rp.created_at,
            updatedAt: rp.updated_at,
            syncedAt: new Date().toISOString(),
          };
          await activeDb.people.put(obj);
          pulledCount++;
        }
      }
      if (remotePeople.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }

    // 8. Paginated Pull of Transactions ordered by revision
    offset = 0;
    while (true) {
      const { data: remoteTxs, error: pullTErr } = await supabase
        .from("transactions")
        .select("*")
        .eq("workspace_id", workspaceId)
        .gt("revision", cursorRec?.lastRevision || 0)
        .order("revision", { ascending: true })
        .range(offset, offset + PAGE_SIZE - 1);

      if (pullTErr) throw new Error(`Pull transactions failed: ${pullTErr.message}`);
      if (!remoteTxs || remoteTxs.length === 0) break;

      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const rt of remoteTxs as Array<Record<string, any>>) {
        if (rt.revision > maxRevision) maxRevision = rt.revision;
        const localTomb = await activeDb.tombstones.get(`tombstone_transactions_${rt.id}`);
        if (localTomb || tombstonedKeys.has(`transactions:${rt.id}`)) continue;

        const local = await activeDb.transactions.get(rt.id);
        if (!local || (local.syncedAt && local.updatedAt <= local.syncedAt && rt.version > (local.version || 1))) {
          const curr = rt.currency || "INR";
          const obj: CanonicalTransaction = {
            attachments: local?.attachments || [],
            id: rt.id,
            workspaceId,
            userId: rt.owner_id,
            personId: rt.person_id || undefined,
            type: rt.tx_type,
            amount: fromMinorUnitsInt(Number(rt.amount_minor), curr),
            amountMinor: Number(rt.amount_minor),
            currency: curr,
            date: rt.tx_date,
            dueDate: rt.due_date || undefined,
            name: rt.name || "",
            merchantName: rt.merchant_name || undefined,
            category: rt.category || "OTHER",
            detailedCategory: rt.detailed_category || undefined,
            paymentMethod: rt.payment_method || "Cash",
            notes: rt.notes || undefined,
            tags: rt.tags || [],
            refNumber: rt.ref_number || undefined,
            priority: rt.priority || "normal",
            status: rt.status || "pending",
            source: rt.source || "manual",
            recurring: Boolean(rt.recurring),
            recurringInterval: rt.recurring_interval || undefined,
            recurringDefinitionId: rt.recurring_definition_id || undefined,
            occurrenceId: rt.occurrence_id || undefined,
            isInterest: Boolean(rt.is_interest),
            interestKind: rt.interest_kind || undefined,
            pending: Boolean(rt.pending),
            deleted: Boolean(rt.deleted),
            deletedAt: rt.deleted_at || undefined,
            version: rt.version || 1,
            createdAt: rt.created_at,
            updatedAt: rt.updated_at,
            syncedAt: new Date().toISOString(),
          };
          await activeDb.transactions.put(obj);
          pulledCount++;
        }
      }
      if (remoteTxs.length < PAGE_SIZE) break;
      offset += PAGE_SIZE;
    }

    // 9. Pull remote payment allocations
    const { data: remoteAllocs } = await supabase
      .from("payment_allocations")
      .select("*")
      .eq("workspace_id", workspaceId)
      .gt("revision", cursorRec?.lastRevision || 0)
      .limit(2000);

    if (remoteAllocs) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      for (const ra of remoteAllocs as Array<Record<string, any>>) {
        if (ra.revision > maxRevision) maxRevision = ra.revision;
        const local = await activeDb.paymentAllocations.get(ra.id);
        if (!local || ra.version > (local.version || 1)) {
          const curr = ra.currency || "INR";
          const obj: PaymentAllocation = {
            id: ra.id,
            workspaceId,
            userId: ra.owner_id,
            paymentTxId: ra.payment_tx_id,
            loanTxId: ra.loan_tx_id,
            amount: fromMinorUnitsInt(Number(ra.amount_minor), curr),
            amountMinor: Number(ra.amount_minor),
            currency: curr,
            isManual: Boolean(ra.is_manual),
            allocatedAt: ra.allocated_at,
            deleted: Boolean(ra.deleted),
            version: ra.version || 1,
            createdAt: ra.created_at,
            updatedAt: ra.updated_at,
            syncedAt: new Date().toISOString(),
          };
          await activeDb.paymentAllocations.put(obj);
          pulledCount++;
        }
      }
    }

    const now = new Date().toISOString();
    await activeDb.syncCursors.put({
      id: `cursor_${workspaceId}`,
      workspaceId,
      lastRevision: maxRevision,
      lastSyncedAt: now,
    });

    store.setSyncConflicts(detectedConflicts);

    const remainingPending = await activeDb.syncQueue.where("status").equals("pending").count();
    const remainingFailed = await activeDb.syncQueue.where("status").equals("failed").count();

    store.setSyncState({
      status: detectedConflicts.length > 0 ? "conflict" : remainingFailed > 0 ? "failed" : remainingPending > 0 ? "pending" : "synced",
      lastSyncedAt: now,
      pendingCount: remainingPending,
      failedCount: remainingFailed,
      conflictCount: detectedConflicts.length,
      error: null,
    });

    retryBackoffMs = 3000;
    broadcastWorkspaceChange("sync_completed", workspaceId);

    return {
      success: true,
      pushedCount,
      pulledCount,
      conflictCount: detectedConflicts.length,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Cloud synchronization failed";
    const failedCount = await activeDb.syncQueue.where("status").equals("failed").count().catch(() => 1);
    store.setSyncState({
      status: "failed",
      failedCount: Math.max(1, failedCount),
      error: message,
    });
    retryBackoffMs = Math.min(60000, retryBackoffMs * 2);
    return {
      success: false,
      pushedCount: 0,
      pulledCount: 0,
      conflictCount: 0,
      error: message,
    };
  } finally {
    isSyncRunning = false;
  }
}

export async function resolveSyncConflict(
  conflict: SyncConflict,
  resolution: "keep_local" | "keep_remote"
): Promise<void> {
  const activeDb = getActiveDb();
  const store = useLedgerStore.getState();
  const now = new Date().toISOString();

  if (resolution === "keep_local") {
    if (conflict.table === "people") {
      const rec = conflict.localRecord as unknown as Person;
      await activeDb.people.put({
        ...rec,
        version: conflict.remoteVersion + 1,
        updatedAt: now,
        syncedAt: undefined,
      });
    } else {
      const rec = conflict.localRecord as unknown as CanonicalTransaction;
      await activeDb.transactions.put({
        ...rec,
        version: conflict.remoteVersion + 1,
        updatedAt: now,
        syncedAt: undefined,
      });
    }
  } else {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = conflict.remoteRecord as Record<string, any>;
    if (conflict.table === "people") {
      await activeDb.people.put({
        id: r.id,
        workspaceId: r.workspace_id,
        userId: r.owner_id,
        name: r.name,
        phone: r.phone || undefined,
        email: r.email || undefined,
        company: r.company || undefined,
        address: r.address || undefined,
        birthday: r.birthday || undefined,
        notes: r.notes || undefined,
        tags: r.tags || [],
        favorite: Boolean(r.favorite),
        archived: Boolean(r.archived),
        deleted: Boolean(r.deleted),
        deletedAt: r.deleted_at || undefined,
        version: r.version,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        syncedAt: now,
      });
    } else {
      const curr = r.currency || "INR";
      await activeDb.transactions.put({
        id: r.id,
        workspaceId: r.workspace_id,
        userId: r.owner_id,
        personId: r.person_id || undefined,
        type: r.tx_type,
        amount: fromMinorUnitsInt(Number(r.amount_minor), curr),
        amountMinor: Number(r.amount_minor),
        currency: curr,
        date: r.tx_date,
        dueDate: r.due_date || undefined,
        name: r.name || "",
        merchantName: r.merchant_name || undefined,
        category: r.category || "OTHER",
        paymentMethod: r.payment_method || "Cash",
        notes: r.notes || undefined,
        tags: r.tags || [],
        refNumber: r.ref_number || undefined,
        priority: r.priority || "normal",
        status: r.status || "pending",
        source: r.source || "manual",
        recurring: Boolean(r.recurring),
        recurringInterval: r.recurring_interval || undefined,
        deleted: Boolean(r.deleted),
        deletedAt: r.deleted_at || undefined,
        version: r.version,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
        syncedAt: now,
      });
    }
  }

  const remaining = store.syncConflicts.filter((c) => c.id !== conflict.id);
  store.setSyncConflicts(remaining);
  if (resolution === "keep_local") {
    void syncWorkspaceWithCloud();
  }
}

export async function getSignedAttachmentUrl(storagePath: string): Promise<string | null> {
  const supabase = getSupabaseBrowserClient();
  if (!supabase || !storagePath) return null;
  const { data, error } = await supabase.storage
    .from("attachments")
    .createSignedUrl(storagePath, 120);
  if (error || !data?.signedUrl) return null;
  return data.signedUrl;
}
