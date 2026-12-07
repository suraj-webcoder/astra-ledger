import type { CopilotWorkspaceSnapshot } from "@/lib/finance-copilot-context";

function inDateRange(isoDate: string, from: string, to: string): boolean {
  return isoDate >= from && isoDate <= to;
}

function monthBounds(ym: string): { from: string; to: string } {
  const m = /^(\d{4})-(\d{2})$/.exec(ym.trim());
  if (!m) {
    throw new Error(`Invalid YYYY-MM month: "${ym}"`);
  }
  const y = Number(m[1]);
  const mo = Number(m[2]);
  if (mo < 1 || mo > 12) {
    throw new Error(`Invalid month in "${ym}"`);
  }
  const lastDay = new Date(Date.UTC(y, mo, 0)).getUTCDate();
  return {
    from: `${y}-${String(mo).padStart(2, "0")}-01`,
    to: `${y}-${String(mo).padStart(2, "0")}-${String(lastDay).padStart(2, "0")}`,
  };
}

/** OpenAI-compatible tool definitions (strictly read-only). */
export const FINANCE_TOOLS = [
  {
    type: "function" as const,
    function: {
      name: "spending_by_category",
      description:
        "Sum personal expenses (outflows) by category between two inclusive dates YYYY-MM-DD.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string", description: "Start date YYYY-MM-DD" },
          to: { type: "string", description: "End date YYYY-MM-DD" },
        },
        required: ["from", "to"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "income_by_category",
      description: "Sum personal income by category between two dates YYYY-MM-DD.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string" },
          to: { type: "string" },
        },
        required: ["from", "to"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "period_totals",
      description: "Total personal spending, personal income, and lending cash flows in a date range.",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string" },
          to: { type: "string" },
        },
        required: ["from", "to"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "list_transactions",
      description:
        "List transactions with optional filters (from, to, category, direction/type, search, personName, limit).",
      parameters: {
        type: "object",
        properties: {
          from: { type: "string" },
          to: { type: "string" },
          category: { type: "string" },
          direction: {
            type: "string",
            enum: ["expense", "income", "given", "borrowed", "received", "repaid", "all"],
          },
          search: { type: "string" },
          limit: { type: "integer" },
        },
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "runway_planner_snapshot",
      description: "Current cash liquidity, burn rate, runway, health score, and top alerts.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "goals_and_budgets_snapshot",
      description: "Savings goals progress, envelope budget utilization, and recurring commitments.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "compare_month_totals",
      description: "Compare spending, income, and net between two months (YYYY-MM).",
      parameters: {
        type: "object",
        properties: {
          month_a: { type: "string" },
          month_b: { type: "string" },
        },
        required: ["month_a", "month_b"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "lending_summary",
      description: "Summary of total receivables (money others owe me), payables (money I owe), net lending position, and overdue count.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "who_owes_me",
      description: "List people with active remaining receivable balances owed to the user.",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "whom_i_owe",
      description: "List people the user currently owes money to (payable remaining > 0).",
      parameters: { type: "object", properties: {} },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "person_ledger_lookup",
      description: "Look up balance and recent lending transactions for a specific counterparty name.",
      parameters: {
        type: "object",
        properties: {
          name: { type: "string", description: "Person name (partial or full)" },
        },
        required: ["name"],
      },
    },
  },
  {
    type: "function" as const,
    function: {
      name: "overdue_and_upcoming_dues",
      description: "List overdue or upcoming lending due dates and counterparty exposure.",
      parameters: { type: "object", properties: {} },
    },
  },
];

export async function executeFinanceToolCall(
  name: string,
  args: Record<string, unknown>,
  snapshot: CopilotWorkspaceSnapshot
): Promise<string> {
  try {
    switch (name) {
      case "spending_by_category": {
        const from = String(args.from ?? "1900-01-01");
        const to = String(args.to ?? "2999-12-31");
        const byCat: Record<string, number> = {};
        let total = 0;
        for (const t of snapshot.transactions) {
          if (t.canonicalType === "expense" && inDateRange(t.date, from, to)) {
            const amt = Math.abs(t.amount);
            byCat[t.category] = (byCat[t.category] || 0) + amt;
            total += amt;
          }
        }
        const sorted = Object.entries(byCat)
          .sort((a, b) => b[1] - a[1])
          .map(([category, amount]) => ({ category, amount }));
        return JSON.stringify({ from, to, totalSpending: total, categories: sorted });
      }

      case "income_by_category": {
        const from = String(args.from ?? "1900-01-01");
        const to = String(args.to ?? "2999-12-31");
        const byCat: Record<string, number> = {};
        let total = 0;
        for (const t of snapshot.transactions) {
          if (t.canonicalType === "income" && inDateRange(t.date, from, to)) {
            const amt = Math.abs(t.amount);
            byCat[t.category] = (byCat[t.category] || 0) + amt;
            total += amt;
          }
        }
        const sorted = Object.entries(byCat)
          .sort((a, b) => b[1] - a[1])
          .map(([category, amount]) => ({ category, amount }));
        return JSON.stringify({ from, to, totalIncome: total, categories: sorted });
      }

      case "period_totals": {
        const from = String(args.from ?? "1900-01-01");
        const to = String(args.to ?? "2999-12-31");
        let spending = 0;
        let income = 0;
        let given = 0;
        let borrowed = 0;
        let received = 0;
        let repaid = 0;
        let count = 0;
        for (const t of snapshot.transactions) {
          if (!inDateRange(t.date, from, to)) continue;
          count++;
          const amt = Math.abs(t.amount);
          if (t.canonicalType === "expense") spending += amt;
          else if (t.canonicalType === "income") income += amt;
          else if (t.canonicalType === "given") given += amt;
          else if (t.canonicalType === "borrowed") borrowed += amt;
          else if (t.canonicalType === "received") received += amt;
          else if (t.canonicalType === "repaid") repaid += amt;
        }
        return JSON.stringify({
          from,
          to,
          transactionCount: count,
          personalSpending: spending,
          personalIncome: income,
          netOperating: income - spending,
          lendingFlows: { given, received, borrowed, repaid },
        });
      }

      case "list_transactions": {
        const from = args.from ? String(args.from) : "1900-01-01";
        const to = args.to ? String(args.to) : "2999-12-31";
        const direction = String(args.direction ?? "all");
        const cat = args.category ? String(args.category).toUpperCase() : undefined;
        const search = args.search ? String(args.search).trim().toLowerCase() : undefined;
        const limit = Math.min(80, Math.max(1, Number(args.limit) || 40));

        const filtered = snapshot.transactions.filter((t) => {
          if (!inDateRange(t.date, from, to)) return false;
          if (direction !== "all" && t.canonicalType !== direction) return false;
          if (cat && t.category.toUpperCase() !== cat) return false;
          if (search) {
            const hay = `${t.name} ${t.category} ${t.personName || ""}`.toLowerCase();
            if (!hay.includes(search)) return false;
          }
          return true;
        });

        return JSON.stringify({
          count: Math.min(limit, filtered.length),
          transactions: filtered.slice(0, limit),
        });
      }

      case "runway_planner_snapshot": {
        return JSON.stringify({
          currency: snapshot.currency,
          totals: snapshot.totals,
          healthScore: snapshot.healthScore,
          planner: snapshot.planner,
          alerts: snapshot.alerts,
        });
      }

      case "goals_and_budgets_snapshot": {
        return JSON.stringify({
          goals: snapshot.goals,
          budgets: snapshot.budgets,
          recurring: snapshot.recurring,
        });
      }

      case "compare_month_totals": {
        const ma = String(args.month_a ?? "");
        const mb = String(args.month_b ?? "");
        const ba = monthBounds(ma);
        const bb = monthBounds(mb);
        const fold = (from: string, to: string) => {
          let spend = 0;
          let income = 0;
          let txCount = 0;
          for (const t of snapshot.transactions) {
            if (!inDateRange(t.date, from, to)) continue;
            txCount++;
            if (t.canonicalType === "expense") spend += Math.abs(t.amount);
            else if (t.canonicalType === "income") income += Math.abs(t.amount);
          }
          return { spend, income, net: income - spend, txCount };
        };
        return JSON.stringify({
          month_a: { label: ma, ...fold(ba.from, ba.to) },
          month_b: { label: mb, ...fold(bb.from, bb.to) },
        });
      }

      case "lending_summary": {
        return JSON.stringify({
          currency: snapshot.currency,
          ...snapshot.lendingSummary,
        });
      }

      case "who_owes_me": {
        const list = snapshot.counterparties
          .filter((c) => c.receivableRemaining > 0)
          .sort((a, b) => b.receivableRemaining - a.receivableRemaining);
        return JSON.stringify({
          totalReceivableRemaining: snapshot.lendingSummary.totalReceivableRemaining,
          peopleWhoOweMe: list,
        });
      }

      case "whom_i_owe": {
        const list = snapshot.counterparties
          .filter((c) => c.payableRemaining > 0)
          .sort((a, b) => b.payableRemaining - a.payableRemaining);
        return JSON.stringify({
          totalPayableRemaining: snapshot.lendingSummary.totalPayableRemaining,
          peopleIOwe: list,
        });
      }

      case "person_ledger_lookup": {
        const q = String(args.name ?? "").trim().toLowerCase();
        const matches = snapshot.counterparties.filter((c) =>
          c.name.toLowerCase().includes(q)
        );
        const txs = snapshot.transactions.filter(
          (t) => t.personName && t.personName.toLowerCase().includes(q)
        );
        return JSON.stringify({
          query: args.name,
          matchingCounterparties: matches,
          recentTransactions: txs.slice(0, 30),
        });
      }

      case "overdue_and_upcoming_dues": {
        const today = new Date().toISOString().slice(0, 10);
        const lendingWithDue = snapshot.transactions.filter(
          (t) =>
            (t.canonicalType === "given" || t.canonicalType === "borrowed") &&
            Boolean(t.dueDate)
        );
        const overdueTxs = lendingWithDue.filter((t) => (t.dueDate || "") < today);
        const upcomingTxs = lendingWithDue.filter((t) => (t.dueDate || "") >= today);
        return JSON.stringify({
          overdueCounterparties: snapshot.counterparties.filter((c) => c.overdueCount > 0),
          overdueTransactions: overdueTxs.slice(0, 25),
          upcomingDueTransactions: upcomingTxs.slice(0, 25),
        });
      }

      default:
        return JSON.stringify({ error: `Unknown tool: ${name}` });
    }
  } catch (err) {
    return JSON.stringify({
      error: true,
      message: err instanceof Error ? err.message : "Tool execution failed",
    });
  }
}
