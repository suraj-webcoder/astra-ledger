import {
  getActiveDb,
  getActiveWorkspaceId,
  getActiveOwnerId,
  getLocalPreferences,
  appendAuditLog,
  queueMutation,
  broadcastWorkspaceChange,
  type AstraLedgerDatabase,
} from "@/database/dexie";
import type {
  AstraBackupData,
  LegacyBackupData,
  Person,
  CanonicalTransaction,
  PaymentAllocation,
  Attachment,
  AuditLog,
  RecycleItem,
  UserPreferences,
  TransactionType,
} from "@/lib/types";
import {
  legacyIdToUuid,
  toMinorUnits,
  toMinorUnitsInt,
  cleanPhoneString,
  parseDateOnly,
  toDateOnlyString,
  generateId,
} from "@/lib/money";

// ============================================================================
// ENCRYPTION & DECRYPTION (SUPPORTS LEGACY 2.0-aes-gcm + NEW 3.0-aes-gcm)
// ============================================================================

const MODERN_PBKDF2_ITERATIONS = 310000;
const LEGACY_PBKDF2_ITERATIONS = 100000;

function bufferToBase64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function encryptBackupData(
  dataString: string,
  password: string,
  options?: { legacyCompatible?: boolean }
): Promise<string> {
  const iterations = options?.legacyCompatible
    ? LEGACY_PBKDF2_ITERATIONS
    : MODERN_PBKDF2_ITERATIONS;
  const version = options?.legacyCompatible ? "2.0-aes-gcm" : "3.0-aes-gcm";

  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  const key = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"]
  );

  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    enc.encode(dataString)
  );

  return JSON.stringify({
    encrypted: true,
    version,
    kdf: "PBKDF2-SHA256",
    iterations,
    salt: bufferToBase64(salt),
    iv: bufferToBase64(iv),
    ciphertext: bufferToBase64(ciphertext),
  });
}

export async function decryptBackupData(
  encryptedPayloadString: string,
  password: string
): Promise<string> {
  const payload = JSON.parse(encryptedPayloadString) as {
    encrypted?: boolean;
    version?: string;
    iterations?: number;
    salt?: string;
    iv?: string;
    ciphertext?: string;
  };

  if (!payload.encrypted || !payload.ciphertext || !payload.salt || !payload.iv) {
    throw new Error("Invalid encrypted backup envelope.");
  }

  // Never silently alter legacy 2.0-aes-gcm decryption parameters
  const iterations =
    payload.version === "2.0-aes-gcm"
      ? LEGACY_PBKDF2_ITERATIONS
      : typeof payload.iterations === "number" && payload.iterations >= 100000
      ? payload.iterations
      : MODERN_PBKDF2_ITERATIONS;

  const salt = base64ToUint8Array(payload.salt);
  const iv = base64ToUint8Array(payload.iv);
  const ciphertext = base64ToUint8Array(payload.ciphertext);

  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    { name: "PBKDF2" },
    false,
    ["deriveKey"]
  );

  const key = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt as BufferSource,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"]
  );

  try {
    const decrypted = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: iv as BufferSource },
      key,
      ciphertext as BufferSource
    );
    return new TextDecoder().decode(decrypted);
  } catch {
    throw new Error("Incorrect backup password or corrupted ciphertext.");
  }
}

// ============================================================================
// BACKUP EXPORT (ZERO SECRETS)
// ============================================================================

export async function buildAstraBackupPayload(
  options?: {
    selectedPersonIds?: string[];
    selectedTransactionIds?: string[];
  },
  db: AstraLedgerDatabase = getActiveDb()
): Promise<AstraBackupData> {
  const wsId = getActiveWorkspaceId();
  const ws = await db.workspaces.get(wsId);
  const prefs = await getLocalPreferences(db);

  let people = await db.people.toArray();
  let transactions = await db.transactions.toArray();
  let paymentAllocations = await db.paymentAllocations.toArray();
  let attachments = await db.attachments.toArray();

  if (options?.selectedPersonIds && options.selectedPersonIds.length > 0) {
    const pSet = new Set(options.selectedPersonIds);
    people = people.filter((p) => pSet.has(p.id));
    transactions = transactions.filter((t) => Boolean(t.personId && pSet.has(t.personId)));
    const txSet = new Set(transactions.map((t) => t.id));
    paymentAllocations = paymentAllocations.filter(
      (a) => txSet.has(a.paymentTxId) || txSet.has(a.loanTxId)
    );
    attachments = attachments.filter((a) => Boolean(a.txId && txSet.has(a.txId)));
  } else if (options?.selectedTransactionIds && options.selectedTransactionIds.length > 0) {
    const txSet = new Set(options.selectedTransactionIds);
    transactions = transactions.filter((t) => txSet.has(t.id));
    const pSet = new Set(transactions.map((t) => t.personId).filter(Boolean) as string[]);
    people = people.filter((p) => pSet.has(p.id));
    paymentAllocations = paymentAllocations.filter(
      (a) => txSet.has(a.paymentTxId) && txSet.has(a.loanTxId)
    );
    attachments = attachments.filter((a) => Boolean(a.txId && txSet.has(a.txId)));
  }

  const emiSchedules = await db.emiSchedules.toArray();
  const recurringDefinitions = await db.recurringDefinitions.toArray();
  const budgets = await db.budgets.toArray();
  const goals = await db.goals.toArray();
  const goalContributions = await db.goalContributions.toArray();
  const quarantineItems = await db.quarantineItems.toArray();
  const savedSimulations = await db.savedSimulations.toArray();
  const categories = await db.categories.toArray();
  const paymentMethods = await db.paymentMethods.toArray();
  const auditLogs = await db.auditLogs.toArray();
  const recycleBin = await db.recycleBin.toArray();
  const tombstones = await db.tombstones.toArray();

  const defaultCurr = ws?.defaultCurrency || prefs.currency || "INR";
  const openingCash = (ws?.openingCashMinor || 0) / Math.pow(10, defaultCurr === "JPY" ? 0 : 2);

  // Strip any secret/token fields defensively
  const safePrefs: UserPreferences = {
    ...prefs,
    userId: undefined,
  };

  return {
    formatVersion: "3.0.0",
    appVersion: "2.0.0",
    exportedAt: new Date().toISOString(),
    workspace: {
      id: wsId,
      name: ws?.name || "Personal Sketchbook",
      defaultCurrency: defaultCurr,
      openingCash,
      timezone: ws?.timezone || prefs.timezone || "Asia/Kolkata",
      defaultCountryCode: ws?.defaultCountryCode || prefs.defaultCountryCode || "+91",
    },
    recordCounts: {
      people: people.length,
      transactions: transactions.length,
      paymentAllocations: paymentAllocations.length,
      attachments: attachments.length,
      emiSchedules: emiSchedules.length,
      recurringDefinitions: recurringDefinitions.length,
      budgets: budgets.length,
      goals: goals.length,
      quarantineItems: quarantineItems.length,
      auditLogs: auditLogs.length,
      recycleBin: recycleBin.length,
    },
    people,
    transactions,
    paymentAllocations,
    attachments,
    emiSchedules,
    recurringDefinitions,
    budgets,
    goals,
    goalContributions,
    quarantineItems,
    savedSimulations,
    categories,
    paymentMethods,
    auditLogs,
    recycleBin,
    tombstones,
    preferences: safePrefs,
  };
}

// ============================================================================
// BACKUP VALIDATION & PARSING (LEGACY v1/v2 + ASTRA v3 + SERVER WORKSPACE JSON)
// ============================================================================

export interface BackupImportPreview {
  sourceFormat: "astra-v3" | "my-ledger-pro-v2" | "my-ledger-pro-v1" | "astra-legacy-workspace";
  sourceVersion: string;
  exportedAt: string;
  currency: string;
  peopleCount: number;
  transactionsCount: number;
  allocationsCount: number;
  attachmentsCount: number;
  attachmentsMissingBytes: number;
  budgetsCount: number;
  goalsCount: number;
  warnings: string[];
  errors: string[];
  duplicateIds: string[];
  normalized: AstraBackupData;
}

function normalizeDateStr(val: unknown): string | null {
  if (typeof val !== "string" || !val.trim()) return null;
  const d = parseDateOnly(val.trim());
  if (!d) return null;
  return toDateOnlyString(d);
}

export function validateAndNormalizeBackup(rawInput: unknown): BackupImportPreview {
  const warnings: string[] = [];
  const errors: string[] = [];
  const duplicateIds: string[] = [];

  if (!rawInput || typeof rawInput !== "object") {
    throw new Error("Backup JSON root must be an object.");
  }

  const raw = rawInput as Record<string, unknown>;
  const wsId = getActiveWorkspaceId();
  const uid = getActiveOwnerId();

  // Detect format
  let sourceFormat: BackupImportPreview["sourceFormat"] = "my-ledger-pro-v1";
  let sourceVersion = String(raw.formatVersion || raw.version || "1.0.0");

  if (raw.formatVersion === "3.0.0" && raw.workspace) {
    sourceFormat = "astra-v3";
  } else if (Array.isArray(raw.manualTransactions)) {
    sourceFormat = "astra-legacy-workspace";
    sourceVersion = `astra-ws-${String(raw.version || 2)}`;
  } else if (raw.version === "2.0.0" || raw.recordCounts || Array.isArray(raw.paymentAllocations)) {
    sourceFormat = "my-ledger-pro-v2";
  }

  // Handle Astra legacy server workspace-state.json
  if (sourceFormat === "astra-legacy-workspace") {
    const legacyManual = (raw.manualTransactions as Array<Record<string, unknown>>) || [];
    const legacyGoals = (raw.goals as Array<Record<string, unknown>>) || [];
    const legacyBudgets = (raw.budgets as Array<Record<string, unknown>>) || [];
    const legacyRecurring = (raw.recurringItems as Array<Record<string, unknown>>) || [];
    const cashBalance = Number(raw.cashBalance || 0);

    const txs: CanonicalTransaction[] = legacyManual.map((t, idx) => {
      const rawAmt = Number(t.amount || 0);
      const isIncome = rawAmt < 0;
      const absAmt = toMinorUnits(Math.abs(rawAmt) || 1, "INR");
      return {
        id: legacyIdToUuid(String(t.id || `legacy-tx-${idx}`), "astra-tx"),
        workspaceId: wsId,
        userId: uid,
        type: isIncome ? "income" : "expense",
        amount: absAmt,
        amountMinor: toMinorUnitsInt(absAmt, "INR"),
        currency: "INR",
        date: normalizeDateStr(t.date) || toDateOnlyString(new Date()),
        name: String(t.name || "Imported Entry"),
        merchantName: t.merchantName ? String(t.merchantName) : undefined,
        category: String(t.primaryCategory || "OTHER"),
        detailedCategory: t.detailedCategory ? String(t.detailedCategory) : undefined,
        paymentMethod: "Cash",
        tags: [],
        priority: "normal",
        status: "settled",
        source: "import",
        recurring: false,
        deleted: false,
        version: 1,
        createdAt: String(t.createdAt || new Date().toISOString()),
        updatedAt: new Date().toISOString(),
      };
    });

    const normalized: AstraBackupData = {
      formatVersion: "3.0.0",
      appVersion: "2.0.0",
      exportedAt: new Date().toISOString(),
      workspace: {
        id: wsId,
        name: "Imported Astra Workspace",
        defaultCurrency: "INR",
        openingCash: cashBalance,
        timezone: "Asia/Kolkata",
        defaultCountryCode: "+91",
      },
      recordCounts: {
        people: 0,
        transactions: txs.length,
        paymentAllocations: 0,
        attachments: 0,
        emiSchedules: 0,
        recurringDefinitions: legacyRecurring.length,
        budgets: legacyBudgets.length,
        goals: legacyGoals.length,
        quarantineItems: 0,
        auditLogs: 0,
        recycleBin: 0,
      },
      people: [],
      transactions: txs,
      paymentAllocations: [],
      attachments: [],
      emiSchedules: [],
      recurringDefinitions: legacyRecurring.map((r, i) => ({
        id: legacyIdToUuid(String(r.id || `rec-${i}`), "astra-rec"),
        workspaceId: wsId,
        userId: uid,
        name: String(r.name || "Subscription"),
        txType: "expense",
        amount: toMinorUnits(Number(r.amount || 0), "INR"),
        amountMinor: toMinorUnitsInt(Number(r.amount || 0), "INR"),
        currency: "INR",
        cadence: (r.cadence as "monthly" | "quarterly" | "yearly") || "monthly",
        nextDate: normalizeDateStr(r.nextDate) || toDateOnlyString(new Date()),
        category: String(r.category || "OTHER"),
        paymentMethod: "Cash",
        essential: Boolean(r.essential),
        paused: false,
        autoCreate: false,
        deleted: false,
        version: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })),
      budgets: legacyBudgets.map((b, i) => ({
        id: legacyIdToUuid(String(b.id || `bud-${i}`), "astra-bud"),
        workspaceId: wsId,
        category: String(b.category || "OTHER"),
        monthlyLimit: toMinorUnits(Number(b.monthlyLimit || 0), "INR"),
        monthlyLimitMinor: toMinorUnitsInt(Number(b.monthlyLimit || 0), "INR"),
        currency: "INR",
        accent: String(b.accent || "mint"),
        deleted: false,
        version: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })),
      goals: legacyGoals.map((g, i) => ({
        id: legacyIdToUuid(String(g.id || `goal-${i}`), "astra-goal"),
        workspaceId: wsId,
        name: String(g.name || "Goal"),
        targetAmount: toMinorUnits(Number(g.targetAmount || 0), "INR"),
        targetMinor: toMinorUnitsInt(Number(g.targetAmount || 0), "INR"),
        currentAmount: toMinorUnits(Number(g.currentAmount || 0), "INR"),
        currentMinor: toMinorUnitsInt(Number(g.currentAmount || 0), "INR"),
        currency: "INR",
        targetDate: normalizeDateStr(g.targetDate) || toDateOnlyString(new Date()),
        category: String(g.category || "SAVINGS"),
        deleted: false,
        version: 1,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      })),
      goalContributions: [],
      quarantineItems: [],
      savedSimulations: [],
      categories: [],
      paymentMethods: [],
      auditLogs: [],
      recycleBin: [],
      tombstones: [],
      preferences: null,
    };

    return {
      sourceFormat,
      sourceVersion,
      exportedAt: normalized.exportedAt,
      currency: "INR",
      peopleCount: 0,
      transactionsCount: txs.length,
      allocationsCount: 0,
      attachmentsCount: 0,
      attachmentsMissingBytes: 0,
      budgetsCount: normalized.budgets.length,
      goalsCount: normalized.goals.length,
      warnings,
      errors,
      duplicateIds,
      normalized,
    };
  }

  // My Ledger Pro (v1 / v2) or Astra v3
  const legacy = raw as LegacyBackupData & Partial<AstraBackupData>;
  const settingsObj = (legacy.preferences || legacy.settings || null) as Record<string, unknown> | null;
  const wsMeta = (legacy as Partial<AstraBackupData>).workspace;
  const currency = String(
    wsMeta?.defaultCurrency || settingsObj?.currency || "INR"
  ).toUpperCase();

  // Validate declared counts vs actual
  if (legacy.recordCounts) {
    const declaredPeople = Number(legacy.recordCounts.people ?? 0);
    const actualPeople = Array.isArray(legacy.people) ? legacy.people.length : 0;
    if (declaredPeople && declaredPeople !== actualPeople) {
      warnings.push(`Declared people count (${declaredPeople}) differs from actual (${actualPeople}).`);
    }
    const declaredTx = Number(legacy.recordCounts.transactions ?? 0);
    const actualTx = Array.isArray(legacy.transactions) ? legacy.transactions.length : 0;
    if (declaredTx && declaredTx !== actualTx) {
      warnings.push(`Declared transaction count (${declaredTx}) differs from actual (${actualTx}).`);
    }
  }

  // Deterministic ID maps (preserve relationships across legacy non-UUID IDs)
  const personIdMap = new Map<string, string>();
  const txIdMap = new Map<string, string>();
  const seenPersonIds = new Set<string>();
  const seenTxIds = new Set<string>();

  const people: Person[] = [];
  for (const rawP of legacy.people || []) {
    const p = rawP as Record<string, unknown>;
    const origId = String(p.id || "");
    if (!origId) {
      errors.push("Found person entry without ID.");
      continue;
    }
    const mappedId = legacyIdToUuid(origId, "person");
    personIdMap.set(origId, mappedId);

    if (seenPersonIds.has(mappedId)) {
      duplicateIds.push(`person:${origId}`);
      continue;
    }
    seenPersonIds.add(mappedId);

    const name = String(p.name || "").trim();
    if (!name) {
      errors.push(`Person ${origId} is missing a name.`);
      continue;
    }

    people.push({
      id: mappedId,
      workspaceId: wsId,
      userId: uid,
      name,
      phone: p.phone ? cleanPhoneString(String(p.phone)) : undefined,
      email: p.email ? String(p.email).trim() : undefined,
      company: p.company ? String(p.company).trim() : undefined,
      address: p.address ? String(p.address).trim() : undefined,
      birthday: normalizeDateStr(p.birthday) || undefined,
      notes: p.notes ? String(p.notes) : undefined,
      tags: Array.isArray(p.tags) ? p.tags.map(String) : [],
      favorite: Boolean(p.favorite),
      archived: Boolean(p.archived),
      deleted: Boolean(p.deleted),
      deletedAt: p.deletedAt ? String(p.deletedAt) : undefined,
      version: Number(p.version || 1),
      createdAt: String(p.createdAt || new Date().toISOString()),
      updatedAt: String(p.updatedAt || p.createdAt || new Date().toISOString()),
    });
  }

  let attachmentsMissingBytes = 0;
  const extractedAttachments: Attachment[] = [];
  const transactions: CanonicalTransaction[] = [];

  for (const rawT of legacy.transactions || []) {
    const t = rawT as Record<string, unknown>;
    const origId = String(t.id || "");
    if (!origId) {
      errors.push("Found transaction entry without ID.");
      continue;
    }
    const mappedId = legacyIdToUuid(origId, "tx");
    txIdMap.set(origId, mappedId);

    if (seenTxIds.has(mappedId)) {
      duplicateIds.push(`tx:${origId}`);
      continue;
    }
    seenTxIds.add(mappedId);

    const txType = String(t.type || "given") as TransactionType;
    const validTypes = new Set(["income", "expense", "given", "borrowed", "received", "repaid", "transfer"]);
    if (!validTypes.has(txType)) {
      errors.push(`Transaction ${origId} has unsupported type "${txType}".`);
      continue;
    }

    // Never multiply legacy amounts by 100 again! Legacy backups store major units (e.g. 3924.5).
    const rawAmt = Number(t.amount);
    if (!Number.isFinite(rawAmt) || rawAmt <= 0) {
      errors.push(`Transaction ${origId} has invalid amount (${String(t.amount)}).`);
      continue;
    }

    const txCurrency = String(t.currency || currency).toUpperCase();
    const majorAmt = toMinorUnits(rawAmt, txCurrency);
    const minorAmt =
      sourceFormat === "astra-v3" && typeof t.amountMinor === "number"
        ? t.amountMinor
        : toMinorUnitsInt(majorAmt, txCurrency);

    const origPersonId = t.personId ? String(t.personId) : undefined;
    const mappedPersonId = origPersonId
      ? personIdMap.get(origPersonId) || legacyIdToUuid(origPersonId, "person")
      : undefined;

    if (
      ["given", "borrowed", "received", "repaid"].includes(txType) &&
      (!mappedPersonId || !seenPersonIds.has(mappedPersonId))
    ) {
      warnings.push(`Transaction ${origId} references missing person (${origPersonId}).`);
    }

    const parsedDate = normalizeDateStr(t.date);
    if (!parsedDate) {
      errors.push(`Transaction ${origId} has invalid date "${String(t.date)}".`);
      continue;
    }

    const embeddedAtts = Array.isArray(t.attachments)
      ? (t.attachments as Array<Record<string, unknown>>).map((a) => {
          const dataUrl = String(a.dataUrl || "");
          if (!dataUrl) attachmentsMissingBytes++;
          const attObj: Attachment = {
            id: legacyIdToUuid(String(a.id || generateId()), "att"),
            workspaceId: wsId,
            userId: uid,
            txId: mappedId,
            name: String(a.name || "attachment"),
            size: Number(a.size || 0),
            type: String(a.type || "application/octet-stream"),
            dataUrl,
            storagePath: a.storagePath ? String(a.storagePath) : undefined,
            storageUrl: a.storageUrl ? String(a.storageUrl) : undefined,
            createdAt: String(a.createdAt || new Date().toISOString()),
          };
          extractedAttachments.push(attObj);
          return attObj;
        })
      : [];

    const personObj = mappedPersonId ? people.find((p) => p.id === mappedPersonId) : undefined;

    transactions.push({
      id: mappedId,
      workspaceId: wsId,
      userId: uid,
      personId: mappedPersonId,
      type: txType,
      amount: majorAmt,
      amountMinor: minorAmt,
      currency: txCurrency,
      date: parsedDate,
      dueDate: normalizeDateStr(t.dueDate) || undefined,
      name: String(
        t.name ||
          (personObj ? `${txType.toUpperCase()} · ${personObj.name}` : t.notes || t.category || "Ledger Entry")
      ),
      merchantName: t.merchantName ? String(t.merchantName) : personObj?.name,
      category: String(t.category || "Loan"),
      detailedCategory: t.detailedCategory ? String(t.detailedCategory) : undefined,
      paymentMethod: String(t.paymentMethod || "Cash"),
      notes: t.notes ? String(t.notes) : undefined,
      tags: Array.isArray(t.tags) ? t.tags.map(String) : [],
      refNumber: t.refNumber ? String(t.refNumber) : undefined,
      priority: (t.priority as "normal" | "high" | "urgent") || "normal",
      status: (t.status as CanonicalTransaction["status"]) || "pending",
      source: (t.source as CanonicalTransaction["source"]) || "import",
      recurring: Boolean(t.recurring),
      recurringInterval: t.recurringInterval as CanonicalTransaction["recurringInterval"],
      occurrenceId: t.occurrenceId ? String(t.occurrenceId) : undefined,
      attachments: embeddedAtts,
      deleted: Boolean(t.deleted),
      deletedAt: t.deletedAt ? String(t.deletedAt) : undefined,
      version: Number(t.version || 1),
      createdAt: String(t.createdAt || new Date().toISOString()),
      updatedAt: String(t.updatedAt || t.createdAt || new Date().toISOString()),
    });
  }

  // Standalone attachments array
  const seenAttIds = new Set(extractedAttachments.map((a) => a.id));
  for (const rawA of legacy.attachments || []) {
    const a = rawA as Record<string, unknown>;
    const mappedId = legacyIdToUuid(String(a.id || generateId()), "att");
    if (seenAttIds.has(mappedId)) continue;
    seenAttIds.add(mappedId);
    const dataUrl = String(a.dataUrl || "");
    if (!dataUrl) attachmentsMissingBytes++;
    const origTxId = a.txId ? String(a.txId) : undefined;
    extractedAttachments.push({
      id: mappedId,
      workspaceId: wsId,
      userId: uid,
      txId: origTxId ? txIdMap.get(origTxId) || legacyIdToUuid(origTxId, "tx") : undefined,
      name: String(a.name || "attachment"),
      size: Number(a.size || 0),
      type: String(a.type || "application/octet-stream"),
      dataUrl,
      storagePath: a.storagePath ? String(a.storagePath) : undefined,
      storageUrl: a.storageUrl ? String(a.storageUrl) : undefined,
      createdAt: String(a.createdAt || new Date().toISOString()),
    });
  }

  if (attachmentsMissingBytes > 0) {
    warnings.push(`${attachmentsMissingBytes} attachment(s) do not contain embedded local file bytes.`);
  }

  const paymentAllocations: PaymentAllocation[] = (legacy.paymentAllocations || []).map((rawAlloc) => {
    const a = rawAlloc as Record<string, unknown>;
    const origId = String(a.id || generateId());
    const pTx = String(a.paymentTxId || "");
    const lTx = String(a.loanTxId || "");
    const amt = toMinorUnits(Number(a.amount || 0), currency);
    return {
      id: legacyIdToUuid(origId, "alloc"),
      workspaceId: wsId,
      userId: uid,
      paymentTxId: txIdMap.get(pTx) || legacyIdToUuid(pTx, "tx"),
      loanTxId: txIdMap.get(lTx) || legacyIdToUuid(lTx, "tx"),
      amount: amt,
      amountMinor: toMinorUnitsInt(amt, currency),
      currency,
      isManual: a.isManual !== undefined ? Boolean(a.isManual) : true,
      allocatedAt: String(a.allocatedAt || a.createdAt || new Date().toISOString()),
      deleted: Boolean(a.deleted),
      version: Number(a.version || 1),
      createdAt: String(a.createdAt || new Date().toISOString()),
      updatedAt: String(a.updatedAt || a.createdAt || new Date().toISOString()),
    };
  });

  const auditLogs: AuditLog[] = (legacy.auditLogs || []).map((rawLog) => {
    const l = rawLog as Record<string, unknown>;
    const origEntityId = String(l.entityId || "");
    const mappedEntityId =
      l.entityType === "person"
        ? personIdMap.get(origEntityId) || origEntityId
        : l.entityType === "transaction"
        ? txIdMap.get(origEntityId) || origEntityId
        : origEntityId;

    return {
      id: legacyIdToUuid(String(l.id || generateId()), "log"),
      workspaceId: wsId,
      userId: uid,
      entityId: mappedEntityId,
      entityType: (l.entityType as AuditLog["entityType"]) || "transaction",
      action: (l.action as AuditLog["action"]) || "edit",
      details: String(l.details || ""),
      previousValue: l.previousValue ? String(l.previousValue) : undefined,
      newValue: l.newValue ? String(l.newValue) : undefined,
      timestamp: String(l.timestamp || new Date().toISOString()),
    };
  });

  const recycleBin: RecycleItem[] = (legacy.recycleBin || []).map((rawRec) => {
    const r = rawRec as Record<string, unknown>;
    const type = (r.type as "person" | "transaction") || "transaction";
    const origId = String(r.originalId || "");
    const mappedOrigId =
      type === "person"
        ? personIdMap.get(origId) || legacyIdToUuid(origId, "person")
        : txIdMap.get(origId) || legacyIdToUuid(origId, "tx");
    return {
      id: legacyIdToUuid(String(r.id || generateId()), "recycle"),
      workspaceId: wsId,
      userId: uid,
      originalId: mappedOrigId,
      type,
      itemData: r.itemData as Person | CanonicalTransaction,
      deletedAt: String(r.deletedAt || new Date().toISOString()),
      expiresAt: String(r.expiresAt || new Date(Date.now() + 30 * 86400000).toISOString()),
    };
  });

  const preferences: UserPreferences | null = settingsObj
    ? {
        id: "user_preferences",
        workspaceId: wsId,
        userId: uid,
        currency,
        indianNumberFormat:
          settingsObj.indianNumberFormat !== undefined
            ? Boolean(settingsObj.indianNumberFormat)
            : currency === "INR",
        dateFormat: String(settingsObj.dateFormat || "DD MMM YYYY"),
        theme: (settingsObj.theme as UserPreferences["theme"]) || "system",
        reducedMotion: Boolean(settingsObj.reducedMotion),
        homeTab: "overview",
        autoSync: settingsObj.autoSync !== undefined ? Boolean(settingsObj.autoSync) : true,
        whatsappMessageTemplate: String(
          settingsObj.whatsappMessageTemplate ||
            "Hi {name},\n\nHope you are doing well. This is a gentle reminder regarding the outstanding balance of {amount} for '{notes}' due on {dueDate}.\n\nKindly send the payment at your earliest convenience. Thank you!"
        ),
        defaultPaymentMethod: String(settingsObj.defaultPaymentMethod || "Cash"),
        defaultCountryCode: String(settingsObj.defaultCountryCode || "+91"),
        timezone: String(settingsObj.timezone || "Asia/Kolkata"),
      }
    : null;

  const v3 = legacy as Partial<AstraBackupData>;
  const normalized: AstraBackupData = {
    formatVersion: "3.0.0",
    appVersion: "2.0.0",
    exportedAt: String(legacy.exportedAt || new Date().toISOString()),
    workspace: {
      id: wsId,
      name: wsMeta?.name || "Personal Sketchbook",
      defaultCurrency: currency,
      openingCash: wsMeta?.openingCash ?? 0,
      timezone: wsMeta?.timezone || preferences?.timezone || "Asia/Kolkata",
      defaultCountryCode: wsMeta?.defaultCountryCode || preferences?.defaultCountryCode || "+91",
    },
    recordCounts: {
      people: people.length,
      transactions: transactions.length,
      paymentAllocations: paymentAllocations.length,
      attachments: extractedAttachments.length,
      emiSchedules: v3.emiSchedules?.length || 0,
      recurringDefinitions: v3.recurringDefinitions?.length || 0,
      budgets: v3.budgets?.length || 0,
      goals: v3.goals?.length || 0,
      quarantineItems: v3.quarantineItems?.length || 0,
      auditLogs: auditLogs.length,
      recycleBin: recycleBin.length,
    },
    people,
    transactions,
    paymentAllocations,
    attachments: extractedAttachments,
    emiSchedules: v3.emiSchedules || [],
    recurringDefinitions: v3.recurringDefinitions || [],
    budgets: v3.budgets || [],
    goals: v3.goals || [],
    goalContributions: v3.goalContributions || [],
    quarantineItems: v3.quarantineItems || [],
    savedSimulations: v3.savedSimulations || [],
    categories: v3.categories || [],
    paymentMethods: v3.paymentMethods || [],
    auditLogs,
    recycleBin,
    tombstones: v3.tombstones || [],
    preferences,
  };

  return {
    sourceFormat,
    sourceVersion,
    exportedAt: normalized.exportedAt,
    currency,
    peopleCount: people.length,
    transactionsCount: transactions.length,
    allocationsCount: paymentAllocations.length,
    attachmentsCount: extractedAttachments.length,
    attachmentsMissingBytes,
    budgetsCount: normalized.budgets.length,
    goalsCount: normalized.goals.length,
    warnings,
    errors,
    duplicateIds,
    normalized,
  };
}

export interface ImportExecutionResult {
  success: boolean;
  mode: "merge" | "replace";
  importedPeople: number;
  importedTransactions: number;
  importedAllocations: number;
  skippedConflicts: number;
  recoverableSnapshot?: AstraBackupData;
}

/**
 * Executes an atomic local IndexedDB import in either idempotent 'merge' mode or 'replace' mode.
 * In 'replace' mode, generates a recoverable pre-import snapshot first.
 */
export async function executeBackupImport(
  preview: BackupImportPreview,
  mode: "merge" | "replace",
  db: AstraLedgerDatabase = getActiveDb()
): Promise<ImportExecutionResult> {
  if (preview.errors.length > 0) {
    throw new Error(`Backup validation failed: ${preview.errors[0]}`);
  }

  const recoverableSnapshot =
    mode === "replace" ? await buildAstraBackupPayload(undefined, db) : undefined;

  const wsId = getActiveWorkspaceId();
  const uid = getActiveOwnerId();
  const data = preview.normalized;

  let importedPeople = 0;
  let importedTransactions = 0;
  let importedAllocations = 0;
  let skippedConflicts = 0;

  await db.transaction(
    "rw",
    [
      db.workspaces,
      db.people,
      db.transactions,
      db.paymentAllocations,
      db.attachments,
      db.emiSchedules,
      db.recurringDefinitions,
      db.budgets,
      db.goals,
      db.goalContributions,
      db.quarantineItems,
      db.savedSimulations,
      db.auditLogs,
      db.recycleBin,
      db.preferences,
      db.syncQueue,
    ],
    async () => {
      if (mode === "replace") {
        await Promise.all([
          db.people.clear(),
          db.transactions.clear(),
          db.paymentAllocations.clear(),
          db.attachments.clear(),
          db.emiSchedules.clear(),
          db.recurringDefinitions.clear(),
          db.budgets.clear(),
          db.goals.clear(),
          db.goalContributions.clear(),
          db.quarantineItems.clear(),
          db.savedSimulations.clear(),
          db.recycleBin.clear(),
        ]);

        await db.workspaces.update(wsId, {
          defaultCurrency: data.workspace.defaultCurrency,
          openingCashMinor: toMinorUnitsInt(
            data.workspace.openingCash,
            data.workspace.defaultCurrency
          ),
          timezone: data.workspace.timezone,
          defaultCountryCode: data.workspace.defaultCountryCode,
          updatedAt: new Date().toISOString(),
        });
      }

      for (const p of data.people) {
        const existing = await db.people.get(p.id);
        if (existing && mode === "merge") {
          if (existing.updatedAt > p.updatedAt) {
            skippedConflicts++;
            continue;
          }
          if (existing.updatedAt === p.updatedAt && existing.name === p.name) {
            continue; // Idempotent skip
          }
        }
        const rec: Person = { ...p, workspaceId: wsId, userId: uid, syncedAt: undefined };
        await db.people.put(rec);
        await queueMutation(db, "people", "upsert", rec.id, rec);
        importedPeople++;
      }

      for (const t of data.transactions) {
        const existing = await db.transactions.get(t.id);
        if (existing && mode === "merge") {
          if (existing.updatedAt > t.updatedAt) {
            skippedConflicts++;
            continue;
          }
          if (existing.updatedAt === t.updatedAt && existing.amountMinor === t.amountMinor) {
            continue; // Idempotent skip
          }
        }
        const rec: CanonicalTransaction = {
          ...t,
          workspaceId: wsId,
          userId: uid,
          syncedAt: undefined,
        };
        await db.transactions.put(rec);
        await queueMutation(db, "transactions", "upsert", rec.id, rec);
        importedTransactions++;
      }

      for (const a of data.paymentAllocations) {
        const existing = await db.paymentAllocations.get(a.id);
        if (existing && mode === "merge" && existing.updatedAt >= a.updatedAt) continue;
        const rec: PaymentAllocation = {
          ...a,
          workspaceId: wsId,
          userId: uid,
          syncedAt: undefined,
        };
        await db.paymentAllocations.put(rec);
        await queueMutation(db, "paymentAllocations", "upsert", rec.id, rec);
        importedAllocations++;
      }

      for (const att of data.attachments) {
        await db.attachments.put({ ...att, workspaceId: wsId, userId: uid });
      }
      for (const emi of data.emiSchedules) {
        await db.emiSchedules.put({ ...emi, workspaceId: wsId, userId: uid });
      }
      for (const recDef of data.recurringDefinitions) {
        await db.recurringDefinitions.put({ ...recDef, workspaceId: wsId, userId: uid });
      }
      for (const b of data.budgets) {
        await db.budgets.put({ ...b, workspaceId: wsId });
      }
      for (const g of data.goals) {
        await db.goals.put({ ...g, workspaceId: wsId });
      }
      for (const gc of data.goalContributions) {
        await db.goalContributions.put({ ...gc, workspaceId: wsId });
      }
      for (const q of data.quarantineItems) {
        await db.quarantineItems.put({ ...q, workspaceId: wsId });
      }
      for (const s of data.savedSimulations) {
        await db.savedSimulations.put({ ...s, workspaceId: wsId });
      }
      for (const l of data.auditLogs) {
        await db.auditLogs.put({ ...l, workspaceId: wsId, userId: uid });
      }
      for (const r of data.recycleBin) {
        await db.recycleBin.put({ ...r, workspaceId: wsId, userId: uid });
      }
      if (data.preferences && (mode === "replace" || !(await db.preferences.get("user_preferences")))) {
        await db.preferences.put({ ...data.preferences, workspaceId: wsId, userId: uid });
      }

      await appendAuditLog(db, {
        entityId: "backup",
        entityType: "backup",
        action: "import",
        details: `Imported ${preview.sourceFormat} (${mode}): ${importedPeople} contacts, ${importedTransactions} transactions, ${importedAllocations} allocations (${skippedConflicts} newer conflicts preserved)`,
      });
    }
  );

  broadcastWorkspaceChange("mutation", wsId);

  return {
    success: true,
    mode,
    importedPeople,
    importedTransactions,
    importedAllocations,
    skippedConflicts,
    recoverableSnapshot,
  };
}
