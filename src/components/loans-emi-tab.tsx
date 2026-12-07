"use client";

import { useMemo, useState } from "react";
import { Percent, Plus, CheckCircle2, Calendar, AlertTriangle } from "lucide-react";
import { useWorkspace } from "@/components/workspace-provider";
import {
  generateEMISchedule,
  trackInstallments,
} from "@/engine/calculationEngine";
import { createEMIScheduleRecord, saveTransaction } from "@/database/repository";
import { formatCurrency, formatDate, toDateOnlyString } from "@/lib/money";
import type { InterestMethod } from "@/lib/types";
import { useDoodleToast } from "@/components/doodle-toast";
import { getActiveDb } from "@/database/dexie";

export function LoansEmiTab() {
  const {
    people,
    activeTransactions,
    emiSchedules,
    preferences,
    refreshWorkspace,
  } = useWorkspace();
  const { showToast } = useDoodleToast();

  const curr = preferences.currency || "INR";
  const fmt = (v: number) => formatCurrency(v, curr, preferences.indianNumberFormat);

  const personMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);
  const txMap = useMemo(
    () => new Map(activeTransactions.map((t) => [t.id, t])),
    [activeTransactions]
  );

  const [showCreate, setShowCreate] = useState(false);
  const [selectedLoanId, setSelectedLoanId] = useState("");
  const [interestMethod, setInterestMethod] = useState<InterestMethod>("interest_free");
  const [interestRate, setInterestRate] = useState("0");
  const [tenure, setTenure] = useState("12");
  const [startDate, setStartDate] = useState(() => toDateOnlyString(new Date()));
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const candidateLoans = useMemo(() => {
    const existingLoanIds = new Set(emiSchedules.filter((s) => !s.deleted).map((s) => s.loanTxId));
    return activeTransactions.filter(
      (t) => (t.type === "given" || t.type === "borrowed") && !existingLoanIds.has(t.id)
    );
  }, [activeTransactions, emiSchedules]);

  const activeSchedules = useMemo(
    () => emiSchedules.filter((s) => !s.deleted),
    [emiSchedules]
  );

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const loan = txMap.get(selectedLoanId);
    if (!loan || !loan.personId) return;
    try {
      await createEMIScheduleRecord({
        personId: loan.personId,
        loanTxId: loan.id,
        principalAmount: loan.amount,
        interestRate: Number(interestRate) || 0,
        interestMethod,
        totalInstallments: parseInt(tenure, 10) || 12,
        startDate,
        currency: loan.currency || curr,
      });
      showToast("EMI Schedule Created", `${tenure} installments generated.`);
      setShowCreate(false);
      setSelectedLoanId("");
      refreshWorkspace();
    } catch (err) {
      showToast("Error", err instanceof Error ? err.message : "Failed to create schedule", "info");
    }
  };

  const handleRecordInstallment = async (scheduleId: string, amount: number, personId: string, loanType: "given" | "borrowed") => {
    const payType = loanType === "given" ? "received" : "repaid";
    await saveTransaction({
      type: payType,
      amount,
      currency: curr,
      personId,
      date: toDateOnlyString(new Date()),
      name: `EMI Installment (${personMap.get(personId)?.name || "Loan"})`,
      category: "EMI",
      paymentMethod: preferences.defaultPaymentMethod || "UPI",
      notes: `EMI installment recorded for schedule ${scheduleId.slice(0, 8)}`,
      tags: ["emi"],
      priority: "normal",
      recurring: false,
      isInterest: false,
    });
    showToast("Installment Recorded", `${fmt(amount)} logged to ledger.`);
    refreshWorkspace();
  };

  const handleEarlySettle = async (scheduleId: string) => {
    const db = getActiveDb();
    await db.emiSchedules.update(scheduleId, {
      status: "settled_early",
      updatedAt: new Date().toISOString(),
    });
    showToast("Schedule Settled", "EMI schedule marked as settled early.");
    refreshWorkspace();
  };

  return (
    <div className="space-y-6 font-hand">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Percent className="h-7 w-7 text-[var(--color-primary)]" />
          <div>
            <h2 className="text-3xl sm:text-4xl font-black font-display tracking-tight">
              Loans, Interest &amp; EMI
            </h2>
            <p className="text-xs font-mono text-[var(--muted)]">
              Interest-free default, simple or reducing-balance schedules, installment tracking
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((p) => !p)}
          className="doodle-btn doodle-btn-primary text-xs px-4 py-2 flex items-center gap-1.5"
        >
          <Plus className="h-4 w-4" /> Attach EMI Schedule
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreateSchedule}
          className="doodle-card p-5 grid sm:grid-cols-5 gap-3 items-end"
        >
          <div className="sm:col-span-2">
            <label className="text-xs font-bold block mb-1">Select Loan Transaction</label>
            <select
              required
              value={selectedLoanId}
              onChange={(e) => setSelectedLoanId(e.target.value)}
              className="doodle-input w-full text-xs"
            >
              <option value="">-- Choose Loan --</option>
              {candidateLoans.map((l) => (
                <option key={l.id} value={l.id}>
                  {personMap.get(l.personId || "")?.name || "Unknown"} · {l.type} {fmt(l.amount)} ({l.date})
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="text-xs font-bold block mb-1">Method</label>
            <select
              value={interestMethod}
              onChange={(e) => setInterestMethod(e.target.value as InterestMethod)}
              className="doodle-input w-full text-xs"
            >
              <option value="interest_free">Interest-Free (0%)</option>
              <option value="simple">Simple Interest</option>
              <option value="reducing">Reducing Balance</option>
            </select>
          </div>
          <div>
            <label className="text-xs font-bold block mb-1">Rate % / Months</label>
            <div className="flex gap-1.5">
              <input
                type="number"
                step="0.1"
                min="0"
                value={interestRate}
                onChange={(e) => setInterestRate(e.target.value)}
                className="doodle-input w-1/2 text-xs font-mono"
                placeholder="%"
              />
              <input
                type="number"
                min="1"
                max="360"
                value={tenure}
                onChange={(e) => setTenure(e.target.value)}
                className="doodle-input w-1/2 text-xs font-mono"
                placeholder="Mo"
              />
            </div>
          </div>
          <div className="flex gap-2">
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="doodle-input text-xs flex-1"
            />
            <button type="submit" className="doodle-btn doodle-btn-primary text-xs px-3">
              Create
            </button>
          </div>
        </form>
      )}

      {activeSchedules.length === 0 ? (
        <div className="doodle-card p-12 text-center space-y-2">
          <Percent className="h-10 w-10 mx-auto text-[var(--color-primary)]" />
          <h4 className="font-display text-xl font-bold">No EMI Schedules Yet</h4>
          <p className="text-xs text-[var(--muted)] max-w-md mx-auto">
            Standard personal loans stay interest-free by default. Attach an EMI schedule whenever you want installment tracking or interest calculations.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {activeSchedules.map((sched) => {
            const person = personMap.get(sched.personId);
            const loan = txMap.get(sched.loanTxId);
            const loanType: "given" | "borrowed" = loan?.type === "borrowed" ? "borrowed" : "given";
            const personPayments = activeTransactions.filter(
              (t) =>
                t.personId === sched.personId &&
                t.date >= sched.startDate &&
                (t.type === "received" || t.type === "repaid")
            );
            const tracking = trackInstallments(sched, personPayments);
            const breakdown = generateEMISchedule(
              sched.principalAmount,
              sched.interestRate,
              sched.totalInstallments,
              sched.startDate,
              sched.interestMethod,
              sched.currency
            );
            const isOpen = expandedId === sched.id;

            return (
              <div key={sched.id} className="doodle-card p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <h3 className="font-display text-xl font-bold">
                        {person?.name || "Counterparty"}
                      </h3>
                      <span className="doodle-badge uppercase text-[10px]">
                        {sched.interestMethod.replace("_", " ")} · {sched.interestRate}%
                      </span>
                      <span
                        className={`doodle-badge uppercase text-[10px] ${
                          sched.status === "completed" || sched.status === "settled_early"
                            ? "text-[var(--color-success)]"
                            : tracking.overdueInstallments > 0
                            ? "text-[var(--color-danger)]"
                            : "text-[var(--color-primary)]"
                        }`}
                      >
                        {sched.status === "settled_early" ? "Settled Early" : tracking.status}
                      </span>
                    </div>
                    <p className="text-xs font-mono text-[var(--muted)] mt-1">
                      Principal: {fmt(sched.principalAmount)} · Monthly EMI: {fmt(sched.installmentAmount)} · Start: {formatDate(sched.startDate)}
                    </p>
                  </div>

                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        void handleRecordInstallment(
                          sched.id,
                          sched.installmentAmount,
                          sched.personId,
                          loanType
                        )
                      }
                      className="doodle-btn doodle-btn-primary text-xs py-1.5 px-3"
                    >
                      Record Installment ({fmt(sched.installmentAmount)})
                    </button>
                    {sched.status === "active" && (
                      <button
                        type="button"
                        onClick={() => void handleEarlySettle(sched.id)}
                        className="doodle-btn text-xs py-1.5 px-3"
                      >
                        Mark Settled
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpandedId(isOpen ? null : sched.id)}
                      className="doodle-btn text-xs py-1.5 px-3"
                    >
                      {isOpen ? "Hide Schedule" : "View Schedule"}
                    </button>
                  </div>
                </div>

                {/* Progress Bar & Summary */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs font-mono">
                  <div>
                    <span className="text-[var(--muted)] block text-[10px]">PAID INSTALLMENTS</span>
                    <strong>
                      {tracking.paidInstallments} / {sched.totalInstallments}
                    </strong>
                  </div>
                  <div>
                    <span className="text-[var(--muted)] block text-[10px]">REMAINING AMOUNT</span>
                    <strong>{fmt(tracking.remainingAmount)}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--muted)] block text-[10px]">TOTAL INTEREST</span>
                    <strong>{fmt(breakdown.totalInterest)}</strong>
                  </div>
                  <div>
                    <span className="text-[var(--muted)] block text-[10px]">OVERDUE</span>
                    <strong
                      className={
                        tracking.overdueInstallments > 0 ? "text-[var(--color-danger)]" : ""
                      }
                    >
                      {tracking.overdueInstallments > 0 ? (
                        <span className="inline-flex items-center gap-1">
                          <AlertTriangle className="h-3 w-3" /> {tracking.overdueInstallments}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-[var(--color-success)]">
                          <CheckCircle2 className="h-3 w-3" /> 0
                        </span>
                      )}
                    </strong>
                  </div>
                </div>

                {isOpen && (
                  <div className="overflow-x-auto border-t border-dashed border-[var(--border-soft)] pt-3">
                    <table className="w-full text-xs font-mono text-left">
                      <thead>
                        <tr className="text-[var(--muted)] border-b border-dashed border-[var(--border-soft)]">
                          <th className="py-1.5 pr-3">#</th>
                          <th className="py-1.5 pr-3">Due Date</th>
                          <th className="py-1.5 pr-3">Principal</th>
                          <th className="py-1.5 pr-3">Interest</th>
                          <th className="py-1.5 pr-3">Installment</th>
                          <th className="py-1.5">Bal. Principal</th>
                        </tr>
                      </thead>
                      <tbody>
                        {breakdown.installments.map((inst) => (
                          <tr
                            key={inst.installmentNo}
                            className={`border-b border-dashed border-[var(--border-soft)]/50 ${
                              inst.installmentNo <= tracking.paidInstallments ? "opacity-50" : ""
                            }`}
                          >
                            <td className="py-1.5 pr-3">{inst.installmentNo}</td>
                            <td className="py-1.5 pr-3 flex items-center gap-1">
                              <Calendar className="h-3 w-3" /> {formatDate(inst.dueDate)}
                            </td>
                            <td className="py-1.5 pr-3">{fmt(inst.principalComponent)}</td>
                            <td className="py-1.5 pr-3">{fmt(inst.interestComponent)}</td>
                            <td className="py-1.5 pr-3 font-bold">{fmt(inst.installmentAmount)}</td>
                            <td className="py-1.5">{fmt(inst.remainingPrincipal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
