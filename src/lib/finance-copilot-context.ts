import { z } from "zod";
import type { DashboardData } from "@/lib/finance";

export const copilotCounterpartySchema = z.object({
  id: z.string().max(100),
  name: z.string().max(120),
  receivableRemaining: z.number(),
  payableRemaining: z.number(),
  netBalance: z.number(),
  overdueCount: z.number().int().min(0),
  archived: z.boolean().optional(),
});

export const copilotTransactionSchema = z.object({
  date: z.string().max(32),
  dueDate: z.string().max(32).optional(),
  name: z.string().max(160),
  amount: z.number(),
  canonicalType: z.enum(["income", "expense", "given", "borrowed", "received", "repaid", "transfer"]),
  category: z.string().max(80),
  personName: z.string().max(120).optional(),
  paymentMethod: z.string().max(60).optional(),
  status: z.string().max(32).optional(),
});

export const copilotSnapshotSchema = z.object({
  mode: z.enum(["sample", "live"]).default("live"),
  currency: z.string().max(10).default("INR"),
  totals: z.object({
    balance: z.number(),
    income: z.number(),
    spent: z.number(),
    net: z.number(),
  }),
  healthScore: z.number(),
  planner: z.object({
    monthlyBurn: z.number(),
    runwayMonths: z.number(),
    averageMonthlySpend: z.number(),
    averageMonthlyIncome: z.number(),
    savingsRate: z.number(),
  }),
  lendingSummary: z.object({
    totalReceivableRemaining: z.number(),
    totalPayableRemaining: z.number(),
    netLendingPosition: z.number(),
    overdueCount: z.number(),
    upcomingDueCount: z.number(),
    customersCount: z.number(),
  }),
  counterparties: z.array(copilotCounterpartySchema).max(200).default([]),
  budgets: z
    .array(
      z.object({
        category: z.string().max(80),
        monthlyLimit: z.number(),
        spent: z.number(),
        remaining: z.number(),
        utilization: z.number(),
        status: z.string().max(30),
      })
    )
    .max(50)
    .default([]),
  goals: z
    .array(
      z.object({
        name: z.string().max(120),
        targetAmount: z.number(),
        currentAmount: z.number(),
        targetDate: z.string().max(32),
        progress: z.number(),
      })
    )
    .max(50)
    .default([]),
  recurring: z
    .array(
      z.object({
        name: z.string().max(120),
        amount: z.number(),
        cadence: z.string().max(30),
        nextDate: z.string().max(32),
        essential: z.boolean(),
        monthlyEquivalent: z.number(),
      })
    )
    .max(60)
    .default([]),
  transactions: z.array(copilotTransactionSchema).max(300).default([]),
  alerts: z.array(z.string().max(240)).max(20).default([]),
});

export type CopilotWorkspaceSnapshot = z.infer<typeof copilotSnapshotSchema>;

const EMPTY_SNAPSHOT: CopilotWorkspaceSnapshot = {
  mode: "live",
  currency: "INR",
  totals: { balance: 0, income: 0, spent: 0, net: 0 },
  healthScore: 100,
  planner: {
    monthlyBurn: 0,
    runwayMonths: 0,
    averageMonthlySpend: 0,
    averageMonthlyIncome: 0,
    savingsRate: 0,
  },
  lendingSummary: {
    totalReceivableRemaining: 0,
    totalPayableRemaining: 0,
    netLendingPosition: 0,
    overdueCount: 0,
    upcomingDueCount: 0,
    customersCount: 0,
  },
  counterparties: [],
  budgets: [],
  goals: [],
  recurring: [],
  transactions: [],
  alerts: [],
};

export function parseCopilotSnapshot(raw: unknown): CopilotWorkspaceSnapshot {
  if (!raw || typeof raw !== "object") return EMPTY_SNAPSHOT;
  const parsed = copilotSnapshotSchema.safeParse(raw);
  return parsed.success ? parsed.data : EMPTY_SNAPSHOT;
}

/**
 * Redact anything sensitive while passing structured metrics & counterparties.
 */
export function getFinanceCopilotContextJson(rawSnapshot?: unknown): {
  json: string;
  snapshot: CopilotWorkspaceSnapshot;
} {
  const snapshot = parseCopilotSnapshot(rawSnapshot);
  return {
    json: JSON.stringify(snapshot, null, 2),
    snapshot,
  };
}

export type CopilotSlimDashboard = DashboardData;
