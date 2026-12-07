import Dexie, { type Table } from "dexie";
import type {
  Workspace,
  Person,
  CanonicalTransaction,
  PaymentAllocation,
  Attachment,
  EMISchedule,
  EMIInstallment,
  RecurringDefinition,
  BudgetRecord,
  GoalRecord,
  GoalContribution,
  QuarantineRecord,
  SavedSimulation,
  CategoryRecord,
  PaymentMethodRecord,
  AuditLog,
  RecycleItem,
  UserPreferences,
  SyncQueueItem,
  DeletionTombstone,
  SyncCursor,
} from "@/lib/types";
import { generateId, toMinorUnitsInt, toMinorUnits } from "@/lib/money";

export class AstraLedgerDatabase extends Dexie {
  workspaces!: Table<Workspace, string>;
  people!: Table<Person, string>;
  transactions!: Table<CanonicalTransaction, string>;
  paymentAllocations!: Table<PaymentAllocation, string>;
  attachments!: Table<Attachment, string>;
  emiSchedules!: Table<EMISchedule, string>;
  emiInstallments!: Table<EMIInstallment, string>;
  recurringDefinitions!: Table<RecurringDefinition, string>;
  budgets!: Table<BudgetRecord, string>;
  goals!: Table<GoalRecord, string>;
  goalContributions!: Table<GoalContribution, string>;
  quarantineItems!: Table<QuarantineRecord, string>;
  savedSimulations!: Table<SavedSimulation, string>;
  categories!: Table<CategoryRecord, string>;
  paymentMethods!: Table<PaymentMethodRecord, string>;
  auditLogs!: Table<AuditLog, string>;
  recycleBin!: Table<RecycleItem, string>;
  preferences!: Table<UserPreferences, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  tombstones!: Table<DeletionTombstone, string>;
  syncCursors!: Table<SyncCursor, string>;

  constructor(databaseName: string) {
    super(databaseName);

    this.version(1).stores({
      workspaces: "id, ownerId, isDemo, updatedAt",
      people:
        "id, workspaceId, userId, name, phone, email, favorite, archived, deleted, updatedAt, syncedAt",
      transactions:
        "id, workspaceId, userId, personId, [workspaceId+deleted], [workspaceId+personId], [workspaceId+date], type, date, dueDate, status, category, paymentMethod, occurrenceId, source, deleted, updatedAt, syncedAt",
      paymentAllocations:
        "id, workspaceId, userId, paymentTxId, loanTxId, deleted, updatedAt, syncedAt",
      attachments:
        "id, workspaceId, userId, txId, name, type, deleted, createdAt, syncedAt",
      emiSchedules:
        "id, workspaceId, userId, personId, loanTxId, status, deleted, updatedAt, syncedAt",
      emiInstallments: "id, workspaceId, scheduleId, installmentNo, dueDate, status",
      recurringDefinitions:
        "id, workspaceId, userId, personId, cadence, nextDate, paused, deleted, updatedAt",
      budgets: "id, workspaceId, category, deleted, updatedAt",
      goals: "id, workspaceId, targetDate, deleted, updatedAt",
      goalContributions: "id, workspaceId, goalId, contributedAt",
      quarantineItems: "id, workspaceId, status, expiresAt, deleted, updatedAt",
      savedSimulations: "id, workspaceId, deleted, updatedAt",
      categories: "id, workspaceId, slug, kind, deleted",
      paymentMethods: "id, workspaceId, name, deleted",
      auditLogs: "id, workspaceId, userId, entityId, entityType, action, timestamp",
      recycleBin: "id, workspaceId, userId, originalId, type, deletedAt, expiresAt",
      preferences: "id, workspaceId, userId",
      syncQueue:
        "id, workspaceId, userId, table, action, recordId, status, retryCount, createdAt",
      tombstones: "id, workspaceId, userId, table, recordId, deletedAt",
      syncCursors: "id, workspaceId",
    });
  }
}

export const DEFAULT_LOCAL_WORKSPACE_ID = "00000000-0000-4000-8000-000000000001";
export const DEMO_WORKSPACE_ID = "00000000-0000-4000-8000-00000000de00";

const ACTIVE_WS_STORAGE_KEY = "astra_active_workspace_id";

export const DEFAULT_PREFERENCES: Omit<UserPreferences, "id"> = {
  currency: "INR",
  indianNumberFormat: true,
  dateFormat: "DD MMM YYYY",
  theme: "system",
  reducedMotion: false,
  homeTab: "overview",
  autoSync: true,
  whatsappMessageTemplate:
    "Hi {name},\n\nHope you are doing well. This is a gentle reminder regarding the outstanding balance of {amount} for '{notes}' due on {dueDate}.\n\nKindly send the payment at your earliest convenience. Thank you!",
  defaultPaymentMethod: "Cash",
  defaultCountryCode: "+91",
  timezone: "Asia/Kolkata",
  hourlyWage: 800,
};

export const DEFAULT_CATEGORIES: Array<Omit<CategoryRecord, "id" | "workspaceId">> = [
  { name: "Food & Drink", slug: "FOOD_AND_DRINK", kind: "expense", isDefault: true, deleted: false },
  { name: "Housing & Utilities", slug: "RENT_AND_UTILITIES", kind: "expense", isDefault: true, deleted: false },
  { name: "Transportation", slug: "TRANSPORTATION", kind: "expense", isDefault: true, deleted: false },
  { name: "Shopping", slug: "SHOPPING", kind: "expense", isDefault: true, deleted: false },
  { name: "Entertainment", slug: "ENTERTAINMENT", kind: "expense", isDefault: true, deleted: false },
  { name: "Income & Salary", slug: "INCOME", kind: "income", isDefault: true, deleted: false },
  { name: "Personal Loan", slug: "Personal Loan", kind: "lending", isDefault: true, deleted: false },
  { name: "Business Loan", slug: "Business Loan", kind: "lending", isDefault: true, deleted: false },
  { name: "EMI", slug: "EMI", kind: "lending", isDefault: true, deleted: false },
  { name: "Advance", slug: "Advance", kind: "lending", isDefault: true, deleted: false },
  { name: "Rent", slug: "Rent", kind: "both", isDefault: true, deleted: false },
  { name: "Emergency", slug: "Emergency", kind: "both", isDefault: true, deleted: false },
  { name: "Family", slug: "Family", kind: "lending", isDefault: true, deleted: false },
  { name: "Friends", slug: "Friends", kind: "lending", isDefault: true, deleted: false },
  { name: "Other", slug: "OTHER", kind: "both", isDefault: true, deleted: false },
];

export const DEFAULT_PAYMENT_METHODS: string[] = [
  "Cash",
  "UPI",
  "Bank Transfer",
  "Debit Card",
  "Credit Card",
  "Cheque",
  "Wallet",
  "Other",
];

const dbCache = new Map<string, AstraLedgerDatabase>();
let activeWorkspaceId: string = DEFAULT_LOCAL_WORKSPACE_ID;
let activeOwnerId: string = "local";

export function isBrowserEnv(): boolean {
  return typeof window !== "undefined" && typeof indexedDB !== "undefined";
}

export function getStoredWorkspaceId(): string {
  if (!isBrowserEnv()) return DEFAULT_LOCAL_WORKSPACE_ID;
  try {
    const saved = localStorage.getItem(ACTIVE_WS_STORAGE_KEY);
    return saved || DEFAULT_LOCAL_WORKSPACE_ID;
  } catch {
    return DEFAULT_LOCAL_WORKSPACE_ID;
  }
}

/** Use a unique ID for new installations; never orphan an existing legacy workspace. */
let workspaceResolution: Promise<string> | undefined;
export function resolveInitialWorkspaceId(): Promise<string> {
  if (!workspaceResolution) workspaceResolution = (async () => {
    if (!isBrowserEnv()) return DEFAULT_LOCAL_WORKSPACE_ID;
    let stored: string | null = null;
    try { stored = localStorage.getItem(ACTIVE_WS_STORAGE_KEY); } catch { /* use IndexedDB fallback */ }
    if (stored && stored !== DEMO_WORKSPACE_ID) return stored;
    const legacyExists = await Dexie.exists(`AstraLedger_${DEFAULT_LOCAL_WORKSPACE_ID}`);
    const id = legacyExists ? DEFAULT_LOCAL_WORKSPACE_ID : generateId();
    setStoredWorkspaceId(id);
    return id;
  })().catch((error) => { workspaceResolution = undefined; throw error; });
  return workspaceResolution;
}

export function setStoredWorkspaceId(wsId: string): void {
  activeWorkspaceId = wsId;
  if (!isBrowserEnv()) return;
  try {
    localStorage.setItem(ACTIVE_WS_STORAGE_KEY, wsId);
  } catch {
    // Ignore storage errors in restricted environments
  }
}

export function getActiveWorkspaceId(): string {
  return activeWorkspaceId;
}

export function getActiveOwnerId(): string {
  return activeOwnerId;
}

export function setActiveIdentity(workspaceId: string, ownerId: string = "local"): void {
  activeWorkspaceId = workspaceId;
  activeOwnerId = ownerId;
  if (workspaceId !== DEMO_WORKSPACE_ID) {
    setStoredWorkspaceId(workspaceId);
  }
}

export function getWorkspaceDb(workspaceId: string = activeWorkspaceId): AstraLedgerDatabase {
  const safeWs = workspaceId.replace(/[^a-zA-Z0-9_-]/g, "_");
  const dbName = `AstraLedger_${safeWs}`;
  if (dbCache.has(dbName)) {
    return dbCache.get(dbName)!;
  }
  const instance = new AstraLedgerDatabase(dbName);
  dbCache.set(dbName, instance);
  return instance;
}

export function getActiveDb(): AstraLedgerDatabase {
  return getWorkspaceDb(activeWorkspaceId);
}

/**
 * BroadcastChannel for cross-tab reactive sync & state invalidation.
 */
export function broadcastWorkspaceChange(
  event: "mutation" | "sync_completed" | "workspace_switched",
  workspaceId: string = activeWorkspaceId
): void {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const ch = new BroadcastChannel("astra_ledger_events");
    ch.postMessage({ event, workspaceId, timestamp: Date.now() });
    ch.close();
  } catch {
    // Ignore if unavailable
  }
}

/**
 * Ensures workspace metadata, default preferences, categories, and payment methods exist.
 */
export async function initializeWorkspaceDb(
  workspaceId: string = activeWorkspaceId,
  ownerId: string = activeOwnerId,
  options?: { isDemo?: boolean; name?: string }
): Promise<AstraLedgerDatabase> {
  const db = getWorkspaceDb(workspaceId);
  if (!db.isOpen()) {
    await db.open();
  }

  const now = new Date().toISOString();
  const existingWs = await db.workspaces.get(workspaceId);
  if (!existingWs) {
    await db.workspaces.put({
      id: workspaceId,
      ownerId,
      name: options?.name || (options?.isDemo ? "Demo Sketchbook" : "Personal Sketchbook"),
      defaultCurrency: "INR",
      openingCashMinor: 0,
      timezone: "Asia/Kolkata",
      defaultCountryCode: "+91",
      isDemo: Boolean(options?.isDemo || workspaceId === DEMO_WORKSPACE_ID),
      cloudLinked: ownerId !== "local",
      version: 1,
      createdAt: now,
      updatedAt: now,
    });
  }

  const existingPref = await db.preferences.get("user_preferences");
  if (!existingPref) {
    await db.preferences.put({
      id: "user_preferences",
      workspaceId,
      userId: ownerId,
      ...DEFAULT_PREFERENCES,
      updatedAt: now,
    });
  }

  const catCount = await db.categories.count();
  if (catCount === 0) {
    await db.categories.bulkPut(
      DEFAULT_CATEGORIES.map((c) => ({
        ...c,
        id: generateId(),
        workspaceId,
      }))
    );
  }

  const pmCount = await db.paymentMethods.count();
  if (pmCount === 0) {
    await db.paymentMethods.bulkPut(
      DEFAULT_PAYMENT_METHODS.map((name) => ({
        id: generateId(),
        workspaceId,
        name,
        isDefault: true,
        deleted: false,
      }))
    );
  }

  // Run 30-day recycle bin auto-purge on startup
  await cleanupExpiredRecycleBin(db, workspaceId, ownerId);

  return db;
}

export async function getLocalPreferences(
  db: AstraLedgerDatabase = getActiveDb()
): Promise<UserPreferences> {
  const found = await db.preferences.get("user_preferences");
  if (found) return found;
  return {
    id: "user_preferences",
    workspaceId: activeWorkspaceId,
    userId: activeOwnerId,
    ...DEFAULT_PREFERENCES,
  };
}

export async function updateLocalPreferences(
  patch: Partial<UserPreferences>,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<UserPreferences> {
  const current = await getLocalPreferences(db);
  const now = new Date().toISOString();
  const updated: UserPreferences = {
    ...current,
    ...patch,
    id: "user_preferences",
    workspaceId: activeWorkspaceId,
    updatedAt: now,
  };
  await db.preferences.put(updated);
  await queueMutation(db, "preferences", "upsert", "user_preferences", updated);
  await appendAuditLog(db, {
    entityId: "user_preferences",
    entityType: "settings",
    action: "settings_change",
    details: `Updated workspace preferences (${Object.keys(patch).join(", ")})`,
    previousValue: JSON.stringify(current),
    newValue: JSON.stringify(updated),
  });
  broadcastWorkspaceChange("mutation");
  return updated;
}

export async function updateWorkspaceOpeningCash(
  amountMajor: number,
  currency: string = "INR",
  db: AstraLedgerDatabase = getActiveDb()
): Promise<void> {
  const ws = await db.workspaces.get(activeWorkspaceId);
  if (!ws) return;
  const now = new Date().toISOString();
  const nextMinor = toMinorUnitsInt(amountMajor, currency);
  await db.workspaces.update(activeWorkspaceId, {
    openingCashMinor: nextMinor,
    updatedAt: now,
    version: (ws.version || 1) + 1,
  });
  await appendAuditLog(db, {
    entityId: activeWorkspaceId,
    entityType: "settings",
    action: "settings_change",
    details: `Updated opening cash balance to ${toMinorUnits(amountMajor, currency)} ${currency}`,
  });
  broadcastWorkspaceChange("mutation");
}

export async function appendAuditLog(
  db: AstraLedgerDatabase,
  entry: Omit<AuditLog, "id" | "workspaceId" | "userId" | "timestamp">
): Promise<void> {
  await db.auditLogs.put({
    id: generateId(),
    workspaceId: activeWorkspaceId,
    userId: activeOwnerId,
    timestamp: new Date().toISOString(),
    ...entry,
  });
}

export async function queueMutation(
  db: AstraLedgerDatabase,
  table: SyncQueueItem["table"],
  action: SyncQueueItem["action"],
  recordId: string,
  payload: unknown,
  baseVersion?: number
): Promise<void> {
  if (activeWorkspaceId === DEMO_WORKSPACE_ID) return; // Demo records never sync to real cloud!

  const existing = await db.syncQueue
    .where("recordId")
    .equals(recordId)
    .filter((q) => q.table === table && q.status === "pending")
    .first();

  const now = new Date().toISOString();
  if (existing) {
    await db.syncQueue.update(existing.id, {
      action,
      payload,
      baseVersion: baseVersion ?? existing.baseVersion,
      createdAt: now,
    });
    return;
  }

  await db.syncQueue.put({
    id: generateId(),
    workspaceId: activeWorkspaceId,
    userId: activeOwnerId,
    table,
    action,
    recordId,
    payload,
    baseVersion,
    retryCount: 0,
    status: "pending",
    createdAt: now,
  });
}

export async function recordTombstone(
  db: AstraLedgerDatabase,
  table: string,
  recordId: string,
  workspaceId: string = activeWorkspaceId,
  userId: string = activeOwnerId
): Promise<void> {
  const now = new Date().toISOString();
  const tombstoneId = `tombstone_${table}_${recordId}`;
  await db.tombstones.put({
    id: tombstoneId,
    workspaceId,
    userId,
    table,
    recordId,
    deletedAt: now,
  });

  if (workspaceId !== DEMO_WORKSPACE_ID) {
    await db.syncQueue.put({
      id: generateId(),
      workspaceId,
      userId,
      table: table as SyncQueueItem["table"],
      action: "delete",
      recordId,
      payload: { id: recordId, workspaceId },
      retryCount: 0,
      status: "pending",
      createdAt: now,
    });
  }
}

export async function cleanupExpiredRecycleBin(
  db: AstraLedgerDatabase = getActiveDb(),
  workspaceId: string = activeWorkspaceId,
  userId: string = activeOwnerId
): Promise<number> {
  const now = new Date().toISOString();
  let purgedCount = 0;

  try {
    const expired = await db.recycleBin.where("expiresAt").below(now).toArray();
    for (const item of expired) {
      await db.transaction(
        "rw",
        [db.people, db.transactions, db.attachments, db.recycleBin, db.tombstones, db.syncQueue, db.auditLogs],
        async () => {
          const tbl = item.type === "person" ? "people" : "transactions";
          if (item.type === "person") {
            await db.people.delete(item.originalId);
          } else {
            await db.transactions.delete(item.originalId);
            await db.attachments.where("txId").equals(item.originalId).delete();
          }
          await db.recycleBin.delete(item.id);
          await recordTombstone(db, tbl, item.originalId, workspaceId, userId);
          await appendAuditLog(db, {
            entityId: item.originalId,
            entityType: item.type,
            action: "purge",
            details: `Auto-purged expired ${item.type} after 30-day retention window`,
          });
        }
      );
      purgedCount++;
    }
  } catch (err) {
    console.warn("Recycle bin cleanup warning:", err);
  }

  return purgedCount;
}
