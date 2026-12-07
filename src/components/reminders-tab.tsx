"use client";

import { useMemo, useState } from "react";
import { Bell, Send, Copy, CheckCircle2, AlertTriangle, Clock } from "lucide-react";
import { useWorkspace } from "@/components/workspace-provider";
import { calculateCustomerOverdue } from "@/engine/calculationEngine";
import { buildWhatsAppReminder } from "@/engine/whatsapp";
import { logReminderGenerated } from "@/database/repository";
import { formatCurrency, formatDate, daysUntilDue } from "@/lib/money";
import type { CanonicalTransaction, Person } from "@/lib/types";
import { useDoodleToast } from "@/components/doodle-toast";

export function RemindersTab({
  onSelectPerson,
}: {
  onSelectPerson: (person: Person) => void;
}) {
  const { people, activeTransactions, allocations, preferences } = useWorkspace();
  const { showToast } = useDoodleToast();

  const curr = preferences.currency || "INR";
  const fmt = (v: number) => formatCurrency(v, curr, preferences.indianNumberFormat);

  const [customMessages, setCustomMessages] = useState<Record<string, string>>({});

  const personMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const txRemainingMap = useMemo(() => {
    const map = new Map<string, { remaining: number; isSettled: boolean }>();
    const byPerson = new Map<string, CanonicalTransaction[]>();
    for (const t of activeTransactions) {
      if (!t.personId) continue;
      const list = byPerson.get(t.personId) || [];
      list.push(t);
      byPerson.set(t.personId, list);
    }
    for (const [, pTxs] of byPerson.entries()) {
      const { txAllocationMap } = calculateCustomerOverdue(pTxs, allocations);
      for (const [id, st] of txAllocationMap.entries()) {
        map.set(id, { remaining: st.remainingAmount, isSettled: st.isFullySettled });
      }
    }
    return map;
  }, [activeTransactions, allocations]);

  const activeDueTxs = useMemo(() => {
    return activeTransactions.filter((t) => {
      if (!t.dueDate || !t.personId) return false;
      if (t.type !== "given" && t.type !== "borrowed") return false;
      const st = txRemainingMap.get(t.id);
      if (st?.isSettled || t.status === "settled") return false;
      return true;
    });
  }, [activeTransactions, txRemainingMap]);

  const overdueTxs = useMemo(
    () =>
      activeDueTxs
        .filter((t) => {
          const d = daysUntilDue(t.dueDate);
          return d !== null && d < 0;
        })
        .sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || "")),
    [activeDueTxs]
  );

  const todaysTxs = useMemo(
    () =>
      activeDueTxs.filter((t) => {
        const d = daysUntilDue(t.dueDate);
        return d === 0;
      }),
    [activeDueTxs]
  );

  const upcomingTxs = useMemo(
    () =>
      activeDueTxs
        .filter((t) => {
          const d = daysUntilDue(t.dueDate);
          return d !== null && d >= 1 && d <= 14;
        })
        .sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || "")),
    [activeDueTxs]
  );

  const renderCard = (tx: CanonicalTransaction, bucket: "overdue" | "today" | "upcoming") => {
    const person = tx.personId ? personMap.get(tx.personId) : undefined;
    if (!person) return null;

    const remaining = txRemainingMap.get(tx.id)?.remaining ?? tx.amount;
    const payload = buildWhatsAppReminder(
      tx,
      person,
      curr,
      preferences.whatsappMessageTemplate,
      remaining,
      preferences.defaultCountryCode,
      customMessages[tx.id]
    );

    const days = daysUntilDue(tx.dueDate) ?? 0;

    return (
      <div key={tx.id} className="doodle-card p-5 space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => onSelectPerson(person)}
                className="font-display text-lg font-bold hover:text-[var(--color-primary)]"
              >
                {person.name}
              </button>
              <span
                className={`doodle-badge text-[10px] uppercase ${
                  bucket === "overdue"
                    ? "text-[var(--color-danger)]"
                    : bucket === "today"
                    ? "text-[var(--color-warning)]"
                    : "text-[var(--color-primary)]"
                }`}
              >
                {bucket === "overdue"
                  ? `${Math.abs(days)}d overdue`
                  : bucket === "today"
                  ? "Due Today"
                  : `In ${days}d`}
              </span>
              <span className="doodle-badge text-[10px] uppercase">{tx.type}</span>
            </div>
            <p className="text-xs font-mono text-[var(--muted)] mt-0.5">
              Remaining: <strong>{fmt(remaining)}</strong> · Due: {formatDate(tx.dueDate)} ·{" "}
              {person.phone || "No phone number"}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard.writeText(payload.messageText);
                void logReminderGenerated(person, tx);
                showToast("Message Copied", `Copied reminder for ${person.name}.`);
              }}
              className="doodle-btn text-xs py-1.5 px-3 flex items-center gap-1"
            >
              <Copy className="h-3.5 w-3.5" /> Copy
            </button>
            <button
              type="button"
              onClick={async () => {
                await logReminderGenerated(person, tx);
                window.open(payload.whatsappUrl, "_blank", "noopener,noreferrer");
              }}
              className="doodle-btn doodle-btn-primary text-xs py-1.5 px-3 flex items-center gap-1"
            >
              <Send className="h-3.5 w-3.5" /> Open WhatsApp
            </button>
          </div>
        </div>

        <div>
          <label className="text-[11px] font-mono uppercase text-[var(--muted)] block mb-1">
            Editable Reminder Preview (opens in WhatsApp for your review before sending)
          </label>
          <textarea
            rows={3}
            value={customMessages[tx.id] ?? payload.messageText}
            onChange={(e) =>
              setCustomMessages((prev) => ({ ...prev, [tx.id]: e.target.value }))
            }
            className="doodle-input w-full text-xs font-hand"
          />
        </div>
      </div>
    );
  };

  return (
    <div className="space-y-6 font-hand">
      <div className="flex items-center gap-2.5">
        <Bell className="h-7 w-7 text-[var(--color-primary)]" />
        <div>
          <h2 className="text-3xl sm:text-4xl font-black font-display tracking-tight">
            WhatsApp Payment Reminders
          </h2>
          <p className="text-xs font-mono text-[var(--muted)]">
            Click-to-chat reminders derived from live remaining principal · Default code {preferences.defaultCountryCode}
          </p>
        </div>
      </div>

      {overdueTxs.length === 0 && todaysTxs.length === 0 && upcomingTxs.length === 0 ? (
        <div className="doodle-card p-12 text-center space-y-2">
          <CheckCircle2 className="h-10 w-10 mx-auto text-[var(--color-success)]" />
          <h4 className="font-display text-xl font-bold">All Caught Up!</h4>
          <p className="text-xs text-[var(--muted)]">
            No overdue or upcoming payments within the next 14 days.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {overdueTxs.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-display text-lg font-bold text-[var(--color-danger)] flex items-center gap-1.5">
                <AlertTriangle className="h-4 w-4" /> Overdue ({overdueTxs.length})
              </h3>
              {overdueTxs.map((t) => renderCard(t, "overdue"))}
            </div>
          )}

          {todaysTxs.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-display text-lg font-bold text-[var(--color-warning)] flex items-center gap-1.5">
                <Clock className="h-4 w-4" /> Due Today ({todaysTxs.length})
              </h3>
              {todaysTxs.map((t) => renderCard(t, "today"))}
            </div>
          )}

          {upcomingTxs.length > 0 && (
            <div className="space-y-3">
              <h3 className="font-display text-lg font-bold text-[var(--color-primary)] flex items-center gap-1.5">
                <Clock className="h-4 w-4" /> Upcoming 14 Days ({upcomingTxs.length})
              </h3>
              {upcomingTxs.map((t) => renderCard(t, "upcoming"))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
