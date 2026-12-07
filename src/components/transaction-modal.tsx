"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import confetti from "canvas-confetti";
import {
  X,
  Plus,
  Paperclip,
  Trash2,
  UserPlus,
  Percent,
  RefreshCw,
} from "lucide-react";
import type {
  CanonicalTransaction,
  TransactionType,
  Attachment,
  PriorityLevel,
  RecurringInterval,
  InterestMethod,
} from "@/lib/types";
import {
  saveTransaction,
  createOrUpdatePerson,
  allocatePaymentManually,
  createEMIScheduleRecord,
  saveRecurringDefinitionRecord,
} from "@/database/repository";
import {
  calculateCustomerOverdue,
  calculateEMIAmount,
  previewUpcomingRecurrences,
} from "@/engine/calculationEngine";
import { useWorkspace } from "@/components/workspace-provider";
import { useDoodleToast } from "@/components/doodle-toast";
import { generateId, formatCurrency, toDateOnlyString } from "@/lib/money";

const TX_TYPE_OPTIONS: Array<{
  type: TransactionType;
  label: string;
  hint: string;
}> = [
  { type: "expense", label: "Expense", hint: "Normal spending" },
  { type: "income", label: "Income", hint: "Salary / earnings" },
  { type: "given", label: "Give (Lent)", hint: "Money lent out" },
  { type: "received", label: "Receive Back", hint: "Loan returned" },
  { type: "borrowed", label: "Borrow", hint: "Money borrowed" },
  { type: "repaid", label: "Repay", hint: "Repay loan" },
];

const DEFAULT_METHODS = [
  "Cash",
  "UPI",
  "Bank Transfer",
  "Debit Card",
  "Credit Card",
  "Cheque",
  "Wallet",
  "Other",
];

const DEFAULT_CATEGORIES = [
  "FOOD_AND_DRINK",
  "RENT_AND_UTILITIES",
  "TRANSPORTATION",
  "SHOPPING",
  "ENTERTAINMENT",
  "INCOME",
  "Personal Loan",
  "Business Loan",
  "EMI",
  "Advance",
  "Rent",
  "Emergency",
  "Family",
  "Friends",
  "OTHER",
];

export function TransactionModal({
  isOpen,
  initialTx,
  defaultType = "expense",
  defaultPersonId = "",
  onClose,
}: {
  isOpen: boolean;
  initialTx?: CanonicalTransaction | null;
  defaultType?: TransactionType;
  defaultPersonId?: string;
  onClose: () => void;
}) {
  const { activePeople, activeTransactions, allocations, preferences, refreshWorkspace } =
    useWorkspace();
  const { showToast } = useDoodleToast();

  const [type, setType] = useState<TransactionType>(defaultType);
  const [personId, setPersonId] = useState<string>(defaultPersonId);
  const [amount, setAmount] = useState<string>("");
  const [currency, setCurrency] = useState<string>(preferences.currency || "INR");
  const [date, setDate] = useState<string>(() => toDateOnlyString(new Date()));
  const [dueDate, setDueDate] = useState<string>("");
  const [name, setName] = useState<string>("");
  const [paymentMethod, setPaymentMethod] = useState<string>(
    preferences.defaultPaymentMethod || "Cash"
  );
  const [customMethod, setCustomMethod] = useState<string>("");
  const [category, setCategory] = useState<string>("OTHER");
  const [customCategory, setCustomCategory] = useState<string>("");
  const [notes, setNotes] = useState<string>("");
  const [tagsText, setTagsText] = useState<string>("");
  const [refNumber, setRefNumber] = useState<string>("");
  const [priority, setPriority] = useState<PriorityLevel>("normal");
  const [recurring, setRecurring] = useState<boolean>(false);
  const [recurringInterval, setRecurringInterval] = useState<RecurringInterval>("monthly");
  const [attachments, setAttachments] = useState<Attachment[]>([]);

  // Optional inline person creation
  const [inlinePersonMode, setInlinePersonMode] = useState(false);
  const [newPersonName, setNewPersonName] = useState("");
  const [newPersonPhone, setNewPersonPhone] = useState("");

  // Optional EMI / Interest for lending
  const [enableEmi, setEnableEmi] = useState(false);
  const [interestMethod, setInterestMethod] = useState<InterestMethod>("interest_free");
  const [interestRate, setInterestRate] = useState("0");
  const [tenureMonths, setTenureMonths] = useState("6");

  // Optional explicit allocation when recording received/repaid
  const [allocateLoanId, setAllocateLoanId] = useState<string>("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setInlinePersonMode(false);
    setNewPersonName("");
    setNewPersonPhone("");
    setAllocateLoanId("");
    setEnableEmi(false);

    if (initialTx) {
      setType(initialTx.type);
      setPersonId(initialTx.personId || "");
      setAmount(String(initialTx.amount));
      setCurrency(initialTx.currency || preferences.currency || "INR");
      setDate(initialTx.date);
      setDueDate(initialTx.dueDate || "");
      setName(initialTx.name || "");
      if (DEFAULT_METHODS.includes(initialTx.paymentMethod)) {
        setPaymentMethod(initialTx.paymentMethod);
        setCustomMethod("");
      } else {
        setPaymentMethod("__custom__");
        setCustomMethod(initialTx.paymentMethod);
      }
      if (DEFAULT_CATEGORIES.includes(initialTx.category)) {
        setCategory(initialTx.category);
        setCustomCategory("");
      } else {
        setCategory("__custom__");
        setCustomCategory(initialTx.category);
      }
      setNotes(initialTx.notes || "");
      setTagsText((initialTx.tags || []).join(", "));
      setRefNumber(initialTx.refNumber || "");
      setPriority(initialTx.priority || "normal");
      setRecurring(Boolean(initialTx.recurring));
      setRecurringInterval(initialTx.recurringInterval || "monthly");
      setAttachments(initialTx.attachments || []);
    } else {
      setType(defaultType);
      setPersonId(defaultPersonId);
      setAmount("");
      setCurrency(preferences.currency || "INR");
      setDate(toDateOnlyString(new Date()));
      setDueDate("");
      setName("");
      setPaymentMethod(preferences.defaultPaymentMethod || "Cash");
      setCustomMethod("");
      setCategory(
        defaultType === "income"
          ? "INCOME"
          : defaultType === "expense"
          ? "FOOD_AND_DRINK"
          : "Personal Loan"
      );
      setCustomCategory("");
      setNotes("");
      setTagsText("");
      setRefNumber("");
      setPriority("normal");
      setRecurring(false);
      setRecurringInterval("monthly");
      setAttachments([]);
    }
  }, [isOpen, initialTx, defaultType, defaultPersonId, preferences]);

  const isLending =
    type === "given" || type === "borrowed" || type === "received" || type === "repaid";

  const openLoansForPerson = useMemo(() => {
    if (!personId || (type !== "received" && type !== "repaid")) return [];
    const targetLoanType = type === "received" ? "given" : "borrowed";
    const personTxs = activeTransactions.filter((t) => t.personId === personId);
    const { txAllocationMap } = calculateCustomerOverdue(personTxs, allocations);
    return personTxs
      .filter((t) => t.type === targetLoanType)
      .map((t) => ({
        tx: t,
        remaining: txAllocationMap.get(t.id)?.remainingAmount ?? t.amount,
      }))
      .filter((x) => x.remaining > 0);
  }, [personId, type, activeTransactions, allocations]);

  const emiPreview = useMemo(() => {
    if (!enableEmi) return 0;
    const p = Number(amount);
    const r = Number(interestRate) || 0;
    const m = parseInt(tenureMonths, 10) || 1;
    if (!Number.isFinite(p) || p <= 0) return 0;
    return calculateEMIAmount(p, r, m, interestMethod, currency);
  }, [enableEmi, amount, interestRate, tenureMonths, interestMethod, currency]);

  const recurrencePreview = useMemo(() => {
    if (!recurring) return [];
    return previewUpcomingRecurrences(date, recurringInterval, 3);
  }, [recurring, date, recurringInterval]);

  if (!isOpen) return null;

  const handleFilePick = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    const allowedTypes = new Set([
      "image/jpeg",
      "image/png",
      "image/webp",
      "application/pdf",
    ]);

    Array.from(files).forEach((file) => {
      if (!allowedTypes.has(file.type)) {
        setError(`Unsupported file type "${file.type}". Allowed: JPEG, PNG, WEBP, PDF.`);
        return;
      }
      if (file.size > 10 * 1024 * 1024) {
        setError(`"${file.name}" exceeds 10 MB limit.`);
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = reader.result as string;
        setAttachments((prev) => [
          ...prev,
          {
            id: generateId(),
            name: file.name,
            size: file.size,
            type: file.type,
            dataUrl,
            createdAt: new Date().toISOString(),
          },
        ]);
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    setError(null);

    const parsedAmt = Number(amount);
    if (!Number.isFinite(parsedAmt) || parsedAmt <= 0) {
      setError("Amount must be a positive number greater than 0.");
      return;
    }

    let resolvedPersonId = personId;
    if (isLending && inlinePersonMode) {
      if (!newPersonName.trim()) {
        setError("Enter a name for the new person.");
        return;
      }
      const created = await createOrUpdatePerson({
        name: newPersonName.trim(),
        phone: newPersonPhone.trim(),
        tags: [],
        favorite: false,
        archived: false,
      });
      resolvedPersonId = created.id;
    }

    if (isLending && !resolvedPersonId) {
      setError("Please select or create a person for this lending transaction.");
      return;
    }

    const finalMethod =
      paymentMethod === "__custom__" ? customMethod.trim() || "Cash" : paymentMethod;
    const finalCategory =
      category === "__custom__" ? customCategory.trim() || "Other" : category;
    const tags = tagsText
      .split(",")
      .map((t) => t.trim())
      .filter(Boolean);

    setSaving(true);
    try {
      const savedTx = await saveTransaction(
        {
          type,
          amount: parsedAmt,
          currency,
          personId: isLending ? resolvedPersonId : undefined,
          date,
          dueDate: dueDate || undefined,
          name: name.trim(),
          category: finalCategory,
          paymentMethod: finalMethod,
          notes: notes.trim(),
          tags,
          refNumber: refNumber.trim(),
          priority,
          recurring,
          recurringInterval: recurring ? recurringInterval : undefined,
          isInterest: false,
        },
        {
          existingId: initialTx?.id,
          attachments,
        }
      );

      if (allocateLoanId && (type === "received" || type === "repaid")) {
        const targetLoan = openLoansForPerson.find((x) => x.tx.id === allocateLoanId);
        if (targetLoan) {
          const allocAmt = Math.min(parsedAmt, targetLoan.remaining);
          if (allocAmt > 0) {
            await allocatePaymentManually(savedTx.id, targetLoan.tx.id, allocAmt);
          }
        }
      }

      if (enableEmi && (type === "given" || type === "borrowed") && resolvedPersonId) {
        await createEMIScheduleRecord({
          personId: resolvedPersonId,
          loanTxId: savedTx.id,
          principalAmount: parsedAmt,
          interestRate: Number(interestRate) || 0,
          interestMethod,
          totalInstallments: parseInt(tenureMonths, 10) || 6,
          startDate: date,
          currency,
        });
      }

      if (recurring && !initialTx) {
        await saveRecurringDefinitionRecord({
          personId: isLending ? resolvedPersonId : undefined,
          name: savedTx.name,
          txType: type === "transfer" ? "expense" : type,
          amount: savedTx.amount,
          amountMinor: savedTx.amountMinor,
          currency,
          cadence: recurringInterval,
          nextDate: previewUpcomingRecurrences(date, recurringInterval, 1)[0],
          category: finalCategory,
          paymentMethod: finalMethod,
          essential: type === "expense",
          paused: false,
          autoCreate: true,
          notes: notes.trim() || undefined,
        });
      }

      confetti({
        particleCount: 45,
        spread: 60,
        origin: { y: 0.65 },
        colors: ["#49B6E5", "#16A34A", "#D97706", "#263D5B"],
      });

      showToast(
        initialTx ? "Transaction Updated" : "Transaction Recorded",
        `${savedTx.type.toUpperCase()} · ${formatCurrency(savedTx.amount, currency)}`
      );
      refreshWorkspace();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save transaction.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
        <div onClick={onClose} className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 12 }}
          className="doodle-card relative z-10 w-full max-w-2xl max-h-[92vh] overflow-y-auto p-6 sm:p-8"
        >
          <div className="doodle-tape -top-3 left-8" />
          <div className="flex items-center justify-between border-b-2 border-dashed border-[var(--border-soft)] pb-3">
            <div>
              <h3 className="text-xl font-bold font-display">
                {initialTx ? "✎ Edit Ledger Entry" : "✎ Record Transaction"}
              </h3>
              <p className="text-xs font-hand text-[var(--muted)]">
                Supports personal income, expenses, lending, borrowing, and repayments
              </p>
            </div>
            <button type="button" onClick={onClose} className="doodle-btn h-8 w-8 p-0">
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4 font-hand">
            {/* 6 Transaction Type Pills */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {TX_TYPE_OPTIONS.map((opt) => (
                <button
                  key={opt.type}
                  type="button"
                  onClick={() => setType(opt.type)}
                  className={`p-2.5 rounded-xl border-2 text-left transition ${
                    type === opt.type
                      ? "border-[var(--border)] bg-[var(--color-primary)]/20 shadow-[2px_2px_0px_var(--border)]"
                      : "border-[var(--border-soft)] bg-[var(--surface-2)]/40 hover:bg-[var(--surface-2)]"
                  }`}
                >
                  <p className="text-xs font-bold font-display">{opt.label}</p>
                  <p className="text-[11px] text-[var(--muted)]">{opt.hint}</p>
                </button>
              ))}
            </div>

            {/* Person selector for lending types */}
            {isLending && (
              <div className="rounded-xl border-2 border-dashed border-[var(--border-soft)] p-3.5 space-y-2.5 bg-[var(--surface-2)]/40">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                    Counterparty Person *
                  </label>
                  <button
                    type="button"
                    onClick={() => setInlinePersonMode((p) => !p)}
                    className="text-xs font-bold text-[var(--color-primary)] hover:underline flex items-center gap-1"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    {inlinePersonMode ? "Select Existing" : "+ Create New Person"}
                  </button>
                </div>

                {inlinePersonMode ? (
                  <div className="grid sm:grid-cols-2 gap-2">
                    <input
                      type="text"
                      placeholder="Person Full Name *"
                      value={newPersonName}
                      onChange={(e) => setNewPersonName(e.target.value)}
                      className="doodle-input w-full text-sm"
                    />
                    <input
                      type="tel"
                      placeholder="Phone (optional)"
                      value={newPersonPhone}
                      onChange={(e) => setNewPersonPhone(e.target.value)}
                      className="doodle-input w-full text-sm"
                    />
                  </div>
                ) : (
                  <select
                    value={personId}
                    onChange={(e) => setPersonId(e.target.value)}
                    className="doodle-input w-full text-sm"
                  >
                    <option value="">-- Select Person --</option>
                    {activePeople.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} {p.phone ? `(${p.phone})` : ""}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}

            {/* Amount, Currency, Date, Due Date */}
            <div className="grid sm:grid-cols-4 gap-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Amount *
                </label>
                <input
                  required
                  type="number"
                  step="0.01"
                  min="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder="0.00"
                  className="doodle-input w-full mt-1 font-mono font-bold text-base"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Currency
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="doodle-input w-full mt-1 text-sm font-mono"
                >
                  {["INR", "USD", "EUR", "GBP", "AED", "JPY"].map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Date *
                </label>
                <input
                  required
                  type="date"
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="doodle-input w-full mt-1 text-sm"
                />
              </div>
            </div>

            {/* Description, Category, Payment Method, Due Date */}
            <div className="grid sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Description {!isLending ? "*" : "(optional)"}
                </label>
                <input
                  required={!isLending}
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={isLending ? "e.g. Short-term advance" : "e.g. Coffee, Salary"}
                  className="doodle-input w-full mt-1 text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Due Date (optional)
                </label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="doodle-input w-full mt-1 text-sm"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Category
                </label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value)}
                  className="doodle-input w-full mt-1 text-sm"
                >
                  {DEFAULT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                  <option value="__custom__">+ Custom Category</option>
                </select>
                {category === "__custom__" && (
                  <input
                    type="text"
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder="Enter custom category"
                    className="doodle-input w-full mt-1.5 text-sm"
                  />
                )}
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="doodle-input w-full mt-1 text-sm"
                >
                  {DEFAULT_METHODS.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                  <option value="__custom__">+ Custom Method</option>
                </select>
                {paymentMethod === "__custom__" && (
                  <input
                    type="text"
                    value={customMethod}
                    onChange={(e) => setCustomMethod(e.target.value)}
                    placeholder="Enter payment method"
                    className="doodle-input w-full mt-1.5 text-sm"
                  />
                )}
              </div>
            </div>

            {/* Optional Loan Allocation when recording Received / Repaid */}
            {openLoansForPerson.length > 0 && (
              <div className="rounded-xl border border-[var(--color-primary)] bg-[var(--color-primary)]/10 p-3 text-xs space-y-1.5">
                <label className="font-bold block">
                  Allocate directly to a specific open loan (or leave blank for automatic FIFO):
                </label>
                <select
                  value={allocateLoanId}
                  onChange={(e) => setAllocateLoanId(e.target.value)}
                  className="doodle-input w-full text-xs"
                >
                  <option value="">Automatic FIFO Allocation</option>
                  {openLoansForPerson.map(({ tx, remaining }) => (
                    <option key={tx.id} value={tx.id}>
                      {tx.date} — {tx.notes || tx.name} (Remaining: {formatCurrency(remaining, currency)})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Notes, Reference, Tags, Priority */}
            <div className="grid sm:grid-cols-3 gap-3">
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Reference #
                </label>
                <input
                  type="text"
                  value={refNumber}
                  onChange={(e) => setRefNumber(e.target.value)}
                  placeholder="UTR / Receipt #"
                  className="doodle-input w-full mt-1 text-sm font-mono"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Tags
                </label>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="emi, urgent"
                  className="doodle-input w-full mt-1 text-sm"
                />
              </div>
              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Priority
                </label>
                <select
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as PriorityLevel)}
                  className="doodle-input w-full mt-1 text-sm"
                >
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                Notes
              </label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Additional details..."
                className="doodle-input w-full mt-1 text-sm"
              />
            </div>

            {/* Recurring & Optional EMI toggles */}
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="rounded-xl border border-dashed border-[var(--border-soft)] p-3 space-y-2">
                <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={recurring}
                    onChange={(e) => setRecurring(e.target.checked)}
                  />
                  <RefreshCw className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                  Recurring Schedule
                </label>
                {recurring && (
                  <div className="space-y-1.5">
                    <select
                      value={recurringInterval}
                      onChange={(e) => setRecurringInterval(e.target.value as RecurringInterval)}
                      className="doodle-input w-full text-xs py-1"
                    >
                      <option value="daily">Daily</option>
                      <option value="weekly">Weekly</option>
                      <option value="monthly">Monthly</option>
                      <option value="quarterly">Quarterly</option>
                      <option value="yearly">Yearly</option>
                    </select>
                    <p className="text-[11px] font-mono text-[var(--muted)]">
                      Next: {recurrencePreview.join(", ")}
                    </p>
                  </div>
                )}
              </div>

              {(type === "given" || type === "borrowed") && !initialTx && (
                <div className="rounded-xl border border-dashed border-[var(--border-soft)] p-3 space-y-2">
                  <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
                    <input
                      type="checkbox"
                      checked={enableEmi}
                      onChange={(e) => setEnableEmi(e.target.checked)}
                    />
                    <Percent className="h-3.5 w-3.5 text-[var(--color-warning)]" />
                    Attach EMI / Interest Schedule
                  </label>
                  {enableEmi && (
                    <div className="grid grid-cols-3 gap-1.5 text-xs">
                      <select
                        value={interestMethod}
                        onChange={(e) => setInterestMethod(e.target.value as InterestMethod)}
                        className="doodle-input py-1 px-1.5 text-[11px]"
                      >
                        <option value="interest_free">0% Free</option>
                        <option value="simple">Simple</option>
                        <option value="reducing">Reducing</option>
                      </select>
                      <input
                        type="number"
                        step="0.1"
                        min="0"
                        value={interestRate}
                        onChange={(e) => setInterestRate(e.target.value)}
                        placeholder="Rate %"
                        className="doodle-input py-1 px-1.5 text-[11px]"
                      />
                      <input
                        type="number"
                        min="1"
                        max="360"
                        value={tenureMonths}
                        onChange={(e) => setTenureMonths(e.target.value)}
                        placeholder="Months"
                        className="doodle-input py-1 px-1.5 text-[11px]"
                      />
                      <p className="col-span-3 text-[11px] font-mono text-[var(--color-primary)]">
                        Est. Installment: {formatCurrency(emiPreview, currency)} / mo
                      </p>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Attachments */}
            <div className="rounded-xl border border-dashed border-[var(--border-soft)] p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold flex items-center gap-1.5">
                  <Paperclip className="h-3.5 w-3.5" /> Payment Proofs &amp; Receipts
                </span>
                <label className="doodle-btn text-xs py-1 px-2.5 cursor-pointer">
                  <Plus className="h-3 w-3 mr-1" /> Attach Image/PDF
                  <input
                    type="file"
                    multiple
                    accept="image/jpeg,image/png,image/webp,application/pdf"
                    onChange={handleFilePick}
                    className="sr-only"
                  />
                </label>
              </div>
              {attachments.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {attachments.map((att) => (
                    <span
                      key={att.id}
                      className="doodle-badge text-[11px] flex items-center gap-1.5"
                    >
                      <span className="truncate max-w-[140px]">{att.name}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setAttachments((prev) => prev.filter((a) => a.id !== att.id))
                        }
                        className="text-[var(--color-danger)]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>

            {error && (
              <p className="text-xs font-bold text-[var(--color-danger)]">{error}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="doodle-btn text-xs">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="doodle-btn doodle-btn-primary text-xs px-5"
              >
                {saving ? "Saving..." : initialTx ? "Save Changes" : "Save Entry"}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
