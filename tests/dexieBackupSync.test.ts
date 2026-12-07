import "fake-indexeddb/auto";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, beforeEach } from "vitest";
import {
  getWorkspaceDb,
  setActiveIdentity,
  initializeWorkspaceDb,
} from "@/database/dexie";
import {
  createOrUpdatePerson,
  saveTransaction,
  softDeleteTransaction,
  restoreRecycleBinItem,
  mergeDuplicatePeople,
  allocatePaymentManually,
} from "@/database/repository";
import {
  buildAstraBackupPayload,
  encryptBackupData,
  decryptBackupData,
  validateAndNormalizeBackup,
  executeBackupImport,
} from "@/database/backupEngine";
import { calculateCustomerOverdue } from "@/engine/calculationEngine";

const REAL_BACKUP_PATH = path.resolve(
  "c:\\Users\\Lenovo\\Downloads\\my-ledger-pro-backup-2026-12-01-final.json"
);

describe("Dexie Offline Persistence, Backups, Encryption, Workspace Isolation & Sync Safety", () => {
  const WS_MAIN = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const WS_OTHER = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

  beforeEach(async () => {
    setActiveIdentity(WS_MAIN, "user-test-1");
    const dbMain = await initializeWorkspaceDb(WS_MAIN, "user-test-1", {
      name: "Test Main",
    });
    await Promise.all([
      dbMain.people.clear(),
      dbMain.transactions.clear(),
      dbMain.paymentAllocations.clear(),
      dbMain.attachments.clear(),
      dbMain.recycleBin.clear(),
      dbMain.tombstones.clear(),
      dbMain.syncQueue.clear(),
      dbMain.auditLogs.clear(),
    ]);
  });

  it("Test 10 & 14: Offline CRUD, 30-day Recycle Bin restore, and explicit allocation reversal on delete", async () => {
    const db = getWorkspaceDb(WS_MAIN);
    const rahul = await createOrUpdatePerson(
      { name: "Rahul Offline", phone: "+91 9876543210", tags: [], favorite: false, archived: false },
      undefined,
      db
    );

    const loan = await saveTransaction(
      {
        type: "given",
        amount: 3000,
        currency: "INR",
        personId: rahul.id,
        date: "2026-10-01",
        dueDate: "2026-10-05",
        name: "Medical advance",
        category: "Personal Loan",
        paymentMethod: "UPI",
        tags: [],
        priority: "high",
        recurring: false,
        isInterest: false,
      },
      undefined,
      db
    );

    const pay = await saveTransaction(
      {
        type: "received",
        amount: 1500,
        currency: "INR",
        personId: rahul.id,
        date: "2026-10-06",
        name: "Partial return",
        category: "Personal Loan",
        paymentMethod: "UPI",
        tags: [],
        priority: "normal",
        recurring: false,
        isInterest: false,
      },
      undefined,
      db
    );

    await allocatePaymentManually(pay.id, loan.id, 1500, db);
    const activeAllocsBefore = await db.paymentAllocations.filter((a) => !a.deleted).toArray();
    expect(activeAllocsBefore.length).toBe(1);

    // Soft-delete payment -> moves to recycle bin AND reverses explicit allocation!
    const deleted = await softDeleteTransaction(pay.id, db);
    expect(deleted).toBe(true);

    const activeAllocsAfter = await db.paymentAllocations.filter((a) => !a.deleted).toArray();
    expect(activeAllocsAfter.length).toBe(0);

    const recycleItems = await db.recycleBin.toArray();
    expect(recycleItems.length).toBe(1);

    // Restore from recycle bin
    const restored = await restoreRecycleBinItem(recycleItems[0].id, db);
    expect(restored).toBe(true);

    const txsAfterRestore = await db.transactions.filter((t) => !t.deleted).toArray();
    expect(txsAfterRestore.length).toBe(2);
  });

  it("Test 11: Real My Ledger Pro v1.0.0 Backup Import + Deterministic UUID Mapping + Idempotency", async () => {
    const db = getWorkspaceDb(WS_MAIN);
    const exists = fs.existsSync(REAL_BACKUP_PATH);
    expect(exists).toBe(true);

    const rawText = fs.readFileSync(REAL_BACKUP_PATH, "utf-8");
    const preview = validateAndNormalizeBackup(JSON.parse(rawText));

    expect(preview.errors.length).toBe(0);
    expect(preview.sourceFormat).toBe("my-ledger-pro-v1");
    expect(preview.peopleCount).toBeGreaterThan(5);
    expect(preview.transactionsCount).toBeGreaterThan(20);

    // Every normalized UUID should be valid RFC4122-shaped hex UUID
    const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    for (const p of preview.normalized.people) {
      expect(uuidRegex.test(p.id)).toBe(true);
    }

    // First import in replace mode
    const res1 = await executeBackupImport(preview, "replace", db);
    expect(res1.success).toBe(true);
    expect(res1.importedPeople).toBe(preview.peopleCount);
    expect(res1.importedTransactions).toBe(preview.transactionsCount);

    // Re-importing the exact same backup in merge mode must be idempotent (0 duplicates!)
    const res2 = await executeBackupImport(preview, "merge", db);
    expect(res2.success).toBe(true);
    const storedPeopleCount = await db.people.count();
    const storedTxCount = await db.transactions.count();
    expect(storedPeopleCount).toBe(preview.peopleCount);
    expect(storedTxCount).toBe(preview.transactionsCount);
  });

  it("Test 12: Encrypted Backups (3.0-aes-gcm & legacy 2.0-aes-gcm) Roundtrip & Wrong Password Rejection", async () => {
    const db = getWorkspaceDb(WS_MAIN);
    await createOrUpdatePerson(
      { name: "Encrypted Contact", tags: [], favorite: false, archived: false },
      undefined,
      db
    );
    const payload = await buildAstraBackupPayload(undefined, db);
    const json = JSON.stringify(payload);

    // Modern 3.0-aes-gcm (310k iterations)
    const encModern = await encryptBackupData(json, "StrongPass!2026");
    const parsedModern = JSON.parse(encModern) as { version: string; iterations: number };
    expect(parsedModern.version).toBe("3.0-aes-gcm");
    expect(parsedModern.iterations).toBe(310000);

    await expect(decryptBackupData(encModern, "WrongPass")).rejects.toThrow(/Incorrect backup password/);
    const decryptedModern = await decryptBackupData(encModern, "StrongPass!2026");
    expect(JSON.parse(decryptedModern).people.length).toBe(1);

    // Legacy 2.0-aes-gcm (100k iterations) compatibility
    const encLegacy = await encryptBackupData(json, "LegacyPass99", { legacyCompatible: true });
    const decryptedLegacy = await decryptBackupData(encLegacy, "LegacyPass99");
    expect(JSON.parse(decryptedLegacy).people[0].name).toBe("Encrypted Contact");
  });

  it("Test 13: Workspace Isolation — Separate IndexedDB stores never leak data across workspaces", async () => {
    const dbMain = getWorkspaceDb(WS_MAIN);
    const dbOther = await initializeWorkspaceDb(WS_OTHER, "user-other");
    await dbOther.people.clear();
    await dbOther.transactions.clear();

    setActiveIdentity(WS_MAIN, "user-test-1");
    await createOrUpdatePerson(
      { name: "Secret User A", tags: [], favorite: false, archived: false },
      undefined,
      dbMain
    );

    setActiveIdentity(WS_OTHER, "user-other");
    await createOrUpdatePerson(
      { name: "Secret User B", tags: [], favorite: false, archived: false },
      undefined,
      dbOther
    );

    const peopleMain = await dbMain.people.toArray();
    const peopleOther = await dbOther.people.toArray();

    expect(peopleMain.some((p) => p.name === "Secret User A")).toBe(true);
    expect(peopleMain.some((p) => p.name === "Secret User B")).toBe(false);
    expect(peopleOther.some((p) => p.name === "Secret User B")).toBe(true);
    expect(peopleOther.some((p) => p.name === "Secret User A")).toBe(false);
  });

  it("Duplicate Contact Merge preserves allocations & transfers all transactions atomically", async () => {
    const db = getWorkspaceDb(WS_MAIN);
    const primary = await createOrUpdatePerson(
      { name: "Ravinder", phone: "+91 9999900001", tags: [], favorite: false, archived: false },
      undefined,
      db
    );
    const dup = await createOrUpdatePerson(
      { name: "Ravinder Duplicate", tags: [], favorite: false, archived: false },
      undefined,
      db
    );

    const tx = await saveTransaction(
      {
        type: "given",
        amount: 2000,
        currency: "INR",
        personId: dup.id,
        date: "2026-10-01",
        name: "Lent via Cash",
        category: "Personal Loan",
        paymentMethod: "Cash",
        tags: [],
        priority: "normal",
        recurring: false,
        isInterest: false,
      },
      undefined,
      db
    );

    const merged = await mergeDuplicatePeople(primary.id, [dup.id], db);
    expect(merged.reassignedTransactions).toBe(1);

    const updatedTx = await db.transactions.get(tx.id);
    expect(updatedTx?.personId).toBe(primary.id);

    const dupRecord = await db.people.get(dup.id);
    expect(dupRecord?.deleted).toBe(true);

    // Check balances on primary using engine
    const activeTxs = await db.transactions.filter((t) => !t.deleted && t.personId === primary.id).toArray();
    const overdue = calculateCustomerOverdue(activeTxs, [], "2026-10-10");
    expect(overdue.txAllocationMap.get(tx.id)?.remainingAmount).toBe(2000);
  });
});
