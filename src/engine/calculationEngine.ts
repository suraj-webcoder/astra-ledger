import type {
  CanonicalTransaction,
  Person,
  PaymentAllocation,
  CustomerCalculation,
  CalculationSummary,
  CashflowSummary,
  EMISummaryItem,
  PaymentMethodBreakdown,
  InterestMethod,
  RecurringDefinition,
  RecurringInterval,
} from "@/lib/types";
import {
  toMinorUnitsInt,
  fromMinorUnitsInt,
  toMinorUnits,
  isTxOverdue,
  parseDateOnly,
  toDateOnlyString,
} from "@/lib/money";

export interface TransactionAllocationState {
  txId: string;
  originalAmount: number;
  allocatedAmount: number;
  remainingAmount: number;
  isFullySettled: boolean;
  status: "pending" | "partial" | "settled" | "overdue";
}

export interface PaymentAvailabilityState {
  paymentTxId: string;
  originalAmount: number;
  explicitAllocated: number;
  fifoAllocated: number;
  unallocatedRemaining: number;
}

function compareTxDeterministic(a: CanonicalTransaction, b: CanonicalTransaction): number {
  const dateDiff = a.date.localeCompare(b.date);
  if (dateDiff !== 0) return dateDiff;
  const createdDiff = (a.createdAt || "").localeCompare(b.createdAt || "");
  if (createdDiff !== 0) return createdDiff;
  return a.id.localeCompare(b.id);
}

/**
 * Resolves explicit allocations first (reserving payment & loan capacities),
 * then allocates remaining unallocated payment balances via deterministic FIFO.
 * Prevents double-counting any payment across multiple loans.
 */
export function calculateCustomerOverdue(
  customerTxs: CanonicalTransaction[],
  allocations: PaymentAllocation[] = [],
  referenceDateStr?: string
): {
  overdueReceivable: number;
  overduePayable: number;
  overdueCount: number;
  txAllocationMap: Map<string, TransactionAllocationState>;
  paymentAvailabilityMap: Map<string, PaymentAvailabilityState>;
} {
  const txAllocationMap = new Map<string, TransactionAllocationState>();
  const paymentAvailabilityMap = new Map<string, PaymentAvailabilityState>();

  const activeTxs = customerTxs.filter((t) => !t.deleted);

  const resolveDirection = (
    loanType: "given" | "borrowed",
    paymentType: "received" | "repaid"
  ) => {
    const loans = activeTxs
      .filter((t) => t.type === loanType)
      .sort(compareTxDeterministic);
    const payments = activeTxs
      .filter((t) => t.type === paymentType)
      .sort(compareTxDeterministic);

    const loanMap = new Map(loans.map((l) => [l.id, l]));
    const paymentMap = new Map(payments.map((p) => [p.id, p]));

    const loanUsedMinor = new Map<string, number>();
    const paymentUsedMinor = new Map<string, number>();

    for (const l of loans) loanUsedMinor.set(l.id, 0);
    for (const p of payments) paymentUsedMinor.set(p.id, 0);

    // Step 1: Reserve valid explicit allocations FIRST
    for (const alloc of allocations) {
      if (alloc.deleted) continue;
      const loan = loanMap.get(alloc.loanTxId);
      const payment = paymentMap.get(alloc.paymentTxId);
      if (!loan || !payment) continue;
      if (loan.currency !== payment.currency) continue;
      if (loan.personId !== payment.personId) continue;

      const reqMinor =
        typeof alloc.amountMinor === "number" && alloc.amountMinor > 0
          ? alloc.amountMinor
          : toMinorUnitsInt(alloc.amount, loan.currency);
      if (reqMinor <= 0) continue;

      const loanCap = toMinorUnitsInt(loan.amount, loan.currency) - (loanUsedMinor.get(loan.id) ?? 0);
      const payCap =
        toMinorUnitsInt(payment.amount, payment.currency) - (paymentUsedMinor.get(payment.id) ?? 0);
      const usableMinor = Math.max(0, Math.min(reqMinor, loanCap, payCap));

      if (usableMinor > 0) {
        loanUsedMinor.set(loan.id, (loanUsedMinor.get(loan.id) ?? 0) + usableMinor);
        paymentUsedMinor.set(payment.id, (paymentUsedMinor.get(payment.id) ?? 0) + usableMinor);
      }
    }

    // Track explicit vs FIFO per payment
    const paymentFifoUsed = new Map<string, number>();
    for (const p of payments) paymentFifoUsed.set(p.id, 0);

    // Step 2: Allocate only remaining unallocated payment balances via deterministic FIFO
    let payIdx = 0;
    for (const loan of loans) {
      const currency = loan.currency || "INR";
      const loanOrigMinor = toMinorUnitsInt(loan.amount, currency);
      let loanRemainingMinor = Math.max(0, loanOrigMinor - (loanUsedMinor.get(loan.id) ?? 0));

      while (loanRemainingMinor > 0 && payIdx < payments.length) {
        const pay = payments[payIdx];
        const payOrigMinor = toMinorUnitsInt(pay.amount, pay.currency || currency);
        const payAvailMinor = Math.max(
          0,
          payOrigMinor - (paymentUsedMinor.get(pay.id) ?? 0) - (paymentFifoUsed.get(pay.id) ?? 0)
        );

        if (payAvailMinor <= 0) {
          payIdx++;
          continue;
        }

        const chunkMinor = Math.min(loanRemainingMinor, payAvailMinor);
        loanRemainingMinor -= chunkMinor;
        loanUsedMinor.set(loan.id, (loanUsedMinor.get(loan.id) ?? 0) + chunkMinor);
        paymentFifoUsed.set(pay.id, (paymentFifoUsed.get(pay.id) ?? 0) + chunkMinor);

        if (chunkMinor === payAvailMinor) {
          payIdx++;
        }
      }
    }

    let overdueDirMinor = 0;
    let overdueDirCount = 0;

    for (const loan of loans) {
      const currency = loan.currency || "INR";
      const origMinor = toMinorUnitsInt(loan.amount, currency);
      const allocMinor = loanUsedMinor.get(loan.id) ?? 0;
      const remMinor = Math.max(0, origMinor - allocMinor);
      const isFullySettled = remMinor <= 0;

      let status: TransactionAllocationState["status"] = "pending";
      if (isFullySettled) {
        status = "settled";
      } else if (isTxOverdue(loan, referenceDateStr)) {
        status = "overdue";
        overdueDirMinor += remMinor;
        overdueDirCount++;
      } else if (allocMinor > 0) {
        status = "partial";
      }

      txAllocationMap.set(loan.id, {
        txId: loan.id,
        originalAmount: fromMinorUnitsInt(origMinor, currency),
        allocatedAmount: fromMinorUnitsInt(allocMinor, currency),
        remainingAmount: fromMinorUnitsInt(remMinor, currency),
        isFullySettled,
        status,
      });
    }

    for (const pay of payments) {
      const currency = pay.currency || "INR";
      const origMinor = toMinorUnitsInt(pay.amount, currency);
      const expMinor = paymentUsedMinor.get(pay.id) ?? 0;
      const fifoMinor = paymentFifoUsed.get(pay.id) ?? 0;
      const remMinor = Math.max(0, origMinor - expMinor - fifoMinor);
      paymentAvailabilityMap.set(pay.id, {
        paymentTxId: pay.id,
        originalAmount: fromMinorUnitsInt(origMinor, currency),
        explicitAllocated: fromMinorUnitsInt(expMinor, currency),
        fifoAllocated: fromMinorUnitsInt(fifoMinor, currency),
        unallocatedRemaining: fromMinorUnitsInt(remMinor, currency),
      });
    }

    const dirCurrency = loans[0]?.currency || "INR";
    return {
      overdueAmount: fromMinorUnitsInt(overdueDirMinor, dirCurrency),
      overdueCount: overdueDirCount,
    };
  };

  const rec = resolveDirection("given", "received");
  const pay = resolveDirection("borrowed", "repaid");

  return {
    overdueReceivable: rec.overdueAmount,
    overduePayable: pay.overdueAmount,
    overdueCount: rec.overdueCount + pay.overdueCount,
    txAllocationMap,
    paymentAvailabilityMap,
  };
}

/**
 * Computes individual customer lending & borrowing summary in integer minor units.
 */
export function calculateCustomerSummary(
  transactions: CanonicalTransaction[],
  personId: string,
  allocations: PaymentAllocation[] = [],
  currencyFilter?: string,
  referenceDateStr?: string
): CustomerCalculation {
  const activeTxs = transactions.filter(
    (t) =>
      !t.deleted &&
      t.personId === personId &&
      (!currencyFilter || (t.currency || "INR") === currencyFilter)
  );

  const currency = currencyFilter || activeTxs[0]?.currency || "INR";

  let givenMinor = 0;
  let receivedMinor = 0;
  let borrowedMinor = 0;
  let repaidMinor = 0;

  for (const t of activeTxs) {
    const m = toMinorUnitsInt(t.amount, currency);
    if (t.type === "given") givenMinor += m;
    else if (t.type === "received") receivedMinor += m;
    else if (t.type === "borrowed") borrowedMinor += m;
    else if (t.type === "repaid") repaidMinor += m;
  }

  const outstandingReceivableMinor = Math.max(0, givenMinor - receivedMinor);
  const advanceReceivedMinor = Math.max(0, receivedMinor - givenMinor);

  const outstandingPayableMinor = Math.max(0, borrowedMinor - repaidMinor);
  const advancePaidMinor = Math.max(0, repaidMinor - borrowedMinor);

  // Raw net outstanding (Receivable - Payable)
  const netPositionMinor = outstandingReceivableMinor - outstandingPayableMinor;
  // Adjusted net accounting for recoverable advances
  const adjustedNetPositionMinor =
    outstandingReceivableMinor -
    advanceReceivedMinor -
    (outstandingPayableMinor - advancePaidMinor);

  const { overdueReceivable, overduePayable, overdueCount } =
    calculateCustomerOverdue(activeTxs, allocations, referenceDateStr);

  return {
    personId,
    currency,
    given: fromMinorUnitsInt(givenMinor, currency),
    received: fromMinorUnitsInt(receivedMinor, currency),
    borrowed: fromMinorUnitsInt(borrowedMinor, currency),
    repaid: fromMinorUnitsInt(repaidMinor, currency),
    outstandingReceivable: fromMinorUnitsInt(outstandingReceivableMinor, currency),
    outstandingPayable: fromMinorUnitsInt(outstandingPayableMinor, currency),
    advanceReceived: fromMinorUnitsInt(advanceReceivedMinor, currency),
    advancePaid: fromMinorUnitsInt(advancePaidMinor, currency),
    netPosition: fromMinorUnitsInt(netPositionMinor, currency),
    adjustedNetPosition: fromMinorUnitsInt(adjustedNetPositionMinor, currency),
    overdueReceivable,
    overduePayable,
    overdueCount,
  };
}

/**
 * Calculates global lending/borrowing dashboard summary by aggregating per-customer balances.
 * Note: Archived people remain included in financial totals unless their transactions are deleted or settled.
 */
export function calculateDashboardSummary(
  transactions: CanonicalTransaction[],
  people: Person[] = [],
  allocations: PaymentAllocation[] = [],
  currencyFilter: string = "INR",
  referenceDateStr?: string
): CalculationSummary {
  const activeTxs = transactions.filter(
    (t) =>
      !t.deleted &&
      (t.type === "given" || t.type === "received" || t.type === "borrowed" || t.type === "repaid") &&
      (t.currency || "INR") === currencyFilter
  );

  const txByPerson = new Map<string, CanonicalTransaction[]>();
  for (const t of activeTxs) {
    if (!t.personId) continue;
    const list = txByPerson.get(t.personId) || [];
    list.push(t);
    txByPerson.set(t.personId, list);
  }

  // Build set of non-deleted people (including archived people so obligations are never silently dropped)
  const deletedPersonIds = new Set(people.filter((p) => p.deleted).map((p) => p.id));
  const allPersonIds = new Set<string>();
  for (const p of people) {
    if (!p.deleted) allPersonIds.add(p.id);
  }
  for (const pid of txByPerson.keys()) {
    if (!deletedPersonIds.has(pid)) {
      allPersonIds.add(pid);
    }
  }

  let givenMinor = 0;
  let receivedMinor = 0;
  let borrowedMinor = 0;
  let repaidMinor = 0;
  let totalReceivableMinor = 0;
  let totalPayableMinor = 0;
  let advanceReceivedMinor = 0;
  let advancePaidMinor = 0;
  let overdueReceivableMinor = 0;
  let overduePayableMinor = 0;
  let overdueCount = 0;
  let activeLoansCount = 0;
  let settledLoansCount = 0;

  for (const pid of allPersonIds) {
    const pTxs = txByPerson.get(pid) || [];
    const currency = currencyFilter || pTxs[0]?.currency || "INR";

    let pGivenMinor = 0;
    let pReceivedMinor = 0;
    let pBorrowedMinor = 0;
    let pRepaidMinor = 0;
    for (const t of pTxs) {
      const m = toMinorUnitsInt(t.amount, currency);
      if (t.type === "given") pGivenMinor += m;
      else if (t.type === "received") pReceivedMinor += m;
      else if (t.type === "borrowed") pBorrowedMinor += m;
      else if (t.type === "repaid") pRepaidMinor += m;
    }

    const custRecMinor = Math.max(0, pGivenMinor - pReceivedMinor);
    const custAdvRecMinor = Math.max(0, pReceivedMinor - pGivenMinor);
    const custPayMinor = Math.max(0, pBorrowedMinor - pRepaidMinor);
    const custAdvPayMinor = Math.max(0, pRepaidMinor - pBorrowedMinor);

    const overdue = calculateCustomerOverdue(pTxs, allocations, referenceDateStr);
    for (const state of overdue.txAllocationMap.values()) {
      if (state.isFullySettled) settledLoansCount++;
      else activeLoansCount++;
    }

    givenMinor += pGivenMinor;
    receivedMinor += pReceivedMinor;
    borrowedMinor += pBorrowedMinor;
    repaidMinor += pRepaidMinor;

    totalReceivableMinor += custRecMinor;
    totalPayableMinor += custPayMinor;
    advanceReceivedMinor += custAdvRecMinor;
    advancePaidMinor += custAdvPayMinor;

    overdueReceivableMinor += toMinorUnitsInt(overdue.overdueReceivable, currency);
    overduePayableMinor += toMinorUnitsInt(overdue.overduePayable, currency);
    overdueCount += overdue.overdueCount;
  }

  const netMinor = totalReceivableMinor - totalPayableMinor;
  const adjustedNetMinor =
    totalReceivableMinor -
    advanceReceivedMinor -
    (totalPayableMinor - advancePaidMinor);
  const overdueTotalMinor = overdueReceivableMinor + overduePayableMinor;

  const totalPeopleCount = people.filter((p) => !p.deleted && !p.archived).length;

  return {
    currency: currencyFilter,
    given: fromMinorUnitsInt(givenMinor, currencyFilter),
    received: fromMinorUnitsInt(receivedMinor, currencyFilter),
    borrowed: fromMinorUnitsInt(borrowedMinor, currencyFilter),
    repaid: fromMinorUnitsInt(repaidMinor, currencyFilter),
    totalReceivable: fromMinorUnitsInt(totalReceivableMinor, currencyFilter),
    totalPayable: fromMinorUnitsInt(totalPayableMinor, currencyFilter),
    advanceReceived: fromMinorUnitsInt(advanceReceivedMinor, currencyFilter),
    advancePaid: fromMinorUnitsInt(advancePaidMinor, currencyFilter),
    pendingGiven: fromMinorUnitsInt(totalReceivableMinor, currencyFilter),
    pendingBorrowed: fromMinorUnitsInt(totalPayableMinor, currencyFilter),
    net: fromMinorUnitsInt(netMinor, currencyFilter),
    adjustedNet: fromMinorUnitsInt(adjustedNetMinor, currencyFilter),
    overdueCount,
    overdueAmount: fromMinorUnitsInt(overdueTotalMinor, currencyFilter),
    overdueReceivable: fromMinorUnitsInt(overdueReceivableMinor, currencyFilter),
    overduePayable: fromMinorUnitsInt(overduePayableMinor, currencyFilter),
    activeLoansCount,
    settledLoansCount,
    totalPeopleCount,
  };
}

/**
 * Calculates true Cash Balance & Cashflow Summary across all 6 transaction types.
 * Strictly separates earned income / normal spending from lending principal movements.
 */
export function calculateCashflowSummary(
  openingCash: number,
  transactions: CanonicalTransaction[],
  currencyFilter: string = "INR"
): CashflowSummary {
  let cashMinor = toMinorUnitsInt(openingCash, currencyFilter);
  let normalIncomeMinor = 0;
  let normalExpenseMinor = 0;
  let lendingGivenMinor = 0;
  let lendingReceivedMinor = 0;
  let lendingBorrowedMinor = 0;
  let lendingRepaidMinor = 0;
  let interestIncomeMinor = 0;
  let interestExpenseMinor = 0;

  for (const t of transactions) {
    if (t.deleted) continue;
    if ((t.currency || "INR") !== currencyFilter) continue;
    const m = toMinorUnitsInt(t.amount, currencyFilter);

    switch (t.type) {
      case "income":
        normalIncomeMinor += m;
        cashMinor += m;
        if (t.isInterest || t.interestKind === "interest_income") {
          interestIncomeMinor += m;
        }
        break;
      case "expense":
        normalExpenseMinor += m;
        cashMinor -= m;
        if (t.isInterest || t.interestKind === "interest_expense") {
          interestExpenseMinor += m;
        }
        break;
      case "given":
        lendingGivenMinor += m;
        cashMinor -= m;
        break;
      case "borrowed":
        lendingBorrowedMinor += m;
        cashMinor += m;
        break;
      case "received":
        lendingReceivedMinor += m;
        cashMinor += m;
        break;
      case "repaid":
        lendingRepaidMinor += m;
        cashMinor -= m;
        break;
      case "transfer":
        // Internal transfers between own accounts do not alter net cash or income/expense
        break;
    }
  }

  return {
    currency: currencyFilter,
    openingCash: toMinorUnits(openingCash, currencyFilter),
    normalIncome: fromMinorUnitsInt(normalIncomeMinor, currencyFilter),
    normalExpense: fromMinorUnitsInt(normalExpenseMinor, currencyFilter),
    lendingGiven: fromMinorUnitsInt(lendingGivenMinor, currencyFilter),
    lendingReceived: fromMinorUnitsInt(lendingReceivedMinor, currencyFilter),
    lendingBorrowed: fromMinorUnitsInt(lendingBorrowedMinor, currencyFilter),
    lendingRepaid: fromMinorUnitsInt(lendingRepaidMinor, currencyFilter),
    interestIncome: fromMinorUnitsInt(interestIncomeMinor, currencyFilter),
    interestExpense: fromMinorUnitsInt(interestExpenseMinor, currencyFilter),
    currentCashBalance: fromMinorUnitsInt(cashMinor, currencyFilter),
  };
}

export function reconcileCustomerLedger(
  transactions: CanonicalTransaction[],
  personId: string,
  allocations: PaymentAllocation[] = [],
  currencyFilter?: string
): {
  runningBalance: number;
  entries: Array<{
    date: string;
    txId: string;
    type: string;
    debit: number;
    credit: number;
    balance: number;
    settlementStatus: string;
    notes?: string;
    paymentMethod: string;
  }>;
  totalExcess: number;
} {
  const customerTxs = transactions
    .filter(
      (t) =>
        !t.deleted &&
        t.personId === personId &&
        (!currencyFilter || (t.currency || "INR") === currencyFilter)
    )
    .sort(compareTxDeterministic);

  const currency = currencyFilter || customerTxs[0]?.currency || "INR";
  let runningMinor = 0;

  const entries: Array<{
    date: string;
    txId: string;
    type: string;
    debit: number;
    credit: number;
    balance: number;
    settlementStatus: string;
    notes?: string;
    paymentMethod: string;
  }> = [];

  const { txAllocationMap } = calculateCustomerOverdue(customerTxs, allocations);

  for (const tx of customerTxs) {
    const amtMinor = toMinorUnitsInt(tx.amount, currency);
    let debitMinor = 0;
    let creditMinor = 0;

    if (tx.type === "given") {
      debitMinor = amtMinor;
      runningMinor += amtMinor;
    } else if (tx.type === "received") {
      creditMinor = amtMinor;
      runningMinor -= amtMinor;
    } else if (tx.type === "borrowed") {
      creditMinor = amtMinor;
      runningMinor -= amtMinor;
    } else if (tx.type === "repaid") {
      debitMinor = amtMinor;
      runningMinor += amtMinor;
    }

    const allocInfo = txAllocationMap.get(tx.id);
    const settlementStatus = allocInfo ? allocInfo.status : tx.status || "settled";

    entries.push({
      date: tx.date,
      txId: tx.id,
      type: tx.type,
      debit: fromMinorUnitsInt(debitMinor, currency),
      credit: fromMinorUnitsInt(creditMinor, currency),
      balance: fromMinorUnitsInt(runningMinor, currency),
      settlementStatus,
      notes: tx.notes,
      paymentMethod: tx.paymentMethod,
    });
  }

  const custSummary = calculateCustomerSummary(customerTxs, personId, allocations, currency);
  const totalExcess = toMinorUnits(
    custSummary.advanceReceived + custSummary.advancePaid,
    currency
  );

  return {
    runningBalance: fromMinorUnitsInt(runningMinor, currency),
    entries,
    totalExcess,
  };
}

export function calculateEMISummary(
  transactions: CanonicalTransaction[],
  people: Person[]
): EMISummaryItem[] {
  const personMap = new Map(people.map((p) => [p.id, p]));
  const emiTxs = transactions.filter(
    (t) =>
      !t.deleted &&
      t.personId &&
      (t.category?.toLowerCase() === "emi" || t.recurring) &&
      t.dueDate
  );

  return emiTxs.map((t) => ({
    personId: t.personId!,
    personName: personMap.get(t.personId!)?.name || "Unknown",
    txId: t.id,
    amount: toMinorUnits(t.amount, t.currency),
    dueDate: t.dueDate!,
    category: t.category,
    isOverdue: isTxOverdue(t),
  }));
}

export function calculatePaymentMethodBreakdown(
  transactions: CanonicalTransaction[],
  currencyFilter: string = "INR"
): PaymentMethodBreakdown[] {
  const activeTxs = transactions.filter(
    (t) => !t.deleted && (t.currency || "INR") === currencyFilter
  );
  const map = new Map<
    string,
    { count: number; outflowMinor: number; inflowMinor: number; givenMinor: number; receivedMinor: number }
  >();

  for (const t of activeTxs) {
    const method = t.paymentMethod || "Cash";
    const row = map.get(method) || {
      count: 0,
      outflowMinor: 0,
      inflowMinor: 0,
      givenMinor: 0,
      receivedMinor: 0,
    };
    row.count++;
    const m = toMinorUnitsInt(t.amount, currencyFilter);
    if (t.type === "given" || t.type === "repaid" || t.type === "expense") {
      row.outflowMinor += m;
    }
    if (t.type === "received" || t.type === "borrowed" || t.type === "income") {
      row.inflowMinor += m;
    }
    if (t.type === "given" || t.type === "repaid") {
      row.givenMinor += m;
    }
    if (t.type === "received" || t.type === "borrowed") {
      row.receivedMinor += m;
    }
    map.set(method, row);
  }

  return Array.from(map.entries())
    .map(([method, val]) => ({
      method,
      count: val.count,
      totalOutflow: fromMinorUnitsInt(val.outflowMinor, currencyFilter),
      totalInflow: fromMinorUnitsInt(val.inflowMinor, currencyFilter),
      totalGiven: fromMinorUnitsInt(val.givenMinor, currencyFilter),
      totalReceived: fromMinorUnitsInt(val.receivedMinor, currencyFilter),
    }))
    .sort((a, b) => b.count - a.count);
}

// ============================================================================
// EMI & INTEREST ENGINE (INTEREST-FREE, SIMPLE, REDUCING BALANCE)
// ============================================================================

export interface EMIInstallmentBreakdown {
  installmentNo: number;
  dueDate: string;
  principalComponent: number;
  interestComponent: number;
  installmentAmount: number;
  remainingPrincipal: number;
}

export interface EMIScheduleCalculationResult {
  totalPrincipal: number;
  totalInterest: number;
  totalPayable: number;
  monthlyEMI: number;
  installments: EMIInstallmentBreakdown[];
}

export function calculateEMIAmount(
  principal: number,
  annualInterestRate: number,
  tenureMonths: number,
  method: InterestMethod = "interest_free",
  currency: string = "INR"
): number {
  if (tenureMonths <= 0 || principal <= 0) return 0;
  if (method === "interest_free" || annualInterestRate <= 0) {
    return toMinorUnits(principal / tenureMonths, currency);
  }

  if (method === "reducing") {
    const monthlyRate = annualInterestRate / (12 * 100);
    const compound = Math.pow(1 + monthlyRate, tenureMonths);
    const emi = (principal * monthlyRate * compound) / (compound - 1);
    return toMinorUnits(emi, currency);
  }

  // Simple flat annual interest
  const totalInterest = (principal * annualInterestRate * (tenureMonths / 12)) / 100;
  return toMinorUnits((principal + totalInterest) / tenureMonths, currency);
}

function addMonthsDateOnly(startDateStr: string, monthsToAdd: number): string {
  const start = parseDateOnly(startDateStr) || new Date();
  const targetMonth = start.getMonth() + monthsToAdd;
  const year = start.getFullYear() + Math.floor(targetMonth / 12);
  const month = ((targetMonth % 12) + 12) % 12;
  const maxDay = new Date(year, month + 1, 0).getDate();
  const day = Math.min(start.getDate(), maxDay);
  return toDateOnlyString(new Date(year, month, day));
}

export function generateEMISchedule(
  principal: number,
  annualInterestRate: number,
  tenureMonths: number,
  startDate: string,
  method: InterestMethod = "interest_free",
  currency: string = "INR"
): EMIScheduleCalculationResult {
  const effectiveMethod: InterestMethod = annualInterestRate <= 0 ? "interest_free" : method;
  const emi = calculateEMIAmount(principal, annualInterestRate, tenureMonths, effectiveMethod, currency);
  const emiMinor = toMinorUnitsInt(emi, currency);

  let remainingMinor = toMinorUnitsInt(principal, currency);
  let totalInterestMinor = 0;
  const installments: EMIInstallmentBreakdown[] = [];

  for (let i = 1; i <= tenureMonths; i++) {
    const dueDate = addMonthsDateOnly(startDate, i);
    let interestMinor = 0;
    let principalMinor = 0;

    if (effectiveMethod === "interest_free") {
      principalMinor = i === tenureMonths ? remainingMinor : Math.min(remainingMinor, emiMinor);
    } else if (effectiveMethod === "reducing") {
      const monthlyRate = annualInterestRate / (12 * 100);
      interestMinor = Math.round(remainingMinor * monthlyRate);
      principalMinor =
        i === tenureMonths
          ? remainingMinor
          : Math.max(0, Math.min(remainingMinor, emiMinor - interestMinor));
    } else {
      // Simple interest
      const totalSimpleInterestMinor = Math.round(
        (toMinorUnitsInt(principal, currency) * annualInterestRate * (tenureMonths / 12)) / 100
      );
      const baseMonthlyInterestMinor = Math.floor(totalSimpleInterestMinor / tenureMonths);
      interestMinor =
        i === tenureMonths
          ? totalSimpleInterestMinor - baseMonthlyInterestMinor * (tenureMonths - 1)
          : baseMonthlyInterestMinor;
      principalMinor =
        i === tenureMonths
          ? remainingMinor
          : Math.max(0, Math.min(remainingMinor, emiMinor - interestMinor));
    }

    remainingMinor = Math.max(0, remainingMinor - principalMinor);
    totalInterestMinor += interestMinor;

    installments.push({
      installmentNo: i,
      dueDate,
      principalComponent: fromMinorUnitsInt(principalMinor, currency),
      interestComponent: fromMinorUnitsInt(interestMinor, currency),
      installmentAmount: fromMinorUnitsInt(principalMinor + interestMinor, currency),
      remainingPrincipal: fromMinorUnitsInt(remainingMinor, currency),
    });
  }

  const principalMinorTotal = toMinorUnitsInt(principal, currency);
  return {
    totalPrincipal: fromMinorUnitsInt(principalMinorTotal, currency),
    totalInterest: fromMinorUnitsInt(totalInterestMinor, currency),
    totalPayable: fromMinorUnitsInt(principalMinorTotal + totalInterestMinor, currency),
    monthlyEMI: emi,
    installments,
  };
}

export function trackInstallments(
  schedule: {
    totalInstallments: number;
    installmentAmount: number;
    startDate: string;
    currency?: string;
  },
  payments: Array<{ deleted?: boolean; type: string; amount: number }>,
  referenceDateStr?: string
): {
  paidAmount: number;
  paidInstallments: number;
  remainingInstallments: number;
  remainingAmount: number;
  overdueInstallments: number;
  status: "active" | "completed" | "defaulted";
} {
  const currency = schedule.currency || "INR";
  const activePayments = payments.filter(
    (p) => !p.deleted && (p.type === "received" || p.type === "repaid")
  );
  const totalPaidMinor = activePayments.reduce(
    (sum, p) => sum + toMinorUnitsInt(p.amount, currency),
    0
  );
  const instMinor = Math.max(1, toMinorUnitsInt(schedule.installmentAmount, currency));
  const fullPaid = Math.min(schedule.totalInstallments, Math.floor(totalPaidMinor / instMinor));

  const totalPayableMinor = schedule.totalInstallments * instMinor;
  const remainingMinor = Math.max(0, totalPayableMinor - totalPaidMinor);
  const remainingInstallments = schedule.totalInstallments - fullPaid;

  const refDate = referenceDateStr ? parseDateOnly(referenceDateStr) : new Date();
  const today = refDate || new Date();
  today.setHours(0, 0, 0, 0);

  let dueSoFar = 0;
  for (let i = 1; i <= schedule.totalInstallments; i++) {
    const dueStr = addMonthsDateOnly(schedule.startDate, i);
    const dueD = parseDateOnly(dueStr);
    if (dueD && dueD.getTime() <= today.getTime()) {
      dueSoFar++;
    }
  }

  const overdueInstallments = Math.max(0, dueSoFar - fullPaid);
  let status: "active" | "completed" | "defaulted" = "active";
  if (remainingMinor <= 0) status = "completed";
  else if (overdueInstallments >= 3) status = "defaulted";

  return {
    paidAmount: fromMinorUnitsInt(totalPaidMinor, currency),
    paidInstallments: fullPaid,
    remainingInstallments,
    remainingAmount: fromMinorUnitsInt(remainingMinor, currency),
    overdueInstallments,
    status,
  };
}

// ============================================================================
// RECURRING TRANSACTION GENERATOR (IDEMPOTENT OCCURRENCE IDS)
// ============================================================================

export function advanceRecurrenceDate(dateStr: string, interval: RecurringInterval): string {
  const d = parseDateOnly(dateStr) || new Date();
  switch (interval) {
    case "daily":
      d.setDate(d.getDate() + 1);
      return toDateOnlyString(d);
    case "weekly":
      d.setDate(d.getDate() + 7);
      return toDateOnlyString(d);
    case "monthly":
      return addMonthsDateOnly(dateStr, 1);
    case "quarterly":
      return addMonthsDateOnly(dateStr, 3);
    case "yearly":
      return addMonthsDateOnly(dateStr, 12);
  }
}

export function previewUpcomingRecurrences(
  startDateStr: string,
  interval: RecurringInterval,
  count: number = 4
): string[] {
  const dates: string[] = [];
  let cursor = startDateStr;
  for (let i = 0; i < count; i++) {
    cursor = advanceRecurrenceDate(cursor, interval);
    dates.push(cursor);
  }
  return dates;
}

export function generateDueRecurringOccurrences(
  definitions: RecurringDefinition[],
  existingTransactions: CanonicalTransaction[],
  asOfDateStr: string = toDateOnlyString(new Date()),
  workspaceId: string
): {
  generated: CanonicalTransaction[];
  updatedDefinitions: Array<{ id: string; nextDate: string }>;
} {
  const existingOccurrenceIds = new Set(
    existingTransactions
      .filter((t) => t.occurrenceId)
      .map((t) => t.occurrenceId!)
  );

  const generated: CanonicalTransaction[] = [];
  const updatedDefinitions: Array<{ id: string; nextDate: string }> = [];

  for (const def of definitions) {
    if (def.deleted || def.paused || !def.autoCreate) continue;
    let cursorDate = def.nextDate;
    let safety = 0;

    while (cursorDate <= asOfDateStr && safety < 24) {
      safety++;
      const occurrenceId = `rec_${def.id}_${cursorDate}`;
      if (!existingOccurrenceIds.has(occurrenceId)) {
        existingOccurrenceIds.add(occurrenceId);
        const now = new Date().toISOString();
        generated.push({
          id: `${def.id.slice(0, 8)}-${cursorDate.replace(/-/g, "")}-${safety}`,
          workspaceId,
          userId: def.userId,
          personId: def.personId,
          type: def.txType,
          amount: def.amount,
          amountMinor: def.amountMinor,
          currency: def.currency,
          date: cursorDate,
          name: def.name,
          category: def.category,
          paymentMethod: def.paymentMethod,
          notes: def.notes || `${def.name} (${def.cadence})`,
          tags: ["recurring-instance"],
          priority: "normal",
          status: def.txType === "income" || def.txType === "expense" ? "settled" : "pending",
          source: "recurring",
          recurring: false,
          recurringDefinitionId: def.id,
          occurrenceId,
          deleted: false,
          version: 1,
          createdAt: now,
          updatedAt: now,
        });
      }
      cursorDate = advanceRecurrenceDate(cursorDate, def.cadence);
    }

    if (cursorDate !== def.nextDate) {
      updatedDefinitions.push({ id: def.id, nextDate: cursorDate });
    }
  }

  return { generated, updatedDefinitions };
}
