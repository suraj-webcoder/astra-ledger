import {
  getActiveDb,
  getActiveWorkspaceId,
  getActiveOwnerId,
  appendAuditLog,
  queueMutation,
  recordTombstone,
  broadcastWorkspaceChange,
  type AstraLedgerDatabase,
} from "@/database/dexie";
import type {
  Person,
  CanonicalTransaction,
  PaymentAllocation,
  Attachment,
  EMISchedule,
  EMIInstallment,
  RecurringDefinition,
  BudgetRecord,
  GoalRecord,
  QuarantineRecord,
  SavedSimulation,
  InterestMethod,
} from "@/lib/types";
import {
  personInputSchema,
  transactionInputSchema,
  paymentAllocationInputSchema,
  emiScheduleInputSchema,
  budgetInputSchema,
  goalInputSchema,
  quarantineInputSchema,
  attachmentValidationSchema,
  type PersonInput,
  type TransactionInput,
} from "@/lib/zod-schemas";
import {
  generateId,
  toMinorUnits,
  toMinorUnitsInt,
  cleanPhoneString,
} from "@/lib/money";
import {
  calculateCustomerOverdue,
  generateEMISchedule,
} from "@/engine/calculationEngine";

export function isLendingType(type: CanonicalTransaction["type"]): boolean {
  return type === "given" || type === "borrowed" || type === "received" || type === "repaid";
}

export async function createOrUpdatePerson(
  input: PersonInput,
  existingId?: string,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<Person> {
  const parsed = personInputSchema.parse(input);
  const now = new Date().toISOString();
  const wsId = getActiveWorkspaceId();
  const uid = getActiveOwnerId();

  const existing = existingId ? await db.people.get(existingId) : undefined;
  const id = existing?.id || generateId();

  const record: Person = {
    id,
    workspaceId: wsId,
    userId: existing?.userId || uid,
    name: parsed.name,
    phone: cleanPhoneString(parsed.phone || "") || undefined,
    email: parsed.email || undefined,
    company: parsed.company || undefined,
    address: parsed.address || undefined,
    birthday: parsed.birthday || undefined,
    notes: parsed.notes || undefined,
    tags: parsed.tags || [],
    favorite: parsed.favorite,
    archived: parsed.archived,
    deleted: false,
    version: existing ? (existing.version || 1) + 1 : 1,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  await db.transaction("rw", [db.people, db.auditLogs, db.syncQueue], async () => {
    await db.people.put(record);
    await queueMutation(db, "people", "upsert", record.id, record, existing?.version);
    await appendAuditLog(db, {
      entityId: record.id,
      entityType: "person",
      action: existing ? "edit" : "create",
      details: existing
        ? `Updated contact "${record.name}"`
        : `Created contact "${record.name}"`,
      previousValue: existing ? JSON.stringify(existing) : undefined,
      newValue: JSON.stringify(record),
    });
  });

  broadcastWorkspaceChange("mutation", wsId);
  return record;
}

export async function togglePersonFavorite(
  personId: string,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<Person | null> {
  const existing = await db.people.get(personId);
  if (!existing || existing.deleted) return null;
  const now = new Date().toISOString();
  const updated: Person = {
    ...existing,
    favorite: !existing.favorite,
    version: (existing.version || 1) + 1,
    updatedAt: now,
  };
  await db.transaction("rw", [db.people, db.auditLogs, db.syncQueue], async () => {
    await db.people.put(updated);
    await queueMutation(db, "people", "upsert", updated.id, updated, existing.version);
    await appendAuditLog(db, {
      entityId: updated.id,
      entityType: "person",
      action: "edit",
      details: `${updated.favorite ? "Starred" : "Unstarred"} "${updated.name}"`,
    });
  });
  broadcastWorkspaceChange("mutation");
  return updated;
}

export async function togglePersonArchive(
  personId: string,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<Person | null> {
  const existing = await db.people.get(personId);
  if (!existing || existing.deleted) return null;
  const now = new Date().toISOString();
  const nextArchived = !existing.archived;
  const updated: Person = {
    ...existing,
    archived: nextArchived,
    version: (existing.version || 1) + 1,
    updatedAt: now,
  };
  await db.transaction("rw", [db.people, db.auditLogs, db.syncQueue], async () => {
    await db.people.put(updated);
    await queueMutation(db, "people", "upsert", updated.id, updated, existing.version);
    await appendAuditLog(db, {
      entityId: updated.id,
      entityType: "person",
      action: nextArchived ? "archive" : "unarchive",
      details: `${nextArchived ? "Archived" : "Unarchived"} contact "${updated.name}"`,
    });
  });
  broadcastWorkspaceChange("mutation");
  return updated;
}

export async function softDeletePerson(
  personId: string,
  options?: { deleteLinkedTransactions?: boolean },
  db: AstraLedgerDatabase = getActiveDb()
): Promise<boolean> {
  const person = await db.people.get(personId);
  if (!person || person.deleted) return false;
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
  const wsId = getActiveWorkspaceId();
  const uid = getActiveOwnerId();

  await db.transaction(
    "rw",
    [db.people, db.transactions, db.recycleBin, db.auditLogs, db.syncQueue],
    async () => {
      const updatedPerson: Person = {
        ...person,
        deleted: true,
        deletedAt: now,
        version: (person.version || 1) + 1,
        updatedAt: now,
      };
      await db.people.put(updatedPerson);
      await db.recycleBin.put({
        id: `recycle-person-${person.id}`,
        workspaceId: wsId,
        userId: uid,
        originalId: person.id,
        type: "person",
        itemData: updatedPerson,
        deletedAt: now,
        expiresAt,
      });
      await queueMutation(db, "people", "upsert", person.id, updatedPerson, person.version);

      if (options?.deleteLinkedTransactions) {
        const linked = await db.transactions
          .where("personId")
          .equals(personId)
          .filter((t) => !t.deleted)
          .toArray();
        for (const tx of linked) {
          const updatedTx: CanonicalTransaction = {
            ...tx,
            deleted: true,
            deletedAt: now,
            version: (tx.version || 1) + 1,
            updatedAt: now,
          };
          await db.transactions.put(updatedTx);
          await db.recycleBin.put({
            id: `recycle-tx-${tx.id}`,
            workspaceId: wsId,
            userId: uid,
            originalId: tx.id,
            type: "transaction",
            itemData: updatedTx,
            deletedAt: now,
            expiresAt,
          });
          await queueMutation(db, "transactions", "upsert", tx.id, updatedTx, tx.version);
        }
      }

      await appendAuditLog(db, {
        entityId: person.id,
        entityType: "person",
        action: "delete",
        details: `Moved "${person.name}" to 30-day Recycle Bin`,
      });
    }
  );

  broadcastWorkspaceChange("mutation", wsId);
  return true;
}

export async function mergeDuplicatePeople(
  primaryId: string,
  secondaryIds: string[],
  db: AstraLedgerDatabase = getActiveDb()
): Promise<{ reassignedTransactions: number }> {
  const primary = await db.people.get(primaryId);
  if (!primary || primary.deleted) {
    throw new Error("Primary contact not found or deleted.");
  }

  const cleanSecondaries = secondaryIds.filter((id) => id !== primaryId);
  if (cleanSecondaries.length === 0) {
    return { reassignedTransactions: 0 };
  }

  const now = new Date().toISOString();
  let reassignedTransactions = 0;

  await db.transaction(
    "rw",
    [db.people, db.transactions, db.emiSchedules, db.auditLogs, db.syncQueue],
    async () => {
      const txs = await db.transactions
        .filter((t) => Boolean(t.personId && cleanSecondaries.includes(t.personId)))
        .toArray();

      for (const tx of txs) {
        const updatedTx: CanonicalTransaction = {
          ...tx,
          personId: primaryId,
          version: (tx.version || 1) + 1,
          updatedAt: now,
        };
        await db.transactions.put(updatedTx);
        await queueMutation(db, "transactions", "upsert", tx.id, updatedTx, tx.version);
        reassignedTransactions++;
      }

      const emis = await db.emiSchedules
        .filter((e) => cleanSecondaries.includes(e.personId))
        .toArray();
      for (const emi of emis) {
        const updatedEmi: EMISchedule = {
          ...emi,
          personId: primaryId,
          version: (emi.version || 1) + 1,
          updatedAt: now,
        };
        await db.emiSchedules.put(updatedEmi);
        await queueMutation(db, "emiSchedules", "upsert", emi.id, updatedEmi, emi.version);
      }

      const secNames: string[] = [];
      for (const secId of cleanSecondaries) {
        const sec = await db.people.get(secId);
        if (!sec) continue;
        secNames.push(sec.name);
        const mergedNote = `${sec.notes || ""} [Merged into ${primary.name} (${primary.id}) on ${now}]`.trim();
        const updatedSec: Person = {
          ...sec,
          deleted: true,
          deletedAt: now,
          notes: mergedNote,
          version: (sec.version || 1) + 1,
          updatedAt: now,
        };
        await db.people.put(updatedSec);
        await queueMutation(db, "people", "upsert", sec.id, updatedSec, sec.version);
      }

      await appendAuditLog(db, {
        entityId: primary.id,
        entityType: "person",
        action: "merge",
        details: `Merged ${secNames.join(", ")} into "${primary.name}" (${reassignedTransactions} transactions transferred)`,
        previousValue: JSON.stringify(cleanSecondaries),
        newValue: primary.id,
      });
    }
  );

  broadcastWorkspaceChange("mutation");
  return { reassignedTransactions };
}

export async function saveTransaction(
  input: TransactionInput,
  options?: {
    existingId?: string;
    attachments?: Attachment[];
    source?: CanonicalTransaction["source"];
    occurrenceId?: string;
  },
  db: AstraLedgerDatabase = getActiveDb()
): Promise<CanonicalTransaction> {
  const parsed = transactionInputSchema.parse(input);
  const now = new Date().toISOString();
  const wsId = getActiveWorkspaceId();
  const uid = getActiveOwnerId();

  const existing = options?.existingId ? await db.transactions.get(options.existingId) : undefined;
  const id = existing?.id || generateId();

  const amountMajor = toMinorUnits(parsed.amount, parsed.currency);
  const amountMinor = toMinorUnitsInt(amountMajor, parsed.currency);

  const person = parsed.personId ? await db.people.get(parsed.personId) : undefined;
  const fallbackName =
    parsed.name?.trim() ||
    (person
      ? `${parsed.type.toUpperCase()} · ${person.name}`
      : parsed.category || "Transaction");

  const record: CanonicalTransaction = {
    id,
    workspaceId: wsId,
    userId: existing?.userId || uid,
    personId: parsed.personId || undefined,
    accountId: existing?.accountId,
    type: parsed.type,
    amount: amountMajor,
    amountMinor,
    currency: parsed.currency || "INR",
    date: parsed.date,
    dueDate: parsed.dueDate || undefined,
    name: fallbackName,
    merchantName: parsed.merchantName || (person ? person.name : fallbackName),
    category: parsed.category,
    detailedCategory: existing?.detailedCategory,
    paymentMethod: parsed.paymentMethod || "Cash",
    notes: parsed.notes || undefined,
    tags: parsed.tags || [],
    refNumber: parsed.refNumber || undefined,
    priority: parsed.priority || "normal",
    status:
      existing?.status ||
      (parsed.type === "income" || parsed.type === "expense" || parsed.type === "transfer"
        ? "settled"
        : "pending"),
    source: options?.source || existing?.source || "manual",
    recurring: parsed.recurring,
    recurringInterval: parsed.recurring ? parsed.recurringInterval : undefined,
    recurringDefinitionId: existing?.recurringDefinitionId,
    occurrenceId: options?.occurrenceId || existing?.occurrenceId,
    isInterest: parsed.isInterest,
    interestKind: parsed.interestKind,
    pending: false,
    attachments: options?.attachments ?? existing?.attachments ?? [],
    deleted: false,
    version: existing ? (existing.version || 1) + 1 : 1,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  await db.transaction(
    "rw",
    [db.transactions, db.attachments, db.paymentAllocations, db.auditLogs, db.syncQueue],
    async () => {
      await db.transactions.put(record);
      await queueMutation(db, "transactions", "upsert", record.id, record, existing?.version);

      if (options?.attachments) {
        // Validate & store attachments
        for (const att of options.attachments) {
          attachmentValidationSchema.parse({
            name: att.name,
            size: att.size,
            type: att.type,
          });
          const fullAtt: Attachment = {
            ...att,
            workspaceId: wsId,
            userId: uid,
            txId: record.id,
            deleted: false,
          };
          await db.attachments.put(fullAtt);
          await queueMutation(db, "attachments", "upsert", fullAtt.id, fullAtt);
        }
      }

      // If a payment amount was reduced below its explicit allocations, trim/reverse excess allocations
      if (existing && (record.type === "received" || record.type === "repaid")) {
        const linkedAllocs = await db.paymentAllocations
          .where("paymentTxId")
          .equals(record.id)
          .filter((a) => !a.deleted)
          .toArray();
        const totalAllocated = linkedAllocs.reduce((s, a) => s + a.amountMinor, 0);
        if (totalAllocated > record.amountMinor) {
          for (const a of linkedAllocs) {
            const reversed: PaymentAllocation = {
              ...a,
              deleted: true,
              version: (a.version || 1) + 1,
              updatedAt: now,
            };
            await db.paymentAllocations.put(reversed);
            await queueMutation(db, "paymentAllocations", "upsert", a.id, reversed, a.version);
          }
        }
      }

      await appendAuditLog(db, {
        entityId: record.id,
        entityType: "transaction",
        action: existing ? "edit" : "create",
        details: `${existing ? "Edited" : "Recorded"} ${record.type} of ${record.amount} ${record.currency} (${record.name})`,
        previousValue: existing ? JSON.stringify(existing) : undefined,
        newValue: JSON.stringify(record),
      });
    }
  );

  broadcastWorkspaceChange("mutation", wsId);
  return record;
}

export async function softDeleteTransaction(
  txId: string,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<boolean> {
  const tx = await db.transactions.get(txId);
  if (!tx || tx.deleted) return false;
  const now = new Date().toISOString();
  const expiresAt = new Date(Date.now() + 30 * 86400000).toISOString();
  const wsId = getActiveWorkspaceId();
  const uid = getActiveOwnerId();

  await db.transaction(
    "rw",
    [db.transactions, db.paymentAllocations, db.recycleBin, db.auditLogs, db.syncQueue],
    async () => {
      const updated: CanonicalTransaction = {
        ...tx,
        deleted: true,
        deletedAt: now,
        version: (tx.version || 1) + 1,
        updatedAt: now,
      };
      await db.transactions.put(updated);
      await db.recycleBin.put({
        id: `recycle-tx-${tx.id}`,
        workspaceId: wsId,
        userId: uid,
        originalId: tx.id,
        type: "transaction",
        itemData: updated,
        deletedAt: now,
        expiresAt,
      });
      await queueMutation(db, "transactions", "upsert", tx.id, updated, tx.version);

      // Reverse any payment allocations tied to this transaction so balances recalculate accurately
      const allocs = await db.paymentAllocations
        .filter((a) => !a.deleted && (a.paymentTxId === txId || a.loanTxId === txId))
        .toArray();
      for (const alloc of allocs) {
        const rev: PaymentAllocation = {
          ...alloc,
          deleted: true,
          version: (alloc.version || 1) + 1,
          updatedAt: now,
        };
        await db.paymentAllocations.put(rev);
        await queueMutation(db, "paymentAllocations", "upsert", alloc.id, rev, alloc.version);
      }

      await appendAuditLog(db, {
        entityId: tx.id,
        entityType: "transaction",
        action: "delete",
        details: `Moved ${tx.type} transaction (${tx.amount} ${tx.currency}) to 30-day Recycle Bin`,
      });
    }
  );

  broadcastWorkspaceChange("mutation", wsId);
  return true;
}

export async function bulkSoftDeleteTransactions(
  txIds: string[],
  db: AstraLedgerDatabase = getActiveDb()
): Promise<number> {
  let count = 0;
  for (const id of txIds) {
    if (await softDeleteTransaction(id, db)) count++;
  }
  return count;
}

export async function restoreRecycleBinItem(
  recycleId: string,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<boolean> {
  const item = await db.recycleBin.get(recycleId);
  if (!item) return false;
  const now = new Date().toISOString();

  await db.transaction(
    "rw",
    [db.people, db.transactions, db.paymentAllocations, db.recycleBin, db.auditLogs, db.syncQueue],
    async () => {
      if (item.type === "person") {
        const existing = await db.people.get(item.originalId);
        if (existing) {
          const restored: Person = {
            ...existing,
            deleted: false,
            deletedAt: undefined,
            version: (existing.version || 1) + 1,
            updatedAt: now,
          };
          await db.people.put(restored);
          await queueMutation(db, "people", "upsert", restored.id, restored, existing.version);
        }
      } else {
        const existing = await db.transactions.get(item.originalId);
        if (existing) {
          const restored: CanonicalTransaction = {
            ...existing,
            deleted: false,
            deletedAt: undefined,
            version: (existing.version || 1) + 1,
            updatedAt: now,
          };
          await db.transactions.put(restored);
          await queueMutation(db, "transactions", "upsert", restored.id, restored, existing.version);
        }
      }

      await db.recycleBin.delete(recycleId);
      await appendAuditLog(db, {
        entityId: item.originalId,
        entityType: item.type,
        action: "restore",
        details: `Restored ${item.type} (${item.originalId}) from Recycle Bin`,
      });
    }
  );

  broadcastWorkspaceChange("mutation");
  return true;
}

export async function permanentlyDeleteRecycleItem(
  recycleId: string,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<boolean> {
  const item = await db.recycleBin.get(recycleId);
  if (!item) return false;
  const wsId = getActiveWorkspaceId();
  const uid = getActiveOwnerId();

  await db.transaction(
    "rw",
    [db.people, db.transactions, db.attachments, db.recycleBin, db.tombstones, db.syncQueue, db.auditLogs],
    async () => {
      const table = item.type === "person" ? "people" : "transactions";
      if (item.type === "person") {
        await db.people.delete(item.originalId);
      } else {
        await db.transactions.delete(item.originalId);
        await db.attachments.where("txId").equals(item.originalId).delete();
      }
      await db.recycleBin.delete(recycleId);
      await recordTombstone(db, table, item.originalId, wsId, uid);
      await appendAuditLog(db, {
        entityId: item.originalId,
        entityType: item.type,
        action: "purge",
        details: `Permanently purged ${item.type} (${item.originalId})`,
      });
    }
  );

  broadcastWorkspaceChange("mutation", wsId);
  return true;
}

export async function allocatePaymentManually(
  paymentTxId: string,
  loanTxId: string,
  amount: number,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<PaymentAllocation> {
  const validated = paymentAllocationInputSchema.parse({ paymentTxId, loanTxId, amount });
  const wsId = getActiveWorkspaceId();
  const uid = getActiveOwnerId();
  const now = new Date().toISOString();

  const payment = await db.transactions.get(validated.paymentTxId);
  const loan = await db.transactions.get(validated.loanTxId);

  if (!payment || !loan || payment.deleted || loan.deleted) {
    throw new Error("Both loan and payment transactions must be active.");
  }
  if (payment.personId !== loan.personId) {
    throw new Error("Allocation must link transactions belonging to the same person.");
  }
  if (payment.currency !== loan.currency) {
    throw new Error("Currency mismatch between payment and loan.");
  }
  const validDirection =
    (loan.type === "given" && payment.type === "received") ||
    (loan.type === "borrowed" && payment.type === "repaid");
  if (!validDirection) {
    throw new Error("Incompatible transaction types for allocation.");
  }

  const personTxs = await db.transactions
    .filter((t) => !t.deleted && t.personId === loan.personId)
    .toArray();
  const existingAllocs = await db.paymentAllocations.filter((a) => !a.deleted).toArray();

  const { txAllocationMap, paymentAvailabilityMap } = calculateCustomerOverdue(
    personTxs,
    existingAllocs
  );

  const loanState = txAllocationMap.get(loan.id);
  const payState = paymentAvailabilityMap.get(payment.id);
  const reqMinor = toMinorUnitsInt(validated.amount, loan.currency);
  const loanRemMinor = loanState ? toMinorUnitsInt(loanState.remainingAmount, loan.currency) : loan.amountMinor;
  const payAvailMinor = payState
    ? toMinorUnitsInt(payState.unallocatedRemaining + payState.fifoAllocated, payment.currency)
    : payment.amountMinor;

  if (reqMinor > loanRemMinor) {
    throw new Error(`Allocation exceeds remaining loan balance (${loanState?.remainingAmount ?? loan.amount}).`);
  }
  if (reqMinor > payAvailMinor) {
    throw new Error("Allocation exceeds available payment balance.");
  }

  const allocation: PaymentAllocation = {
    id: generateId(),
    workspaceId: wsId,
    userId: uid,
    paymentTxId: payment.id,
    loanTxId: loan.id,
    amount: toMinorUnits(validated.amount, loan.currency),
    amountMinor: reqMinor,
    currency: loan.currency,
    isManual: true,
    allocatedAt: now,
    deleted: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };

  await db.transaction("rw", [db.paymentAllocations, db.auditLogs, db.syncQueue], async () => {
    await db.paymentAllocations.put(allocation);
    await queueMutation(db, "paymentAllocations", "upsert", allocation.id, allocation);
    await appendAuditLog(db, {
      entityId: allocation.id,
      entityType: "payment_allocation",
      action: "allocate",
      details: `Allocated ${allocation.amount} ${allocation.currency} from payment to loan`,
    });
  });

  broadcastWorkspaceChange("mutation", wsId);
  return allocation;
}

export async function reverseAllocation(
  allocationId: string,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<boolean> {
  const existing = await db.paymentAllocations.get(allocationId);
  if (!existing || existing.deleted) return false;
  const now = new Date().toISOString();

  const reversed: PaymentAllocation = {
    ...existing,
    deleted: true,
    version: (existing.version || 1) + 1,
    updatedAt: now,
  };

  await db.transaction("rw", [db.paymentAllocations, db.auditLogs, db.syncQueue], async () => {
    await db.paymentAllocations.put(reversed);
    await queueMutation(db, "paymentAllocations", "upsert", existing.id, reversed, existing.version);
    await appendAuditLog(db, {
      entityId: existing.id,
      entityType: "payment_allocation",
      action: "reverse_allocate",
      details: `Reversed allocation of ${existing.amount} ${existing.currency}`,
    });
  });

  broadcastWorkspaceChange("mutation");
  return true;
}

export async function createEMIScheduleRecord(
  input: {
    personId: string;
    loanTxId: string;
    principalAmount: number;
    interestRate: number;
    interestMethod: InterestMethod;
    totalInstallments: number;
    startDate: string;
    currency?: string;
  },
  db: AstraLedgerDatabase = getActiveDb()
): Promise<{ schedule: EMISchedule; installments: EMIInstallment[] }> {
  const parsed = emiScheduleInputSchema.parse(input);
  const currency = input.currency || "INR";
  const wsId = getActiveWorkspaceId();
  const uid = getActiveOwnerId();
  const now = new Date().toISOString();

  const calc = generateEMISchedule(
    parsed.principalAmount,
    parsed.interestRate,
    parsed.totalInstallments,
    parsed.startDate,
    parsed.interestMethod,
    currency
  );

  const scheduleId = generateId();
  const schedule: EMISchedule = {
    id: scheduleId,
    workspaceId: wsId,
    userId: uid,
    personId: parsed.personId,
    loanTxId: parsed.loanTxId,
    principalAmount: toMinorUnits(parsed.principalAmount, currency),
    principalMinor: toMinorUnitsInt(parsed.principalAmount, currency),
    currency,
    interestRate: parsed.interestRate,
    interestMethod: parsed.interestMethod,
    totalInstallments: parsed.totalInstallments,
    paidInstallments: 0,
    startDate: parsed.startDate,
    installmentAmount: calc.monthlyEMI,
    installmentMinor: toMinorUnitsInt(calc.monthlyEMI, currency),
    status: "active",
    deleted: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };

  const installments: EMIInstallment[] = calc.installments.map((item) => ({
    id: generateId(),
    workspaceId: wsId,
    scheduleId,
    installmentNo: item.installmentNo,
    dueDate: item.dueDate,
    principalComponent: item.principalComponent,
    interestComponent: item.interestComponent,
    installmentAmount: item.installmentAmount,
    paidAmount: 0,
    remainingPrincipal: item.remainingPrincipal,
    status: "pending",
  }));

  await db.transaction(
    "rw",
    [db.emiSchedules, db.emiInstallments, db.auditLogs, db.syncQueue],
    async () => {
      await db.emiSchedules.put(schedule);
      await db.emiInstallments.bulkPut(installments);
      await queueMutation(db, "emiSchedules", "upsert", schedule.id, schedule);
      await appendAuditLog(db, {
        entityId: schedule.id,
        entityType: "emi",
        action: "create",
        details: `Created ${parsed.totalInstallments}-installment EMI schedule (${parsed.interestMethod}, ${parsed.interestRate}%)`,
      });
    }
  );

  broadcastWorkspaceChange("mutation", wsId);
  return { schedule, installments };
}

export async function saveBudgetRecord(
  input: { category: string; monthlyLimit: number; accent?: string },
  currency: string = "INR",
  db: AstraLedgerDatabase = getActiveDb()
): Promise<BudgetRecord> {
  const parsed = budgetInputSchema.parse(input);
  const wsId = getActiveWorkspaceId();
  const now = new Date().toISOString();
  const existing = await db.budgets.where("category").equals(parsed.category).first();

  const record: BudgetRecord = {
    id: existing?.id || generateId(),
    workspaceId: wsId,
    category: parsed.category,
    monthlyLimit: toMinorUnits(parsed.monthlyLimit, currency),
    monthlyLimitMinor: toMinorUnitsInt(parsed.monthlyLimit, currency),
    currency,
    accent: parsed.accent || "mint",
    deleted: false,
    version: existing ? (existing.version || 1) + 1 : 1,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  await db.transaction("rw", [db.budgets, db.auditLogs, db.syncQueue], async () => {
    await db.budgets.put(record);
    await queueMutation(db, "budgets", "upsert", record.id, record, existing?.version);
    await appendAuditLog(db, {
      entityId: record.id,
      entityType: "budget",
      action: existing ? "edit" : "create",
      details: `Set monthly budget for ${record.category} to ${record.monthlyLimit} ${currency}`,
    });
  });

  broadcastWorkspaceChange("mutation", wsId);
  return record;
}

export async function saveGoalRecord(
  input: {
    name: string;
    targetAmount: number;
    currentAmount?: number;
    targetDate: string;
    category: string;
  },
  currency: string = "INR",
  db: AstraLedgerDatabase = getActiveDb()
): Promise<GoalRecord> {
  const parsed = goalInputSchema.parse(input);
  const wsId = getActiveWorkspaceId();
  const now = new Date().toISOString();
  const currAmt = toMinorUnits(parsed.currentAmount ?? 0, currency);
  const tgtAmt = toMinorUnits(parsed.targetAmount, currency);

  const record: GoalRecord = {
    id: generateId(),
    workspaceId: wsId,
    name: parsed.name,
    targetAmount: tgtAmt,
    targetMinor: toMinorUnitsInt(tgtAmt, currency),
    currentAmount: currAmt,
    currentMinor: toMinorUnitsInt(currAmt, currency),
    currency,
    targetDate: parsed.targetDate,
    category: parsed.category,
    deleted: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };

  await db.transaction("rw", [db.goals, db.auditLogs, db.syncQueue], async () => {
    await db.goals.put(record);
    await queueMutation(db, "goals", "upsert", record.id, record);
    await appendAuditLog(db, {
      entityId: record.id,
      entityType: "goal",
      action: "create",
      details: `Created savings goal "${record.name}" (${tgtAmt} ${currency})`,
    });
  });

  broadcastWorkspaceChange("mutation", wsId);
  return record;
}

export async function contributeToGoalRecord(
  goalId: string,
  amount: number,
  note?: string,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<GoalRecord | null> {
  const existing = await db.goals.get(goalId);
  if (!existing || existing.deleted) return null;
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error("Contribution amount must be positive.");
  }

  const now = new Date().toISOString();
  const addMinor = toMinorUnitsInt(amount, existing.currency);
  const nextMinor = Math.max(0, existing.currentMinor + addMinor);
  const nextMajor = nextMinor / Math.pow(10, existing.currency === "JPY" ? 0 : 2);

  const updated: GoalRecord = {
    ...existing,
    currentMinor: nextMinor,
    currentAmount: toMinorUnits(nextMajor, existing.currency),
    version: (existing.version || 1) + 1,
    updatedAt: now,
  };

  await db.transaction(
    "rw",
    [db.goals, db.goalContributions, db.auditLogs, db.syncQueue],
    async () => {
      await db.goals.put(updated);
      await db.goalContributions.put({
        id: generateId(),
        workspaceId: getActiveWorkspaceId(),
        goalId,
        amount: toMinorUnits(amount, existing.currency),
        amountMinor: addMinor,
        note,
        contributedAt: now,
      });
      await queueMutation(db, "goals", "upsert", updated.id, updated, existing.version);
      await appendAuditLog(db, {
        entityId: updated.id,
        entityType: "goal",
        action: "edit",
        details: `Deposited ${amount} ${existing.currency} toward goal "${updated.name}"`,
      });
    }
  );

  broadcastWorkspaceChange("mutation");
  return updated;
}

export async function saveQuarantineRecord(
  input: {
    name: string;
    amount: number;
    category: string;
    trigger?: string;
    coolingDays?: number;
  },
  currency: string = "INR",
  db: AstraLedgerDatabase = getActiveDb()
): Promise<QuarantineRecord> {
  const parsed = quarantineInputSchema.parse(input);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + parsed.coolingDays * 86400000).toISOString();
  const amt = toMinorUnits(parsed.amount, currency);

  const record: QuarantineRecord = {
    id: generateId(),
    workspaceId: getActiveWorkspaceId(),
    name: parsed.name,
    amount: amt,
    amountMinor: toMinorUnitsInt(amt, currency),
    currency,
    category: parsed.category,
    trigger: parsed.trigger,
    coolingDays: parsed.coolingDays,
    expiresAt,
    status: "quarantined",
    deleted: false,
    version: 1,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  await db.transaction("rw", [db.quarantineItems, db.auditLogs, db.syncQueue], async () => {
    await db.quarantineItems.put(record);
    await queueMutation(db, "quarantineItems", "upsert", record.id, record);
    await appendAuditLog(db, {
      entityId: record.id,
      entityType: "quarantine",
      action: "create",
      details: `Quarantined "${record.name}" (${amt} ${currency}) for ${parsed.coolingDays}d`,
    });
  });

  broadcastWorkspaceChange("mutation");
  return record;
}

export async function resolveQuarantineRecord(
  id: string,
  action: "saved" | "approved" | "delete",
  db: AstraLedgerDatabase = getActiveDb()
): Promise<void> {
  const existing = await db.quarantineItems.get(id);
  if (!existing) return;
  const now = new Date().toISOString();

  if (action === "delete") {
    const deleted: QuarantineRecord = {
      ...existing,
      deleted: true,
      version: (existing.version || 1) + 1,
      updatedAt: now,
    };
    await db.quarantineItems.put(deleted);
    await queueMutation(db, "quarantineItems", "upsert", id, deleted, existing.version);
    broadcastWorkspaceChange("mutation");
    return;
  }

  let convertedTxId: string | undefined;
  if (action === "approved") {
    const tx = await saveTransaction(
      {
        type: "expense",
        amount: existing.amount,
        currency: existing.currency,
        date: now.slice(0, 10),
        name: existing.name,
        category: existing.category,
        paymentMethod: "Cash",
        notes: `Approved after quarantine: ${existing.trigger}`,
        tags: ["quarantine-approved"],
        priority: "normal",
        recurring: false,
        isInterest: false,
      },
      { source: "quarantine" },
      db
    );
    convertedTxId = tx.id;
  }

  const updated: QuarantineRecord = {
    ...existing,
    status: action,
    convertedTxId,
    version: (existing.version || 1) + 1,
    updatedAt: now,
  };
  await db.quarantineItems.put(updated);
  await queueMutation(db, "quarantineItems", "upsert", id, updated, existing.version);
  broadcastWorkspaceChange("mutation");
}

export async function saveRecurringDefinitionRecord(
  input: Omit<RecurringDefinition, "id" | "workspaceId" | "userId" | "deleted" | "version" | "createdAt" | "updatedAt">,
  existingId?: string,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<RecurringDefinition> {
  const existing = existingId ? await db.recurringDefinitions.get(existingId) : undefined;
  const now = new Date().toISOString();
  const record: RecurringDefinition = {
    ...input,
    id: existing?.id || generateId(),
    workspaceId: getActiveWorkspaceId(),
    userId: getActiveOwnerId(),
    deleted: false,
    version: existing ? (existing.version || 1) + 1 : 1,
    createdAt: existing?.createdAt || now,
    updatedAt: now,
  };

  await db.transaction("rw", [db.recurringDefinitions, db.auditLogs, db.syncQueue], async () => {
    await db.recurringDefinitions.put(record);
    await queueMutation(db, "recurringDefinitions", "upsert", record.id, record, existing?.version);
    await appendAuditLog(db, {
      entityId: record.id,
      entityType: "recurring",
      action: existing ? "edit" : "create",
      details: `${existing ? "Updated" : "Created"} recurring ${record.cadence} rule "${record.name}"`,
    });
  });

  broadcastWorkspaceChange("mutation");
  return record;
}

export async function saveSimulationScenario(
  sim: Omit<SavedSimulation, "id" | "workspaceId" | "deleted" | "version" | "createdAt" | "updatedAt">,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<SavedSimulation> {
  const now = new Date().toISOString();
  const record: SavedSimulation = {
    ...sim,
    id: generateId(),
    workspaceId: getActiveWorkspaceId(),
    deleted: false,
    version: 1,
    createdAt: now,
    updatedAt: now,
  };
  await db.savedSimulations.put(record);
  broadcastWorkspaceChange("mutation");
  return record;
}

export async function logReminderGenerated(
  person: Person,
  tx: CanonicalTransaction,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<void> {
  await appendAuditLog(db, {
    entityId: tx.id,
    entityType: "transaction",
    action: "reminder",
    details: `Generated WhatsApp reminder preview for "${person.name}" (${tx.amount} ${tx.currency})`,
  });
}

export async function settlePersonNetExplicitly(
  personId: string,
  note?: string,
  db: AstraLedgerDatabase = getActiveDb()
): Promise<CanonicalTransaction | null> {
  const person = await db.people.get(personId);
  if (!person || person.deleted) return null;
  const txs = await db.transactions
    .filter((t) => !t.deleted && t.personId === personId)
    .toArray();
  const currency = txs[0]?.currency || "INR";

  let given = 0;
  let received = 0;
  let borrowed = 0;
  let repaid = 0;
  for (const t of txs) {
    const m = toMinorUnitsInt(t.amount, currency);
    if (t.type === "given") given += m;
    else if (t.type === "received") received += m;
    else if (t.type === "borrowed") borrowed += m;
    else if (t.type === "repaid") repaid += m;
  }

  const recRem = Math.max(0, given - received);
  const payRem = Math.max(0, borrowed - repaid);
  const netMinor = recRem - payRem;
  if (netMinor === 0) return null;

  const today = new Date().toISOString().slice(0, 10);
  const settleAmt = Math.abs(netMinor) / Math.pow(10, currency === "JPY" ? 0 : 2);

  // Record explicit confirmed settlement transaction
  const tx = await saveTransaction(
    {
      type: netMinor > 0 ? "received" : "repaid",
      amount: settleAmt,
      currency,
      personId,
      date: today,
      name: `Net settlement with ${person.name}`,
      category: "Personal Loan",
      paymentMethod: "Cash",
      notes: note || `Confirmed net settlement (Receivable ${recRem / 100} vs Payable ${payRem / 100})`,
      tags: ["net-settlement"],
      priority: "normal",
      recurring: false,
      isInterest: false,
    },
    { source: "manual" },
    db
  );
  return tx;
}
