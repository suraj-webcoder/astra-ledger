"use client";

import { useMemo, useState } from "react";
import CountUp from "react-countup";
import { motion, AnimatePresence } from "framer-motion";
import {
  ArrowDownLeft,
  ArrowUpRight,
  Scale,
  AlertTriangle,
  ChevronDown,
  Users,
  Clock,
  CheckCircle2,
  Send,
} from "lucide-react";
import { useWorkspace } from "@/components/workspace-provider";
import { calculateCustomerSummary, calculateCustomerOverdue } from "@/engine/calculationEngine";
import { formatCurrency, formatDate, daysUntilDue } from "@/lib/money";
import type { Person, CanonicalTransaction } from "@/lib/types";

interface LendingOverviewSectionProps {
  onOpenPerson: (person: Person) => void;
  onNavigateToPeople: () => void;
  onNavigateToReminders: () => void;
  onQuickAddLending: (type: "given" | "borrowed" | "received" | "repaid") => void;
}

export function LendingOverviewSection({
  onOpenPerson,
  onNavigateToPeople,
  onNavigateToReminders,
  onQuickAddLending,
}: LendingOverviewSectionProps) {
  const { people, activeTransactions, allocations, lendingSummary, preferences } = useWorkspace();
  const [expanded, setExpanded] = useState(false);

  const curr = preferences.currency || "INR";
  const fmt = (val: number) => formatCurrency(val, curr, preferences.indianNumberFormat);

  const personMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const lendingTxs = useMemo(
    () =>
      activeTransactions
        .filter(
          (t) =>
            t.type === "given" ||
            t.type === "borrowed" ||
            t.type === "received" ||
            t.type === "repaid"
        )
        .sort((a, b) => b.date.localeCompare(a.date)),
    [activeTransactions]
  );

  // Per-person top receivables & payables (including archived people per requirement)
  const personBalances = useMemo(() => {
    if (!expanded) return [];
    const byPerson = new Map<string, CanonicalTransaction[]>();
    for (const t of lendingTxs) { if (!t.personId) continue; const list = byPerson.get(t.personId) || []; list.push(t); byPerson.set(t.personId, list); }
    const activePeopleAll = people.filter((p) => !p.deleted);
    return activePeopleAll.map((p) => {
      const pTxs = byPerson.get(p.id) || [];
      const calc = calculateCustomerSummary(pTxs, p.id, allocations, curr);
      return { person: p, calc };
    });
  }, [expanded, people, lendingTxs, allocations, curr]);

  const topReceivables = useMemo(
    () =>
      personBalances
        .filter((b) => b.calc.outstandingReceivable > 0)
        .sort((a, b) => b.calc.outstandingReceivable - a.calc.outstandingReceivable)
        .slice(0, 4),
    [personBalances]
  );

  const topPayables = useMemo(
    () =>
      personBalances
        .filter((b) => b.calc.outstandingPayable > 0)
        .sort((a, b) => b.calc.outstandingPayable - a.calc.outstandingPayable)
        .slice(0, 4),
    [personBalances]
  );

  // Upcoming & Overdue dues
  const dueItems = useMemo(() => {
    if (!expanded) return [];
    const byPerson = new Map<string, CanonicalTransaction[]>();
    for (const t of lendingTxs) {
      if (!t.personId) continue;
      const list = byPerson.get(t.personId) || [];
      list.push(t);
      byPerson.set(t.personId, list);
    }

    const items: Array<{
      tx: CanonicalTransaction;
      person: Person;
      remaining: number;
      daysLeft: number;
    }> = [];

    for (const [pid, pTxs] of byPerson.entries()) {
      const person = personMap.get(pid);
      if (!person || person.deleted) continue;
      const { txAllocationMap } = calculateCustomerOverdue(pTxs, allocations);
      for (const tx of pTxs) {
        if (!tx.dueDate) continue;
        const state = txAllocationMap.get(tx.id);
        if (!state || state.isFullySettled) continue;
        const d = daysUntilDue(tx.dueDate);
        if (d !== null && d <= 14) {
          items.push({ tx, person, remaining: state.remainingAmount, daysLeft: d });
        }
      }
    }
    return items.sort((a, b) => a.daysLeft - b.daysLeft).slice(0, 5);
  }, [expanded, lendingTxs, personMap, allocations]);

  // Monthly lending vs repayment last 4 months
  const monthlyLending = useMemo(() => {
    if (!expanded) return [];
    const now = new Date();
    return Array.from({ length: 4 }, (_, idx) => {
      const dt = new Date(now.getFullYear(), now.getMonth() - (3 - idx), 1);
      const ym = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
      const label = dt.toLocaleDateString("en-IN", { month: "short" });
      let lent = 0;
      let repaid = 0;
      for (const t of lendingTxs) {
        if (!t.date.startsWith(ym)) continue;
        if (t.type === "given" || t.type === "borrowed") lent += t.amount;
        else if (t.type === "received" || t.type === "repaid") repaid += t.amount;
      }
      return { label, lent, repaid };
    });
  }, [expanded, lendingTxs]);

  return (
    <section className="space-y-5 pt-2 font-hand">
      {/* Header matching Overview */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Users className="h-6 w-6 text-[var(--color-primary)]" />
          <div>
            <h3 className="text-2xl font-black tracking-tight text-[var(--foreground)] font-display">
              Personal Lending &amp; Borrowing
            </h3>
            <p className="text-xs text-[var(--muted)] font-mono">
              Counterparty balances isolated from earned income &amp; liquid cash
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => onQuickAddLending("given")}
            className="doodle-btn px-3 py-1.5 text-xs bg-[var(--surface)]"
          >
            + Give
          </button>
          <button
            type="button"
            onClick={() => onQuickAddLending("received")}
            className="doodle-btn px-3 py-1.5 text-xs bg-[var(--surface)]"
          >
            + Receive
          </button>
          <button
            type="button"
            onClick={() => onQuickAddLending("borrowed")}
            className="doodle-btn px-3 py-1.5 text-xs bg-[var(--surface)]"
          >
            + Borrow
          </button>
          <button
            type="button"
            onClick={onNavigateToPeople}
            className="doodle-btn doodle-btn-primary px-3 py-1.5 text-xs"
          >
            People Directory →
          </button>
        </div>
      </div>

      {/* 4 Primary Lending Cards */}
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
        <div
          className="doodle-card p-5 flex flex-col justify-between"
          style={{ borderRadius: "18px 14px 20px 16px / 16px 20px 14px 18px" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold font-display text-[var(--foreground)]">
              Money I Will Receive
            </span>
            <ArrowDownLeft className="h-4 w-4 text-[var(--color-success)]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-black text-[var(--color-success)] tabular-nums">
            <CountUp end={lendingSummary.totalReceivable} duration={0.8} formattingFn={fmt} />
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {lendingSummary.advanceReceived > 0
              ? `Includes ${fmt(lendingSummary.advanceReceived)} advance credit`
              : "Unpaid lent principal"}
          </p>
        </div>

        <div
          className="doodle-card p-5 flex flex-col justify-between"
          style={{ borderRadius: "16px 20px 14px 18px / 18px 14px 20px 16px" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold font-display text-[var(--foreground)]">
              Money I Need to Pay
            </span>
            <ArrowUpRight className="h-4 w-4 text-[var(--color-warning)]" />
          </div>
          <p className="mt-2 font-mono text-2xl font-black text-[var(--color-warning)] tabular-nums">
            <CountUp end={lendingSummary.totalPayable} duration={0.8} formattingFn={fmt} />
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {lendingSummary.advancePaid > 0
              ? `Includes ${fmt(lendingSummary.advancePaid)} advance paid`
              : "Remaining borrowed principal"}
          </p>
        </div>

        <div
          className="doodle-card p-5 flex flex-col justify-between"
          style={{ borderRadius: "20px 14px 16px 18px / 14px 18px 16px 20px" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold font-display text-[var(--foreground)]">
              Net Outstanding
            </span>
            <Scale className="h-4 w-4 text-[var(--color-primary)]" />
          </div>
          <p
            className={`mt-2 font-mono text-2xl font-black tabular-nums ${
              lendingSummary.net >= 0
                ? "text-[var(--color-success)]"
                : "text-[var(--color-danger)]"
            }`}
          >
            <CountUp end={lendingSummary.net} duration={0.8} formattingFn={fmt} />
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {lendingSummary.net >= 0 ? "Net receivable position" : "Net payable position"}
          </p>
        </div>

        <div
          onClick={onNavigateToReminders}
          className="doodle-card p-5 flex flex-col justify-between cursor-pointer"
          style={{ borderRadius: "14px 18px 20px 16px / 20px 16px 14px 18px" }}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-bold font-display text-[var(--foreground)]">
              Overdue Payments
            </span>
            <AlertTriangle
              className={`h-4 w-4 ${
                lendingSummary.overdueCount > 0
                  ? "text-[var(--color-danger)]"
                  : "text-[var(--muted)]"
              }`}
            />
          </div>
          <p
            className={`mt-2 font-mono text-2xl font-black tabular-nums ${
              lendingSummary.overdueCount > 0
                ? "text-[var(--color-danger)]"
                : "text-[var(--foreground)]"
            }`}
          >
            <CountUp end={lendingSummary.overdueAmount} duration={0.8} formattingFn={fmt} />
          </p>
          <p className="mt-1 text-xs text-[var(--muted)]">
            {lendingSummary.overdueCount} overdue loan{lendingSummary.overdueCount === 1 ? "" : "s"} · Open Reminders →
          </p>
        </div>
      </div>

      {/* Progressive Disclosure Toggle */}
      <div className="flex justify-center">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="doodle-btn flex items-center gap-2 text-xs px-4 py-1.5 bg-[var(--surface-2)]"
        >
          <span>{expanded ? "Hide Detailed Lending Breakdown" : "Show Lending Breakdown, Top Balances & Dues"}</span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${expanded ? "rotate-180" : ""}`}
          />
        </button>
      </div>

      <AnimatePresence>
        {expanded && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: "auto" }}
            exit={{ opacity: 0, height: 0 }}
            className="space-y-5 overflow-hidden"
          >
            {/* Secondary Lifetime Statistics */}
            <div className="doodle-card p-5 grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4 text-center">
              <div>
                <span className="text-[11px] font-mono uppercase text-[var(--muted)] block">Total Given</span>
                <span className="font-mono text-base font-bold">{fmt(lendingSummary.given)}</span>
              </div>
              <div>
                <span className="text-[11px] font-mono uppercase text-[var(--muted)] block">Total Received</span>
                <span className="font-mono text-base font-bold text-[var(--color-success)]">
                  {fmt(lendingSummary.received)}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-mono uppercase text-[var(--muted)] block">Total Borrowed</span>
                <span className="font-mono text-base font-bold">{fmt(lendingSummary.borrowed)}</span>
              </div>
              <div>
                <span className="text-[11px] font-mono uppercase text-[var(--muted)] block">Total Repaid</span>
                <span className="font-mono text-base font-bold text-[var(--color-primary)]">
                  {fmt(lendingSummary.repaid)}
                </span>
              </div>
              <div>
                <span className="text-[11px] font-mono uppercase text-[var(--muted)] block">
                  People · Active / Settled
                </span>
                <span className="font-mono text-base font-bold">
                  {lendingSummary.totalPeopleCount} · {lendingSummary.activeLoansCount}/{lendingSummary.settledLoansCount}
                </span>
              </div>
            </div>

            {/* 3-Column Detail Row */}
            <div className="grid gap-5 lg:grid-cols-3">
              {/* Top Receivables & Payables */}
              <div className="doodle-card p-5 space-y-4">
                <h4 className="font-display text-lg font-bold border-b border-dashed border-[var(--border-soft)] pb-2">
                  Top Balances
                </h4>
                <div className="space-y-2.5">
                  <p className="text-[11px] font-mono uppercase font-bold text-[var(--color-success)]">
                    Who Owes Me
                  </p>
                  {topReceivables.length === 0 ? (
                    <p className="text-xs text-[var(--muted)]">No active receivables.</p>
                  ) : (
                    topReceivables.map(({ person, calc }) => (
                      <button
                        key={person.id}
                        type="button"
                        onClick={() => onOpenPerson(person)}
                        className="w-full flex items-center justify-between text-left text-sm hover:bg-[var(--surface-2)] p-1.5 rounded-lg transition-colors"
                      >
                        <span className="truncate font-bold">{person.name}</span>
                        <span className="font-mono font-bold text-[var(--color-success)]">
                          {fmt(calc.outstandingReceivable)}
                        </span>
                      </button>
                    ))
                  )}

                  <p className="text-[11px] font-mono uppercase font-bold text-[var(--color-warning)] pt-2">
                    Whom I Owe
                  </p>
                  {topPayables.length === 0 ? (
                    <p className="text-xs text-[var(--muted)]">No active payables.</p>
                  ) : (
                    topPayables.map(({ person, calc }) => (
                      <button
                        key={person.id}
                        type="button"
                        onClick={() => onOpenPerson(person)}
                        className="w-full flex items-center justify-between text-left text-sm hover:bg-[var(--surface-2)] p-1.5 rounded-lg transition-colors"
                      >
                        <span className="truncate font-bold">{person.name}</span>
                        <span className="font-mono font-bold text-[var(--color-warning)]">
                          {fmt(calc.outstandingPayable)}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              </div>

              {/* Upcoming & Overdue Reminders */}
              <div className="doodle-card p-5 space-y-4">
                <div className="flex items-center justify-between border-b border-dashed border-[var(--border-soft)] pb-2">
                  <h4 className="font-display text-lg font-bold">Due &amp; Overdue</h4>
                  <button
                    type="button"
                    onClick={onNavigateToReminders}
                    className="text-xs font-bold text-[var(--color-primary)] hover:underline flex items-center gap-1"
                  >
                    <Send className="h-3 w-3" /> Reminders
                  </button>
                </div>
                {dueItems.length === 0 ? (
                  <div className="py-6 text-center text-xs text-[var(--muted)]">
                    <CheckCircle2 className="h-6 w-6 mx-auto mb-1 text-[var(--color-success)]" />
                    No upcoming or overdue dues in the next 14 days.
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {dueItems.map(({ tx, person, remaining, daysLeft }) => (
                      <div
                        key={tx.id}
                        onClick={() => onOpenPerson(person)}
                        className="flex items-center justify-between p-2 rounded-lg border border-dashed border-[var(--border-soft)] hover:bg-[var(--surface-2)] cursor-pointer"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="font-bold text-sm truncate">{person.name}</p>
                          <p className="text-[11px] font-mono text-[var(--muted)] flex items-center gap-1">
                            <Clock className="h-3 w-3" />
                            {daysLeft < 0
                              ? `${Math.abs(daysLeft)}d overdue`
                              : daysLeft === 0
                              ? "Due today"
                              : `In ${daysLeft}d`}
                          </p>
                        </div>
                        <span
                          className={`font-mono text-sm font-bold ${
                            daysLeft < 0
                              ? "text-[var(--color-danger)]"
                              : "text-[var(--foreground)]"
                          }`}
                        >
                          {fmt(remaining)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Monthly Lending vs Repayment & Recent Activity */}
              <div className="doodle-card p-5 space-y-4">
                <h4 className="font-display text-lg font-bold border-b border-dashed border-[var(--border-soft)] pb-2">
                  4-Month Lending vs Repayment
                </h4>
                <div className="space-y-2.5">
                  {monthlyLending.map((m) => {
                    const max = Math.max(m.lent, m.repaid, 1);
                    return (
                      <div key={m.label} className="space-y-1 text-xs">
                        <div className="flex justify-between font-mono">
                          <span className="font-bold">{m.label}</span>
                          <span>
                            Issued {fmt(m.lent)} · Settled {fmt(m.repaid)}
                          </span>
                        </div>
                        <div className="flex gap-1 h-2">
                          <div
                            className="rounded-full bg-[var(--color-primary)]"
                            style={{ width: `${Math.max(4, (m.lent / max) * 50)}%` }}
                          />
                          <div
                            className="rounded-full bg-[var(--color-success)]"
                            style={{ width: `${Math.max(4, (m.repaid / max) * 50)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="pt-2 border-t border-dashed border-[var(--border-soft)]">
                  <p className="text-[11px] font-mono uppercase font-bold text-[var(--muted)] mb-2">
                    Recent Lending Entries
                  </p>
                  {lendingTxs.slice(0, 3).map((t) => {
                    const p = t.personId ? personMap.get(t.personId) : undefined;
                    return (
                      <div key={t.id} className="flex justify-between text-xs py-1">
                        <span className="truncate">
                          {p?.name || t.name} · <em className="uppercase">{t.type}</em> ({formatDate(t.date)})
                        </span>
                        <span className="font-mono font-bold">{fmt(t.amount)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
