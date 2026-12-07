import type {
  Workspace,
  Person,
  CanonicalTransaction,
  PaymentAllocation,
  BudgetRecord,
  GoalRecord,
  RecurringDefinition,
  CalculationSummary,
  CashflowSummary,
} from "@/lib/types";
import {
  buildDashboardData,
  type DashboardData,
  type DashboardTransaction,
} from "@/lib/finance";
import {
  calculateDashboardSummary,
  calculateCashflowSummary,
} from "@/engine/calculationEngine";
import { fromMinorUnitsInt } from "@/lib/money";

/**
 * Converts local reactive Dexie workspace records into Astra Ledger's DashboardData shape,
 * while computing exact lending summaries & cashflow balances without mixing loan principals
 * into earned income or normal spending.
 */
export function buildReactiveDashboardState(input: {
  workspace: Workspace | undefined;
  people: Person[];
  transactions: CanonicalTransaction[];
  allocations: PaymentAllocation[];
  budgets: BudgetRecord[];
  goals: GoalRecord[];
  recurringDefinitions: RecurringDefinition[];
  isDemoMode: boolean;
  currency: string;
}): {
  dashboardData: DashboardData;
  lendingSummary: CalculationSummary;
  cashflowSummary: CashflowSummary;
} {
  const curr = input.currency || input.workspace?.defaultCurrency || "INR";
  const openingCash = fromMinorUnitsInt(input.workspace?.openingCashMinor || 0, curr);
  const activeTxs = input.transactions.filter((t) => !t.deleted);

  const lendingSummary = calculateDashboardSummary(
    activeTxs,
    input.people,
    input.allocations,
    curr
  );

  const cashflowSummary = calculateCashflowSummary(openingCash, activeTxs, curr);

  // Build accounts list with true current cash balance (never inflating cash with unpaid receivables!)
  const accounts = [
    {
      id: "manual-cash",
      name: "Cash & Liquid",
      subtype: "Cash",
      mask: "0000",
      balanceCurrent: cashflowSummary.currentCashBalance,
      balanceAvailable: cashflowSummary.currentCashBalance,
    },
  ];

  // Map ONLY normal income & expense transactions into Astra's Overview/Trends/Budgets/Audit metrics
  // so loan principals (given/borrowed/received/repaid) never distort income/expense/budget totals!
  const normalFinanceTxs: DashboardTransaction[] = activeTxs
    .filter((t) => t.type === "income" || t.type === "expense")
    .map((t) => ({
      id: t.id,
      name: t.name || t.notes || t.category,
      merchantName: t.merchantName,
      amount: t.type === "income" ? -Math.abs(t.amount) : Math.abs(t.amount),
      date: t.date,
      primaryCategory: t.category,
      detailedCategory: t.detailedCategory,
      pending: Boolean(t.pending),
      source: t.source === "plaid" ? "plaid" : t.source === "sample" ? "sample" : "manual",
    }));

  const storedBudgets = input.budgets
    .filter((b) => !b.deleted)
    .map((b) => ({
      id: b.id,
      category: b.category,
      monthlyLimit: b.monthlyLimit,
      accent: b.accent,
    }));

  const storedGoals = input.goals
    .filter((g) => !g.deleted)
    .map((g) => ({
      id: g.id,
      name: g.name,
      targetAmount: g.targetAmount,
      currentAmount: g.currentAmount,
      targetDate: g.targetDate,
      category: g.category,
    }));

  const storedRecurring = input.recurringDefinitions
    .filter((r) => !r.deleted && !r.paused && r.txType === "expense")
    .map((r) => ({
      id: r.id,
      name: r.name,
      amount: r.amount,
      cadence: (r.cadence === "quarterly" || r.cadence === "yearly" ? r.cadence : "monthly") as
        | "monthly"
        | "quarterly"
        | "yearly",
      nextDate: r.nextDate,
      category: r.category,
      essential: r.essential,
    }));

  const dashboardData = buildDashboardData({
    mode: input.isDemoMode ? "sample" : "live",
    accounts,
    transactions: normalFinanceTxs,
    budgets: storedBudgets,
    goals: storedGoals,
    recurringItems: storedRecurring,
    manualEntryCount: activeTxs.length,
    ledgerHints: {
      demoMode: input.isDemoMode,
      openingBalance: openingCash,
    },
  });

  dashboardData.quickAddExamples = [
    "Gave Rahul 5000 today",
    "Borrowed 20000 from Mohan",
    "Received 3000 from Rahul via UPI",
    "Spent 420 on Coffee today",
    "Received 85000 salary today",
  ];

  return {
    dashboardData,
    lendingSummary,
    cashflowSummary,
  };
}
