"use client";

import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  X,
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  Edit2,
  Send,
  Download,
  Archive,
  Trash2,
  Paperclip,
  Scale,
  Link2,
  Unlink,
  Printer,
} from "lucide-react";
import type { Person, CanonicalTransaction, Attachment, TransactionType } from "@/lib/types";
import { useWorkspace } from "@/components/workspace-provider";
import {
  calculateCustomerSummary,
  calculateCustomerOverdue,
  reconcileCustomerLedger,
} from "@/engine/calculationEngine";
import { buildWhatsAppReminder } from "@/engine/whatsapp";
import {
  softDeleteTransaction,
  softDeletePerson,
  togglePersonArchive,
  allocatePaymentManually,
  reverseAllocation,
  settlePersonNetExplicitly,
  logReminderGenerated,
} from "@/database/repository";
import {
  formatCurrency,
  formatDate,
  sanitizeCSVField,
  daysUntilDue,
} from "@/lib/money";
import { useDoodleToast } from "@/components/doodle-toast";
import { AttachmentViewerModal } from "@/components/attachment-viewer-modal";

export function PersonLedgerDrawer({
  person,
  onClose,
  onEditPerson,
  onOpenTxModal,
}: {
  person: Person | null;
  onClose: () => void;
  onEditPerson: (person: Person) => void;
  onOpenTxModal: (opts: {
    tx?: CanonicalTransaction | null;
    type?: TransactionType;
    personId?: string;
  }) => void;
}) {
  const { activeTransactions, allocations, preferences, refreshWorkspace } = useWorkspace();
  const { showToast } = useDoodleToast();

  const [viewingAttachment, setViewingAttachment] = useState<Attachment | null>(null);
  const [allocPaymentId, setAllocPaymentId] = useState<string>("");
  const [allocLoanId, setAllocLoanId] = useState<string>("");
  const [allocAmount, setAllocAmount] = useState<string>("");
  const [showAllocBox, setShowAllocBox] = useState(false);

  const curr = preferences.currency || "INR";
  const fmt = (val: number) => formatCurrency(val, curr, preferences.indianNumberFormat);

  const personTxs = useMemo(() => {
    if (!person) return [];
    return activeTransactions.filter((t) => t.personId === person.id);
  }, [person, activeTransactions]);

  const summary = useMemo(() => {
    if (!person) return null;
    return calculateCustomerSummary(personTxs, person.id, allocations, curr);
  }, [person, personTxs, allocations, curr]);

  const overdueDetails = useMemo(() => {
    return calculateCustomerOverdue(personTxs, allocations);
  }, [personTxs, allocations]);

  const ledger = useMemo(() => {
    if (!person) return { runningBalance: 0, entries: [], totalExcess: 0 };
    return reconcileCustomerLedger(personTxs, person.id, allocations, curr);
  }, [person, personTxs, allocations, curr]);

  const personAllocations = useMemo(() => {
    const txIds = new Set(personTxs.map((t) => t.id));
    return allocations.filter(
      (a) => !a.deleted && (txIds.has(a.paymentTxId) || txIds.has(a.loanTxId))
    );
  }, [allocations, personTxs]);

  const personAttachments = useMemo(() => {
    const list: Array<{ att: Attachment; tx: CanonicalTransaction }> = [];
    for (const tx of personTxs) {
      for (const att of tx.attachments || []) {
        list.push({ att, tx });
      }
    }
    return list;
  }, [personTxs]);

  const upcomingCount = useMemo(() => {
    return personTxs.filter((t) => {
      if (!t.dueDate) return false;
      const st = overdueDetails.txAllocationMap.get(t.id);
      if (st?.isFullySettled) return false;
      const d = daysUntilDue(t.dueDate);
      return d !== null && d >= 0 && d <= 14;
    }).length;
  }, [personTxs, overdueDetails]);

  if (!person || !summary) return null;

  const statusBadges: Array<{ label: string; tone: string }> = [];
  if (summary.outstandingReceivable > 0) {
    statusBadges.push({ label: "You Will Receive", tone: "text-[var(--color-success)]" });
  }
  if (summary.outstandingPayable > 0) {
    statusBadges.push({ label: "You Need to Pay", tone: "text-[var(--color-warning)]" });
  }
  if (summary.overdueCount > 0) {
    statusBadges.push({ label: "Overdue", tone: "text-[var(--color-danger)]" });
  }
  if (summary.advanceReceived > 0) {
    statusBadges.push({ label: "Advance Received", tone: "text-[var(--color-primary)]" });
  }
  if (summary.advancePaid > 0) {
    statusBadges.push({ label: "Advance Paid", tone: "text-[var(--color-primary)]" });
  }
  if (statusBadges.length === 0) {
    statusBadges.push({ label: "Settled", tone: "text-[var(--color-success)]" });
  }

  const exportStatementCSV = () => {
    const headers = [
      "Date",
      "Type",
      "Amount",
      "Currency",
      "Debit",
      "Credit",
      "Running Balance",
      "Status",
      "Payment Method",
      "Due Date",
      "Notes",
    ];
    const txMap = new Map(personTxs.map((t) => [t.id, t]));
    const rows = ledger.entries.map((e) => {
      const t = txMap.get(e.txId);
      return [
        sanitizeCSVField(e.date),
        sanitizeCSVField(e.type.toUpperCase()),
        (t?.amount ?? 0).toFixed(2),
        sanitizeCSVField(t?.currency || curr),
        e.debit.toFixed(2),
        e.credit.toFixed(2),
        e.balance.toFixed(2),
        sanitizeCSVField(e.settlementStatus),
        sanitizeCSVField(e.paymentMethod),
        sanitizeCSVField(t?.dueDate || ""),
        sanitizeCSVField(t?.notes || ""),
      ].join(",");
    });
    const csv = [headers.join(","), ...rows].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `statement_${person.name.replace(/[^a-zA-Z0-9]/g, "_")}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Statement Exported", `Saved CSV statement for ${person.name}.`);
  };

  const handleWhatsAppReminder = async () => {
    const overdueOrFirstLoan =
      personTxs.find((t) => t.type === "given" && !overdueDetails.txAllocationMap.get(t.id)?.isFullySettled) ||
      personTxs[0];
    if (!overdueOrFirstLoan) {
      showToast("No Lending Entries", "Record a loan first to generate a reminder.", "info");
      return;
    }
    const payload = buildWhatsAppReminder(
      overdueOrFirstLoan,
      person,
      curr,
      preferences.whatsappMessageTemplate,
      summary.outstandingReceivable > 0 ? summary.outstandingReceivable : overdueOrFirstLoan.amount,
      preferences.defaultCountryCode
    );
    await logReminderGenerated(person, overdueOrFirstLoan);
    window.open(payload.whatsappUrl, "_blank", "noopener,noreferrer");
  };

  const handleArchive = async () => {
    await togglePersonArchive(person.id);
    showToast(
      person.archived ? "Unarchived" : "Archived",
      person.archived
        ? `${person.name} restored to active contacts.`
        : `${person.name} archived. Balances remain included in dashboard totals.`
    );
    refreshWorkspace();
    onClose();
  };

  const handleDelete = async () => {
    const hasBalance = summary.outstandingReceivable > 0 || summary.outstandingPayable > 0;
    const msg = hasBalance
      ? `"${person.name}" still has an active balance (Receivable: ${fmt(summary.outstandingReceivable)}, Payable: ${fmt(summary.outstandingPayable)}).\n\nConsider Archiving instead so obligations stay tracked. Delete "${person.name}" AND linked transactions to Recycle Bin?`
      : `Move "${person.name}" and linked records to the 30-day Recycle Bin?`;

    if (!confirm(msg)) return;
    await softDeletePerson(person.id, { deleteLinkedTransactions: true });
    showToast("Moved to Recycle Bin", `${person.name} retained for 30 days.`);
    refreshWorkspace();
    onClose();
  };

  const handleManualAllocate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await allocatePaymentManually(allocPaymentId, allocLoanId, Number(allocAmount));
      showToast("Payment Allocated", "Explicit loan allocation saved.");
      setAllocAmount("");
      setShowAllocBox(false);
      refreshWorkspace();
    } catch (err) {
      showToast("Allocation Error", err instanceof Error ? err.message : "Invalid allocation", "info");
    }
  };

  const handleNetSettle = async () => {
    if (
      !confirm(
        `Create an explicit net settlement entry for ${person.name}?\nReceivable: ${fmt(summary.outstandingReceivable)}\nPayable: ${fmt(summary.outstandingPayable)}\nNet: ${fmt(summary.netPosition)}`
      )
    ) {
      return;
    }
    await settlePersonNetExplicitly(person.id);
    showToast("Net Settlement Recorded", `Confirmed settlement entry created for ${person.name}.`);
    refreshWorkspace();
  };

  const openLoans = personTxs.filter(
    (t) =>
      (t.type === "given" || t.type === "borrowed") &&
      !overdueDetails.txAllocationMap.get(t.id)?.isFullySettled
  );
  const paymentTxs = personTxs.filter((t) => t.type === "received" || t.type === "repaid");

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[120] flex justify-end">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/50 backdrop-blur-sm"
        />

        <motion.aside
          initial={{ x: "100%" }}
          animate={{ x: 0 }}
          exit={{ x: "100%" }}
          transition={{ type: "spring", stiffness: 320, damping: 32 }}
          className="relative z-10 w-full max-w-3xl h-full overflow-y-auto bg-[var(--background)] border-l-[3px] border-[var(--border)] p-5 sm:p-8 space-y-6 font-hand"
        >
          {/* Notebook Header */}
          <div className="doodle-card p-5 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-2xl sm:text-3xl font-black font-display">{person.name}</h2>
                  {statusBadges.map((b) => (
                    <span key={b.label} className={`doodle-badge text-[11px] ${b.tone}`}>
                      {b.label}
                    </span>
                  ))}
                </div>
                <p className="text-xs font-mono text-[var(--muted)] mt-1">
                  {[person.phone, person.email, person.company].filter(Boolean).join(" · ") ||
                    "No extra contact details"}
                </p>
                {person.notes && (
                  <p className="text-xs text-[var(--foreground)] mt-1.5 italic">“{person.notes}”</p>
                )}
              </div>

              <button type="button" onClick={onClose} className="doodle-btn h-9 w-9 p-0 shrink-0">
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Balance Breakdown Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-3 border-t border-dashed border-[var(--border-soft)]">
              <div>
                <span className="text-[10px] font-mono uppercase text-[var(--muted)] block">
                  Remaining Receivable
                </span>
                <span className="font-mono text-lg font-black text-[var(--color-success)]">
                  {fmt(summary.outstandingReceivable)}
                </span>
                {summary.advanceReceived > 0 && (
                  <span className="text-[10px] font-mono text-[var(--color-primary)] block">
                    Adv. Recd: {fmt(summary.advanceReceived)}
                  </span>
                )}
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase text-[var(--muted)] block">
                  Remaining Payable
                </span>
                <span className="font-mono text-lg font-black text-[var(--color-warning)]">
                  {fmt(summary.outstandingPayable)}
                </span>
                {summary.advancePaid > 0 && (
                  <span className="text-[10px] font-mono text-[var(--color-primary)] block">
                    Adv. Paid: {fmt(summary.advancePaid)}
                  </span>
                )}
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase text-[var(--muted)] block">
                  Net Position
                </span>
                <span
                  className={`font-mono text-lg font-black ${
                    summary.netPosition >= 0
                      ? "text-[var(--color-success)]"
                      : "text-[var(--color-danger)]"
                  }`}
                >
                  {fmt(summary.netPosition)}
                </span>
              </div>
              <div>
                <span className="text-[10px] font-mono uppercase text-[var(--muted)] block">
                  Overdue / Upcoming
                </span>
                <span className="font-mono text-lg font-black text-[var(--color-danger)]">
                  {fmt(summary.overdueReceivable + summary.overduePayable)}
                </span>
                <span className="text-[10px] font-mono text-[var(--muted)] block">
                  {upcomingCount} due within 14d
                </span>
              </div>
            </div>

            <div className="grid grid-cols-4 gap-2 pt-2 text-center text-xs font-mono border-t border-dashed border-[var(--border-soft)]">
              <div>
                <span className="text-[var(--muted)] block text-[10px]">GIVEN</span>
                <strong>{fmt(summary.given)}</strong>
              </div>
              <div>
                <span className="text-[var(--muted)] block text-[10px]">RECEIVED</span>
                <strong>{fmt(summary.received)}</strong>
              </div>
              <div>
                <span className="text-[var(--muted)] block text-[10px]">BORROWED</span>
                <strong>{fmt(summary.borrowed)}</strong>
              </div>
              <div>
                <span className="text-[var(--muted)] block text-[10px]">REPAID</span>
                <strong>{fmt(summary.repaid)}</strong>
              </div>
            </div>
          </div>

          {/* Quick Actions Bar */}
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onOpenTxModal({ type: "given", personId: person.id })}
              className="doodle-btn doodle-btn-primary text-xs flex items-center gap-1"
            >
              <ArrowUpRight className="h-3.5 w-3.5" /> Give Money
            </button>
            <button
              type="button"
              onClick={() => onOpenTxModal({ type: "received", personId: person.id })}
              className="doodle-btn text-xs flex items-center gap-1"
            >
              <ArrowDownLeft className="h-3.5 w-3.5 text-[var(--color-success)]" /> Receive Money
            </button>
            <button
              type="button"
              onClick={() => onOpenTxModal({ type: "borrowed", personId: person.id })}
              className="doodle-btn text-xs flex items-center gap-1"
            >
              <ArrowDownLeft className="h-3.5 w-3.5 text-[var(--color-warning)]" /> Borrow Money
            </button>
            <button
              type="button"
              onClick={() => onOpenTxModal({ type: "repaid", personId: person.id })}
              className="doodle-btn text-xs flex items-center gap-1"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--color-primary)]" /> Repay Money
            </button>
            <button
              type="button"
              onClick={() => onEditPerson(person)}
              className="doodle-btn text-xs flex items-center gap-1"
            >
              <Edit2 className="h-3.5 w-3.5" /> Edit
            </button>
            <button
              type="button"
              onClick={() => void handleWhatsAppReminder()}
              className="doodle-btn text-xs flex items-center gap-1 text-[var(--color-success)]"
            >
              <Send className="h-3.5 w-3.5" /> WhatsApp
            </button>
            <button
              type="button"
              onClick={exportStatementCSV}
              className="doodle-btn text-xs flex items-center gap-1"
            >
              <Download className="h-3.5 w-3.5" /> Export CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="doodle-btn text-xs flex items-center gap-1"
            >
              <Printer className="h-3.5 w-3.5" /> Print
            </button>
            {summary.outstandingReceivable > 0 && summary.outstandingPayable > 0 && (
              <button
                type="button"
                onClick={() => void handleNetSettle()}
                className="doodle-btn text-xs flex items-center gap-1"
              >
                <Scale className="h-3.5 w-3.5" /> Net Settle
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleArchive()}
              className="doodle-btn text-xs flex items-center gap-1"
            >
              <Archive className="h-3.5 w-3.5" /> {person.archived ? "Unarchive" : "Archive"}
            </button>
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="doodle-btn text-xs flex items-center gap-1 text-[var(--color-danger)]"
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          </div>

          {/* Payment Allocations Section */}
          <div className="doodle-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="font-display text-lg font-bold flex items-center gap-2">
                <Link2 className="h-4 w-4 text-[var(--color-primary)]" /> Payment Allocations
              </h4>
              {openLoans.length > 0 && paymentTxs.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowAllocBox((p) => !p)}
                  className="doodle-btn text-xs py-1 px-2.5"
                >
                  {showAllocBox ? "Cancel" : "+ Allocate Payment"}
                </button>
              )}
            </div>

            {showAllocBox && (
              <form
                onSubmit={handleManualAllocate}
                className="grid sm:grid-cols-4 gap-2 p-3 rounded-xl border border-dashed border-[var(--border-soft)] bg-[var(--surface-2)]/50"
              >
                <select
                  required
                  value={allocPaymentId}
                  onChange={(e) => setAllocPaymentId(e.target.value)}
                  className="doodle-input text-xs py-1.5"
                >
                  <option value="">Select Payment</option>
                  {paymentTxs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.date} · {p.type} {fmt(p.amount)}
                    </option>
                  ))}
                </select>
                <select
                  required
                  value={allocLoanId}
                  onChange={(e) => setAllocLoanId(e.target.value)}
                  className="doodle-input text-xs py-1.5"
                >
                  <option value="">Select Loan</option>
                  {openLoans.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.date} · {l.type} {fmt(l.amount)}
                    </option>
                  ))}
                </select>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  placeholder="Amount"
                  value={allocAmount}
                  onChange={(e) => setAllocAmount(e.target.value)}
                  className="doodle-input text-xs py-1.5 font-mono"
                />
                <button type="submit" className="doodle-btn doodle-btn-primary text-xs py-1.5">
                  Save Link
                </button>
              </form>
            )}

            {personAllocations.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">
                No explicit payment allocations recorded (automatic FIFO settlement applies).
              </p>
            ) : (
              <div className="space-y-2">
                {personAllocations.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center justify-between text-xs p-2 rounded-lg border border-dashed border-[var(--border-soft)]"
                  >
                    <span>
                      Linked <strong>{fmt(a.amount)}</strong> ({formatDate(a.allocatedAt)})
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await reverseAllocation(a.id);
                        showToast("Allocation Reversed", "Balances recalculated.");
                        refreshWorkspace();
                      }}
                      className="text-[var(--color-danger)] hover:underline flex items-center gap-1"
                    >
                      <Unlink className="h-3 w-3" /> Reverse
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Chronological Running Balance Ledger */}
          <div className="doodle-card p-5 space-y-3">
            <h4 className="font-display text-lg font-bold">
              Transaction History &amp; Running Balance ({personTxs.length})
            </h4>

            {ledger.entries.length === 0 ? (
              <p className="py-6 text-center text-xs text-[var(--muted)]">
                No transactions recorded for {person.name} yet.
              </p>
            ) : (
              <div className="divide-y-2 divide-dashed divide-[var(--border-soft)]">
                {[...ledger.entries].reverse().map((e) => {
                  const tx = personTxs.find((t) => t.id === e.txId);
                  if (!tx) return null;
                  const allocState = overdueDetails.txAllocationMap.get(tx.id);

                  return (
                    <div
                      key={tx.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="doodle-badge uppercase text-[10px]">{tx.type}</span>
                          <span className="font-bold text-sm">{tx.notes || tx.name}</span>
                          <span className="text-[11px] font-mono text-[var(--muted)]">
                            {formatDate(tx.date)} · {tx.paymentMethod}
                          </span>
                        </div>
                        <div className="text-[11px] font-mono text-[var(--muted)] mt-0.5 flex flex-wrap gap-2">
                          <span>Status: {e.settlementStatus}</span>
                          {allocState && !allocState.isFullySettled && (
                            <span className="text-[var(--color-warning)]">
                              Remaining: {fmt(allocState.remainingAmount)}
                            </span>
                          )}
                          {tx.dueDate && <span>Due: {formatDate(tx.dueDate)}</span>}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <div className="text-right">
                          <p
                            className={`font-mono text-sm font-black ${
                              tx.type === "received" || tx.type === "borrowed"
                                ? "text-[var(--color-success)]"
                                : "text-[var(--color-danger)]"
                            }`}
                          >
                            {fmt(tx.amount)}
                          </p>
                          <p className="font-mono text-[10px] text-[var(--muted)]">
                            Bal: {fmt(e.balance)}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => onOpenTxModal({ tx })}
                          className="doodle-btn h-7 w-7 p-0"
                          title="Edit transaction"
                        >
                          <Edit2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            if (confirm("Move this transaction to Recycle Bin?")) {
                              await softDeleteTransaction(tx.id);
                              showToast("Moved to Recycle Bin", "Balances updated.");
                              refreshWorkspace();
                            }
                          }}
                          className="doodle-btn h-7 w-7 p-0 text-[var(--color-danger)]"
                          title="Delete transaction"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Attachments */}
          {personAttachments.length > 0 && (
            <div className="doodle-card p-5 space-y-3">
              <h4 className="font-display text-lg font-bold flex items-center gap-2">
                <Paperclip className="h-4 w-4" /> Payment Proofs ({personAttachments.length})
              </h4>
              <div className="flex flex-wrap gap-2">
                {personAttachments.map(({ att, tx }) => (
                  <button
                    key={att.id}
                    type="button"
                    onClick={() => setViewingAttachment(att)}
                    className="doodle-btn text-xs py-1.5 px-3"
                  >
                    <Paperclip className="h-3 w-3 mr-1" />
                    {att.name} ({formatDate(tx.date)})
                  </button>
                ))}
              </div>
            </div>
          )}

          <AttachmentViewerModal
            attachment={viewingAttachment}
            onClose={() => setViewingAttachment(null)}
            onDeleted={refreshWorkspace}
          />
        </motion.aside>
      </div>
    </AnimatePresence>
  );
}
