import {
  DEMO_WORKSPACE_ID,
  initializeWorkspaceDb,
  getWorkspaceDb,
} from "@/database/dexie";
import type {
  Person,
  CanonicalTransaction,
  BudgetRecord,
  GoalRecord,
  RecurringDefinition,
  QuarantineRecord,
} from "@/lib/types";
import { toMinorUnitsInt, toDateOnlyString } from "@/lib/money";

export async function seedIsolatedDemoWorkspace(): Promise<void> {
  const db = await initializeWorkspaceDb(DEMO_WORKSPACE_ID, "demo", {
    isDemo: true,
    name: "Astra Demo Sketchbook",
  });

  const existingTx = await db.transactions.count();
  if (existingTx > 0) return;

  const now = new Date();
  const nowIso = now.toISOString();
  const d = (offsetDays: number) =>
    toDateOnlyString(new Date(now.getTime() + offsetDays * 86400000));

  await db.workspaces.update(DEMO_WORKSPACE_ID, {
    openingCashMinor: toMinorUnitsInt(250000, "INR"),
    updatedAt: nowIso,
  });

  const demoPeople: Person[] = [
    {
      id: "00000000-0000-4000-8000-00000000d001",
      workspaceId: DEMO_WORKSPACE_ID,
      userId: "demo",
      name: "Rahul Sharma",
      phone: "+91 98765 43210",
      email: "rahul@example.com",
      company: "Sharma Traders",
      tags: ["#Demo", "#Friend"],
      favorite: true,
      archived: false,
      deleted: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "00000000-0000-4000-8000-00000000d002",
      workspaceId: DEMO_WORKSPACE_ID,
      userId: "demo",
      name: "Amit Kumar",
      phone: "+91 99887 76655",
      company: "Kumar Logistics",
      tags: ["#Demo", "#Business"],
      favorite: false,
      archived: false,
      deleted: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "00000000-0000-4000-8000-00000000d003",
      workspaceId: DEMO_WORKSPACE_ID,
      userId: "demo",
      name: "Priya Patel",
      phone: "+91 91234 56780",
      company: "Patel Consultancy",
      tags: ["#Demo"],
      favorite: true,
      archived: false,
      deleted: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];

  await db.people.bulkPut(demoPeople);

  const makeTx = (
    id: string,
    partial: Partial<CanonicalTransaction> & {
      type: CanonicalTransaction["type"];
      amount: number;
      date: string;
      name: string;
      category: string;
    }
  ): CanonicalTransaction => ({
    id,
    workspaceId: DEMO_WORKSPACE_ID,
    userId: "demo",
    currency: "INR",
    paymentMethod: "UPI",
    tags: ["#Demo"],
    priority: "normal",
    status: "settled",
    source: "sample",
    recurring: false,
    deleted: false,
    version: 1,
    createdAt: nowIso,
    updatedAt: nowIso,
    ...partial,
    amountMinor: toMinorUnitsInt(partial.amount, "INR"),
  });

  const demoTxs: CanonicalTransaction[] = [
    makeTx("00000000-0000-4000-8000-00000000e001", {
      type: "income",
      amount: 145000,
      date: d(-10),
      name: "Helios Labs Retainer",
      merchantName: "Helios Labs",
      category: "INCOME",
      paymentMethod: "Bank Transfer",
    }),
    makeTx("00000000-0000-4000-8000-00000000e002", {
      type: "expense",
      amount: 32000,
      date: d(-18),
      name: "Apartment Rent",
      merchantName: "Hawthorne Residency",
      category: "RENT_AND_UTILITIES",
      paymentMethod: "Bank Transfer",
    }),
    makeTx("00000000-0000-4000-8000-00000000e003", {
      type: "expense",
      amount: 420,
      date: d(-2),
      name: "Blue Bottle Coffee",
      merchantName: "Blue Bottle",
      category: "FOOD_AND_DRINK",
      paymentMethod: "UPI",
    }),
    makeTx("00000000-0000-4000-8000-00000000e004", {
      type: "expense",
      amount: 3850,
      date: d(-5),
      name: "Organic Groceries",
      merchantName: "Nature's Basket",
      category: "FOOD_AND_DRINK",
      paymentMethod: "UPI",
    }),
    makeTx("00000000-0000-4000-8000-00000000e005", {
      type: "expense",
      amount: 1450,
      date: d(-4),
      name: "Metro & Uber Rides",
      merchantName: "Uber",
      category: "TRANSPORTATION",
      paymentMethod: "UPI",
    }),
    makeTx("00000000-0000-4000-8000-00000000e006", {
      type: "given",
      personId: demoPeople[0].id,
      amount: 15000,
      date: d(-20),
      dueDate: d(-5),
      name: "Lent to Rahul Sharma",
      merchantName: "Rahul Sharma",
      category: "Personal Loan",
      notes: "Stock procurement advance",
      priority: "high",
      status: "pending",
    }),
    makeTx("00000000-0000-4000-8000-00000000e007", {
      type: "received",
      personId: demoPeople[0].id,
      amount: 5000,
      date: d(-3),
      name: "Received from Rahul Sharma",
      merchantName: "Rahul Sharma",
      category: "Personal Loan",
      notes: "Part payment via UPI",
      status: "settled",
    }),
    makeTx("00000000-0000-4000-8000-00000000e008", {
      type: "borrowed",
      personId: demoPeople[1].id,
      amount: 20000,
      date: d(-14),
      dueDate: d(10),
      name: "Borrowed from Amit Kumar",
      merchantName: "Amit Kumar",
      category: "Business Loan",
      notes: "Short-term office equipment support",
      status: "pending",
    }),
    makeTx("00000000-0000-4000-8000-00000000e009", {
      type: "repaid",
      personId: demoPeople[1].id,
      amount: 5000,
      date: d(-1),
      name: "Repaid to Amit Kumar",
      merchantName: "Amit Kumar",
      category: "Business Loan",
      notes: "First repayment installment",
      status: "settled",
    }),
    makeTx("00000000-0000-4000-8000-00000000e010", {
      type: "given",
      personId: demoPeople[2].id,
      amount: 8000,
      date: d(-6),
      dueDate: d(5),
      name: "Lent to Priya Patel",
      merchantName: "Priya Patel",
      category: "Friends",
      notes: "Travel booking split",
      status: "pending",
    }),
  ];

  await db.transactions.bulkPut(demoTxs);

  const demoBudgets: BudgetRecord[] = [
    {
      id: "00000000-0000-4000-8000-00000000b001",
      workspaceId: DEMO_WORKSPACE_ID,
      category: "FOOD_AND_DRINK",
      monthlyLimit: 18000,
      monthlyLimitMinor: toMinorUnitsInt(18000, "INR"),
      currency: "INR",
      accent: "mint",
      deleted: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "00000000-0000-4000-8000-00000000b002",
      workspaceId: DEMO_WORKSPACE_ID,
      category: "TRANSPORTATION",
      monthlyLimit: 8000,
      monthlyLimitMinor: toMinorUnitsInt(8000, "INR"),
      currency: "INR",
      accent: "gold",
      deleted: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  await db.budgets.bulkPut(demoBudgets);

  const demoGoals: GoalRecord[] = [
    {
      id: "00000000-0000-4000-8000-00000000g001",
      workspaceId: DEMO_WORKSPACE_ID,
      name: "Emergency Buffer",
      targetAmount: 300000,
      targetMinor: toMinorUnitsInt(300000, "INR"),
      currentAmount: 175000,
      currentMinor: toMinorUnitsInt(175000, "INR"),
      currency: "INR",
      targetDate: d(240),
      category: "CASH_RESERVE",
      deleted: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  await db.goals.bulkPut(demoGoals);

  const demoRec: RecurringDefinition[] = [
    {
      id: "00000000-0000-4000-8000-00000000r001",
      workspaceId: DEMO_WORKSPACE_ID,
      userId: "demo",
      name: "Apartment Rent",
      txType: "expense",
      amount: 32000,
      amountMinor: toMinorUnitsInt(32000, "INR"),
      currency: "INR",
      cadence: "monthly",
      nextDate: d(12),
      category: "RENT_AND_UTILITIES",
      paymentMethod: "Bank Transfer",
      essential: true,
      paused: false,
      autoCreate: false,
      deleted: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
    {
      id: "00000000-0000-4000-8000-00000000r002",
      workspaceId: DEMO_WORKSPACE_ID,
      userId: "demo",
      name: "Cloud & Streaming Bundle",
      txType: "expense",
      amount: 899,
      amountMinor: toMinorUnitsInt(899, "INR"),
      currency: "INR",
      cadence: "monthly",
      nextDate: d(4),
      category: "ENTERTAINMENT",
      paymentMethod: "UPI",
      essential: false,
      paused: false,
      autoCreate: false,
      deleted: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  await db.recurringDefinitions.bulkPut(demoRec);

  const demoQuarantine: QuarantineRecord[] = [
    {
      id: "00000000-0000-4000-8000-00000000q001",
      workspaceId: DEMO_WORKSPACE_ID,
      name: "Keychron Q1 Mechanical Keyboard",
      amount: 14500,
      amountMinor: toMinorUnitsInt(14500, "INR"),
      currency: "INR",
      category: "SHOPPING",
      trigger: "Desk setup impulse",
      coolingDays: 3,
      expiresAt: new Date(now.getTime() + 48 * 3600000).toISOString(),
      status: "quarantined",
      deleted: false,
      version: 1,
      createdAt: nowIso,
      updatedAt: nowIso,
    },
  ];
  await db.quarantineItems.bulkPut(demoQuarantine);
}

export async function clearDemoWorkspace(): Promise<void> {
  const db = getWorkspaceDb(DEMO_WORKSPACE_ID);
  if (!db.isOpen()) await db.open();
  await Promise.all([
    db.people.clear(),
    db.transactions.clear(),
    db.paymentAllocations.clear(),
    db.budgets.clear(),
    db.goals.clear(),
    db.recurringDefinitions.clear(),
    db.quarantineItems.clear(),
  ]);
}
