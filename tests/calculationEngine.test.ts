import { describe, it, expect } from "vitest";
import {
  calculateCustomerSummary,
  calculateDashboardSummary,
  calculateCashflowSummary,
  calculateCustomerOverdue,
  generateEMISchedule,
  generateDueRecurringOccurrences,
} from "@/engine/calculationEngine";
import type {
  CanonicalTransaction,
  PaymentAllocation,
  Person,
  RecurringDefinition,
} from "@/lib/types";

const BASE_TIME = "2026-10-01T10:00:00.000Z";

function makePerson(id: string, name: string, archived = false): Person {
  return {
    id,
    workspaceId: "ws-1",
    userId: "u-1",
    name,
    tags: [],
    favorite: false,
    archived,
    deleted: false,
    version: 1,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
  };
}

function makeTx(
  overrides: Partial<CanonicalTransaction> & {
    id: string;
    type: CanonicalTransaction["type"];
    amount: number;
  }
): CanonicalTransaction {
  return {
    workspaceId: "ws-1",
    userId: "u-1",
    personId: overrides.personId,
    currency: "INR",
    amountMinor: Math.round(overrides.amount * 100),
    date: "2026-10-10",
    name: overrides.name || `${overrides.type} ${overrides.amount}`,
    category: "Personal Loan",
    paymentMethod: "UPI",
    tags: [],
    priority: "normal",
    status: "pending",
    source: "manual",
    recurring: false,
    attachments: [],
    deleted: false,
    version: 1,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    ...overrides,
  };
}

describe("Financial Calculation Engine — Mandatory Scenarios 1 to 9 + Precision", () => {
  it("Test 1: Simple Receivable — Given 1000, Received 400 -> Remaining Receivable = 600", () => {
    const p1 = makePerson("p1", "Rahul");
    const txs = [
      makeTx({ id: "t1", personId: p1.id, type: "given", amount: 1000, date: "2026-10-01" }),
      makeTx({ id: "t2", personId: p1.id, type: "received", amount: 400, date: "2026-10-05" }),
    ];
    const summary = calculateCustomerSummary(txs, p1.id, [], "INR", "2026-10-10");
    expect(summary.given).toBe(1000);
    expect(summary.received).toBe(400);
    expect(summary.outstandingReceivable).toBe(600);
    expect(summary.outstandingPayable).toBe(0);
    expect(summary.netPosition).toBe(600);
  });

  it("Test 2: Simple Payable — Borrowed 5000, Repaid 2000 -> Remaining Payable = 3000", () => {
    const p1 = makePerson("p1", "Amit");
    const txs = [
      makeTx({ id: "t1", personId: p1.id, type: "borrowed", amount: 5000, date: "2026-10-01" }),
      makeTx({ id: "t2", personId: p1.id, type: "repaid", amount: 2000, date: "2026-10-05" }),
    ];
    const summary = calculateCustomerSummary(txs, p1.id, [], "INR", "2026-10-10");
    expect(summary.borrowed).toBe(5000);
    expect(summary.repaid).toBe(2000);
    expect(summary.outstandingPayable).toBe(3000);
    expect(summary.outstandingReceivable).toBe(0);
    expect(summary.netPosition).toBe(-3000);
  });

  it("Test 3: Same-Customer Bidirectional — Given 1000 & Borrowed 500 -> Rec 1000, Pay 500, Net +500", () => {
    const p1 = makePerson("p1", "Vikram");
    const txs = [
      makeTx({ id: "t1", personId: p1.id, type: "given", amount: 1000, date: "2026-10-01" }),
      makeTx({ id: "t2", personId: p1.id, type: "borrowed", amount: 500, date: "2026-10-02" }),
    ];
    const summary = calculateCustomerSummary(txs, p1.id, [], "INR", "2026-10-10");
    expect(summary.outstandingReceivable).toBe(1000);
    expect(summary.outstandingPayable).toBe(500);
    expect(summary.netPosition).toBe(500);
  });

  it("Test 4: Cross-Customer Isolation — Customer A owes 500, I owe Customer B 500", () => {
    const a = makePerson("pa", "Customer A");
    const b = makePerson("pb", "Customer B");
    const txs = [
      makeTx({ id: "t1", personId: a.id, type: "given", amount: 500 }),
      makeTx({ id: "t2", personId: b.id, type: "borrowed", amount: 500 }),
    ];
    const totals = calculateDashboardSummary(txs, [a, b], [], "INR", "2026-10-10");
    expect(totals.totalReceivable).toBe(500);
    expect(totals.totalPayable).toBe(500);
    expect(totals.net).toBe(0);
  });

  it("Test 5: Unallocated Overpayment — Given 1000, Received 1500 -> Rec 0, Overpayment Credit 500", () => {
    const a = makePerson("pa", "A");
    const b = makePerson("pb", "B");
    const txs = [
      makeTx({ id: "t1", personId: a.id, type: "given", amount: 1000 }),
      makeTx({ id: "t2", personId: a.id, type: "received", amount: 1500 }),
      makeTx({ id: "t3", personId: b.id, type: "given", amount: 2000 }),
    ];
    const summaryA = calculateCustomerSummary(txs, a.id, [], "INR", "2026-10-10");
    expect(summaryA.outstandingReceivable).toBe(0);
    expect(summaryA.advanceReceived).toBe(500);

    // Overpayment on A MUST NOT reduce B's 2000 receivable!
    const totals = calculateDashboardSummary(txs, [a, b], [], "INR", "2026-10-10");
    expect(totals.totalReceivable).toBe(2000);
    expect(totals.advanceReceived).toBe(500);
  });

  it("Test 6: FIFO Partial Settlement Across Multiple Loans — Given 1000 overdue, Given 1000 future, Received 1200", () => {
    const p = makePerson("p1", "Sonia");
    const loanOverdue = makeTx({
      id: "l1",
      personId: p.id,
      type: "given",
      amount: 1000,
      date: "2026-10-01",
      dueDate: "2026-10-05",
    });
    const loanFuture = makeTx({
      id: "l2",
      personId: p.id,
      type: "given",
      amount: 1000,
      date: "2026-10-02",
      dueDate: "2026-10-20",
    });
    const payment = makeTx({
      id: "pay1",
      personId: p.id,
      type: "received",
      amount: 1200,
      date: "2026-10-10",
    });

    const overdue = calculateCustomerOverdue([loanOverdue, loanFuture, payment], [], "2026-10-10");
    expect(overdue.txAllocationMap.get("l1")?.remainingAmount).toBe(0);
    expect(overdue.txAllocationMap.get("l1")?.status).toBe("settled");
    expect(overdue.txAllocationMap.get("l2")?.remainingAmount).toBe(800);
    expect(overdue.overdueReceivable).toBe(0);
    expect(overdue.overdueCount).toBe(0);
  });

  it("Test 7: Explicit Payment Allocation Reserving Before FIFO (No Double-Counting!)", () => {
    const p = makePerson("p1", "Karan");
    const l1 = makeTx({
      id: "l1",
      personId: p.id,
      type: "given",
      amount: 1000,
      date: "2026-10-01",
      dueDate: "2026-10-05", // overdue at 2026-10-10
    });
    const l2 = makeTx({
      id: "l2",
      personId: p.id,
      type: "given",
      amount: 1000,
      date: "2026-10-02",
      dueDate: "2026-10-25",
    });
    const payment = makeTx({
      id: "pay1",
      personId: p.id,
      type: "received",
      amount: 1000,
      date: "2026-10-08",
    });
    const explicitAlloc: PaymentAllocation = {
      id: "alloc-1",
      workspaceId: "ws-1",
      userId: "u-1",
      paymentTxId: "pay1",
      loanTxId: "l2",
      amount: 1000,
      amountMinor: 100000,
      currency: "INR",
      isManual: true,
      allocatedAt: BASE_TIME,
      version: 1,
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
    };

    const overdue = calculateCustomerOverdue([l1, l2, payment], [explicitAlloc], "2026-10-10");
    expect(overdue.txAllocationMap.get("l2")?.remainingAmount).toBe(0);
    expect(overdue.txAllocationMap.get("l1")?.remainingAmount).toBe(1000);
    expect(overdue.paymentAvailabilityMap.get("pay1")?.explicitAllocated).toBe(1000);
    expect(overdue.paymentAvailabilityMap.get("pay1")?.fifoAllocated).toBe(0);
    expect(overdue.overdueReceivable).toBe(1000);
    expect(overdue.overdueCount).toBe(1);
  });

  it("Test 8: Cashflow Separation — Lending principal changes cash balance without inflating personal income/expense", () => {
    const txs: CanonicalTransaction[] = [
      makeTx({ id: "t1", type: "income", amount: 50000, category: "INCOME" }),
      makeTx({ id: "t2", type: "expense", amount: 15000, category: "FOOD_AND_DRINK" }),
      makeTx({ id: "t3", personId: "p1", type: "given", amount: 10000 }),
      makeTx({ id: "t4", personId: "p1", type: "received", amount: 4000 }),
      makeTx({ id: "t5", personId: "p2", type: "borrowed", amount: 5000 }),
      makeTx({ id: "t6", personId: "p2", type: "repaid", amount: 1000 }),
    ];

    const cash = calculateCashflowSummary(20000, txs, "INR");
    expect(cash.normalIncome).toBe(50000);
    expect(cash.normalExpense).toBe(15000);
    // Cash: 20000 opening + 50000 - 15000 - 10000 + 4000 + 5000 - 1000 = 53000
    expect(cash.currentCashBalance).toBe(53000);
  });

  it("Test 9: Archived Person Totals Stay Included in Global Totals", () => {
    const active = makePerson("p1", "Active", false);
    const archived = makePerson("p2", "Archived", true);
    const txs = [
      makeTx({ id: "t1", personId: active.id, type: "given", amount: 1000 }),
      makeTx({ id: "t2", personId: archived.id, type: "given", amount: 2500 }),
    ];
    const totals = calculateDashboardSummary(txs, [active, archived], [], "INR", "2026-10-10");
    expect(totals.totalReceivable).toBe(3500);
    expect(totals.totalPeopleCount).toBe(1); // active non-archived directory count
  });

  it("Decimal minor-unit precision: 100.1 + 200.2 exact paise arithmetic & multi-currency isolation", () => {
    const p1 = makePerson("p1", "Decimal");
    const txs = [
      makeTx({ id: "t1", personId: p1.id, type: "given", amount: 100.1, currency: "INR" }),
      makeTx({ id: "t2", personId: p1.id, type: "given", amount: 200.2, currency: "INR" }),
      makeTx({ id: "t3", personId: p1.id, type: "received", amount: 50.05, currency: "INR" }),
    ];
    const summary = calculateCustomerSummary(txs, p1.id, [], "INR", "2026-10-10");
    expect(summary.given).toBe(300.3);
    expect(summary.outstandingReceivable).toBe(250.25);

    // Multi-currency isolation in global summary
    const p2 = makePerson("p2", "USD Contact");
    const usdTx = makeTx({
      id: "t4",
      personId: p2.id,
      type: "given",
      amount: 100,
      amountMinor: 10000,
      currency: "USD",
    });
    const inrGlobal = calculateDashboardSummary([...txs, usdTx], [p1, p2], [], "INR");
    const usdGlobal = calculateDashboardSummary([...txs, usdTx], [p1, p2], [], "USD");
    expect(inrGlobal.totalReceivable).toBe(250.25);
    expect(usdGlobal.totalReceivable).toBe(100);
  });

  it("EMI Schedules (Interest-Free, Simple Interest, Reducing Balance) sum cleanly to principal", () => {
    const zeroInterest = generateEMISchedule(10000, 0, 3, "2026-10-01", "interest_free", "INR");
    expect(zeroInterest.installments.length).toBe(3);
    const totalPrincipalZero = zeroInterest.installments.reduce((s, x) => s + x.principalComponent, 0);
    expect(Math.round(totalPrincipalZero * 100)).toBe(1000000);

    const simple = generateEMISchedule(12000, 12, 12, "2026-10-01", "simple", "INR");
    expect(simple.installments.length).toBe(12);
    const totalPrincipalSimple = simple.installments.reduce((s, x) => s + x.principalComponent, 0);
    expect(Math.round(totalPrincipalSimple * 100)).toBe(1200000);
    expect(simple.installments[0].interestComponent).toBeGreaterThan(0);

    const reducing = generateEMISchedule(100000, 12, 12, "2026-10-01", "reducing", "INR");
    expect(reducing.installments.length).toBe(12);
    const totalPrincipalRed = reducing.installments.reduce((s, x) => s + x.principalComponent, 0);
    expect(Math.round(totalPrincipalRed * 100)).toBe(10000000);
    expect(reducing.installments[11].remainingPrincipal).toBe(0);
    expect(reducing.installments[0].interestComponent).toBeGreaterThan(
      reducing.installments[11].interestComponent
    );
  });

  it("Recurring Occurrence Generation is strictly idempotent via occurrenceId", () => {
    const def: RecurringDefinition = {
      id: "11111111-1111-4111-8111-111111111111",
      workspaceId: "ws-1",
      userId: "u-1",
      name: "Netflix",
      txType: "expense",
      amount: 649,
      amountMinor: 64900,
      currency: "INR",
      cadence: "monthly",
      nextDate: "2026-10-01",
      category: "ENTERTAINMENT",
      paymentMethod: "Credit Card",
      essential: false,
      paused: false,
      autoCreate: true,
      deleted: false,
      version: 1,
      createdAt: BASE_TIME,
      updatedAt: BASE_TIME,
    };

    const run1 = generateDueRecurringOccurrences([def], [], "2026-11-05", "ws-1");
    expect(run1.generated.length).toBe(2); // 2026-10-01 and 2026-11-01
    expect(run1.updatedDefinitions[0].nextDate).toBe("2026-12-01");

    const run2 = generateDueRecurringOccurrences([def], run1.generated, "2026-11-05", "ws-1");
    expect(run2.generated.length).toBe(0);
  });

  it("Performance benchmark: 100,000 transactions across 500 counterparties finishes under 2000ms", () => {
    const people: Person[] = Array.from({ length: 500 }, (_, i) =>
      makePerson(`p-${i}`, `Contact ${i}`)
    );
    const txs: CanonicalTransaction[] = Array.from({ length: 100_000 }, (_, i) => {
      const pid = `p-${Math.floor(i / 2) % 500}`;
      const type = i % 2 === 0 ? "given" : "received";
      return makeTx({
        id: `tx-${i}`,
        personId: pid,
        type,
        amount: type === "given" ? 500 : 250,
        date: "2026-10-10",
      });
    });

    const t0 = performance.now();
    const totals = calculateDashboardSummary(txs, people, [], "INR", "2026-10-15");
    const elapsedMs = performance.now() - t0;

    expect(totals.totalReceivable).toBe((100_000 / 2) * (500 - 250));
    expect(elapsedMs).toBeLessThan(2000);
  });
});
