"use client";

import { useState, useMemo } from "react";
import { motion, AnimatePresence } from "framer-motion";
import {
  Plus,
  Sparkles,
  X,
  Check,
  ArrowDownRight,
  ArrowUpRight,
  Wand2,
  Users,
  AlertCircle,
} from "lucide-react";
import confetti from "canvas-confetti";
import { startCase } from "@/lib/finance";
import { parseQuickAddCommand, type QuickAddParsedResult } from "@/lib/quick-add";
import { saveTransaction, createOrUpdatePerson } from "@/database/repository";
import { useWorkspace } from "@/components/workspace-provider";
import type { TransactionType } from "@/lib/types";

const CATEGORIES = [
  "FOOD_AND_DRINK",
  "TRANSPORTATION",
  "RENT_AND_UTILITIES",
  "SHOPPING",
  "ENTERTAINMENT",
  "INCOME",
  "Personal Loan",
  "OTHER",
] as const;

const PAYMENT_METHODS = ["Cash", "UPI", "Bank Transfer", "Debit Card", "Credit Card", "Cheque", "Wallet"];

const LENDING_TYPES = new Set<TransactionType>(["given", "borrowed", "received", "repaid"]);

interface QuickAddModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  quickExamples?: string[];
  initialType?: TransactionType;
}

export function QuickAddModal({
  isOpen,
  onClose,
  onSuccess,
  quickExamples = [],
  initialType = "expense",
}: QuickAddModalProps) {
  const { activePeople, preferences, refreshWorkspace } = useWorkspace();
  const [mode, setMode] = useState<"ai" | "manual">("ai");
  const [nlpInput, setNlpInput] = useState("");
  const [parsedPreview, setParsedPreview] = useState<QuickAddParsedResult | null>(null);
  const [previewPersonId, setPreviewPersonId] = useState<string>("");

  // Manual fields
  const [name, setName] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState("");
  const [category, setCategory] = useState<string>(CATEGORIES[0]);
  const [type, setType] = useState<TransactionType>(initialType);
  const [personId, setPersonId] = useState<string>("");
  const [newPersonName, setNewPersonName] = useState("");
  const [paymentMethod, setPaymentMethod] = useState(preferences.defaultPaymentMethod || "Cash");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const examples = useMemo(() => {
    const base = quickExamples.length > 0 ? quickExamples : [
      "Spent 420 on Coffee today",
      "Salary 85000 bank transfer",
      "Lent 5000 to Rahul via UPI",
      "Received 2000 from Rahul",
      "Borrowed 10000 from Amit",
    ];
    return base.slice(0, 6);
  }, [quickExamples]);

  const handleNlpChange = (val: string) => {
    setNlpInput(val);
    setError(null);
    if (!val.trim()) {
      setParsedPreview(null);
      setPreviewPersonId("");
      return;
    }
    const parsed = parseQuickAddCommand(val);
    setParsedPreview(parsed);
    if (parsed?.personName) {
      const matched = activePeople.find(
        (p) => p.name.toLowerCase() === parsed.personName?.toLowerCase()
      );
      setPreviewPersonId(matched?.id || "__new__");
    } else {
      setPreviewPersonId("");
    }
  };

  const resolveOrCreatePersonId = async (selectedId: string, fallbackName?: string): Promise<string | undefined> => {
    if (selectedId && selectedId !== "__new__") return selectedId;
    const targetName = (fallbackName || "").trim();
    if (!targetName) return undefined;
    const existing = activePeople.find((p) => p.name.toLowerCase() === targetName.toLowerCase());
    if (existing) return existing.id;
    const created = await createOrUpdatePerson({
      name: targetName,
      tags: [],
      favorite: false,
      archived: false,
    });
    return created.id;
  };

  const handleNlpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nlpInput.trim() || loading) return;

    const target = parsedPreview || parseQuickAddCommand(nlpInput);
    if (!target) {
      setError("Could not detect an amount. Try e.g. 'Spent 420 on Coffee today' or 'Lent 5000 to Rahul'.");
      return;
    }

    if (LENDING_TYPES.has(target.type) && !previewPersonId && !target.personName) {
      setError("Please choose or create a person for lending transactions.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      let resolvedPersonId: string | undefined;
      if (LENDING_TYPES.has(target.type)) {
        resolvedPersonId = await resolveOrCreatePersonId(previewPersonId, target.personName);
        if (!resolvedPersonId) {
          setError("Please specify a person name for this lending transaction.");
          setLoading(false);
          return;
        }
      }

      await saveTransaction(
        {
          type: target.type,
          amount: target.amount,
          currency: preferences.currency || "INR",
          personId: resolvedPersonId,
          date: target.date,
          dueDate: target.dueDate,
          name: target.name,
          category: target.primaryCategory,
          paymentMethod: target.paymentMethod || preferences.defaultPaymentMethod || "Cash",
          notes: target.notes,
          tags: LENDING_TYPES.has(target.type) ? ["lending", "quick-add"] : ["quick-add"],
          priority: "normal",
          recurring: false,
          isInterest: false,
        },
        { source: "quick-add" }
      );

      confetti({
        particleCount: 60,
        spread: 70,
        origin: { y: 0.6 },
        colors: ["#49B6E5", "#16A34A", "#D97706", "#263D5B"],
      });

      setNlpInput("");
      setParsedPreview(null);
      setPreviewPersonId("");
      setLoading(false);
      await refreshWorkspace();
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save entry.");
      setLoading(false);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedAmount = Number(amount);
    if (!name.trim() || !Number.isFinite(parsedAmount) || parsedAmount <= 0) {
      setError("Please specify a valid description and positive amount.");
      return;
    }

    const isLending = LENDING_TYPES.has(type);
    if (isLending && !personId && !newPersonName.trim()) {
      setError("Select or create a person for lending / borrowing entries.");
      return;
    }

    setLoading(true);
    setError(null);

    try {
      let resolvedPersonId: string | undefined;
      if (isLending) {
        resolvedPersonId = await resolveOrCreatePersonId(personId, newPersonName);
      }

      await saveTransaction(
        {
          type,
          amount: parsedAmount,
          currency: preferences.currency || "INR",
          personId: resolvedPersonId,
          date,
          dueDate: dueDate || undefined,
          name: name.trim(),
          category: isLending && category === "FOOD_AND_DRINK" ? "Personal Loan" : category,
          paymentMethod,
          notes: name.trim(),
          tags: isLending ? ["lending"] : [],
          priority: "normal",
          recurring: false,
          isInterest: false,
        },
        { source: "manual" }
      );

      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.6 },
        colors: ["#49B6E5", "#16A34A", "#D97706"],
      });

      setName("");
      setAmount("");
      setDueDate("");
      setNewPersonName("");
      setLoading(false);
      await refreshWorkspace();
      onSuccess();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save entry.");
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 sm:p-6">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/40 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            transition={{ type: "spring", stiffness: 350, damping: 28 }}
            className="doodle-card relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 sm:p-8"
          >
            <div className="doodle-tape -top-3 left-8" />

            {/* Header */}
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-[var(--border)] bg-[var(--surface-2)] text-[var(--color-primary)] shadow-[2px_2px_0px_var(--border)]">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-xl font-bold font-serif text-[var(--foreground)]">
                    ✎ Astra Quick-Add
                  </h3>
                  <p className="text-xs font-serif text-[var(--muted)]">
                    Add expenses, income, or lending entries offline-first
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="doodle-btn flex h-8 w-8 items-center justify-center p-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Mode Switcher */}
            <div className="mt-6 flex rounded-xl border-2 border-[var(--border)] bg-[var(--surface-2)] p-1 shadow-[2px_2px_0px_var(--border)]">
              <button
                type="button"
                onClick={() => setMode("ai")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition font-serif ${
                  mode === "ai"
                    ? "bg-[var(--surface)] text-[var(--foreground)] border-2 border-[var(--border)] shadow-[1px_1px_0px_var(--border)]"
                    : "text-[var(--muted)] hover:text-[var(--foreground)]"
                }`}
              >
                <Wand2 className="h-3.5 w-3.5 text-[var(--color-primary)]" />
                Smart Quick-Add (NLP)
              </button>
              <button
                type="button"
                onClick={() => setMode("manual")}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-2 text-xs font-bold transition font-serif ${
                  mode === "manual"
                    ? "bg-[var(--surface)] text-[var(--foreground)] border-2 border-[var(--border)] shadow-[1px_1px_0px_var(--border)]"
                    : "text-[var(--muted)] hover:text-[var(--foreground)]"
                }`}
              >
                <Plus className="h-3.5 w-3.5" />
                Structured Form
              </button>
            </div>

            {/* NLP Mode */}
            {mode === "ai" ? (
              <form onSubmit={handleNlpSubmit} className="mt-5 space-y-4 font-serif">
                <div>
                  <label className="text-xs font-bold uppercase tracking-wider text-[var(--color-secondary)]">
                    Describe in Plain English
                  </label>
                  <div className="relative mt-2">
                    <input
                      autoFocus
                      type="text"
                      placeholder="e.g. Spent 420 on Coffee today or Lent 5000 to Rahul"
                      value={nlpInput}
                      onChange={(e) => handleNlpChange(e.target.value)}
                      className="doodle-input w-full pr-28 text-sm"
                    />
                    <button
                      type="submit"
                      disabled={!nlpInput.trim() || loading}
                      className="doodle-btn doodle-btn-primary absolute right-1.5 top-1.5 h-9 px-3 text-xs font-bold uppercase disabled:opacity-40"
                    >
                      {loading ? "Adding..." : "Execute ✎"}
                    </button>
                  </div>
                </div>

                {/* Live Editable Parsed Preview */}
                {parsedPreview && (
                  <motion.div
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="rounded-xl border-2 border-dashed border-[var(--color-primary)] bg-[var(--color-primary)]/10 p-3.5 text-xs font-serif space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--color-primary)]">
                        <Check className="h-3.5 w-3.5" />
                        Detected Attributes (Editable)
                      </span>
                      {parsedPreview.ambiguous && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-500">
                          <AlertCircle className="h-3 w-3" /> Confirm Type
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={parsedPreview.type}
                        onChange={(e) =>
                          setParsedPreview((prev) =>
                            prev ? { ...prev, type: e.target.value as TransactionType, ambiguous: false } : null
                          )
                        }
                        className="doodle-input py-1 px-2 text-xs font-bold"
                      >
                        <option value="expense">Expense (-Cash)</option>
                        <option value="income">Income (+Cash)</option>
                        <option value="given">Lent / Given (-Cash)</option>
                        <option value="borrowed">Borrowed (+Cash)</option>
                        <option value="received">Repayment Received (+Cash)</option>
                        <option value="repaid">Loan Repaid (-Cash)</option>
                      </select>

                      <input
                        type="number"
                        step="0.01"
                        value={parsedPreview.amount}
                        onChange={(e) =>
                          setParsedPreview((prev) =>
                            prev ? { ...prev, amount: Number(e.target.value) || prev.amount } : null
                          )
                        }
                        className="doodle-input py-1 px-2 font-mono text-xs font-bold"
                      />
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[var(--foreground)]">
                      <span className="font-bold">{parsedPreview.name}</span>
                      <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 font-mono">
                        {parsedPreview.paymentMethod}
                      </span>
                      <span className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5">
                        {startCase(parsedPreview.primaryCategory)}
                      </span>
                      {parsedPreview.dueDate && (
                        <span className="rounded-full border border-[var(--border)] bg-amber-500/15 px-2.5 py-0.5 font-mono">
                          Due {parsedPreview.dueDate}
                        </span>
                      )}
                    </div>

                    {LENDING_TYPES.has(parsedPreview.type) && (
                      <div className="flex items-center gap-2 pt-1">
                        <Users className="h-3.5 w-3.5 text-[var(--color-primary)] shrink-0" />
                        <select
                          value={previewPersonId}
                          onChange={(e) => setPreviewPersonId(e.target.value)}
                          className="doodle-input flex-1 py-1 px-2 text-xs"
                        >
                          <option value="">Select person...</option>
                          {parsedPreview.personName &&
                            !activePeople.some(
                              (p) => p.name.toLowerCase() === parsedPreview.personName?.toLowerCase()
                            ) && (
                              <option value="__new__">
                                + Create &quot;{parsedPreview.personName}&quot;
                              </option>
                            )}
                          {activePeople.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    )}
                  </motion.div>
                )}

                {/* Quick Examples */}
                {examples.length > 0 && (
                  <div className="pt-2">
                    <p className="text-xs uppercase font-bold tracking-wider text-[var(--muted)] font-serif">
                      Try Examples:
                    </p>
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {examples.map((ex) => (
                        <button
                          key={ex}
                          type="button"
                          onClick={() => handleNlpChange(ex)}
                          className="doodle-badge cursor-pointer hover:border-[var(--color-primary)] text-xs"
                        >
                          ✎ {ex}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </form>
            ) : (
              /* Structured Manual Form */
              <form onSubmit={handleManualSubmit} className="mt-5 space-y-4 font-serif">
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="sm:col-span-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-[var(--color-secondary)]">
                      Transaction Type
                    </label>
                    <div className="mt-1.5 grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: "expense", label: "Expense" },
                          { id: "income", label: "Income" },
                          { id: "given", label: "Lent" },
                          { id: "borrowed", label: "Borrowed" },
                          { id: "received", label: "Received" },
                          { id: "repaid", label: "Repaid" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setType(opt.id)}
                          className={`flex items-center justify-center gap-1 rounded-xl border-2 px-2 py-1.5 text-xs font-bold transition ${
                            type === opt.id
                              ? "border-[var(--border)] bg-[var(--color-primary)]/20 text-[var(--foreground)] shadow-[2px_2px_0px_var(--border)]"
                              : "border-[var(--border-soft)] bg-[var(--surface-2)] text-[var(--muted)]"
                          }`}
                        >
                          {opt.id === "income" || opt.id === "received" || opt.id === "borrowed" ? (
                            <ArrowDownRight className="h-3 w-3 text-[var(--color-success)]" />
                          ) : (
                            <ArrowUpRight className="h-3 w-3 text-[var(--color-danger)]" />
                          )}
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {LENDING_TYPES.has(type) && (
                    <div className="sm:col-span-2 grid gap-2 sm:grid-cols-2">
                      <div>
                        <label className="text-xs font-bold uppercase tracking-wider text-[var(--color-secondary)]">
                          Person
                        </label>
                        <select
                          value={personId}
                          onChange={(e) => setPersonId(e.target.value)}
                          className="doodle-input mt-1.5 w-full text-xs"
                        >
                          <option value="">-- New Person --</option>
                          {activePeople.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      {!personId && (
                        <div>
                          <label className="text-xs font-bold uppercase tracking-wider text-[var(--color-secondary)]">
                            New Person Name
                          </label>
                          <input
                            placeholder="e.g. Rahul"
                            value={newPersonName}
                            onChange={(e) => setNewPersonName(e.target.value)}
                            className="doodle-input mt-1.5 w-full text-xs"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="sm:col-span-2">
                    <label className="text-xs font-bold uppercase tracking-wider text-[var(--color-secondary)]">
                      Title / Description
                    </label>
                    <input
                      required
                      placeholder="e.g. Grocery Run at Zepto"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="doodle-input mt-1.5 w-full text-sm font-sans"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-[var(--color-secondary)]">
                      Amount ({preferences.currency || "INR"})
                    </label>
                    <input
                      required
                      type="number"
                      step="0.01"
                      min="0.01"
                      placeholder="e.g. 1250"
                      value={amount}
                      onChange={(e) => setAmount(e.target.value)}
                      className="doodle-input mt-1.5 w-full font-mono text-sm font-bold"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-[var(--color-secondary)]">
                      Date
                    </label>
                    <input
                      required
                      type="date"
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="doodle-input mt-1.5 w-full font-mono text-xs"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-[var(--color-secondary)]">
                      Category
                    </label>
                    <select
                      value={category}
                      onChange={(e) => setCategory(e.target.value)}
                      className="doodle-input mt-1.5 w-full text-xs font-serif"
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {startCase(c)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-xs font-bold uppercase tracking-wider text-[var(--color-secondary)]">
                      Payment Method
                    </label>
                    <select
                      value={paymentMethod}
                      onChange={(e) => setPaymentMethod(e.target.value)}
                      className="doodle-input mt-1.5 w-full text-xs font-serif"
                    >
                      {PAYMENT_METHODS.map((pm) => (
                        <option key={pm} value={pm}>
                          {pm}
                        </option>
                      ))}
                    </select>
                  </div>

                  {LENDING_TYPES.has(type) && (
                    <div className="sm:col-span-2">
                      <label className="text-xs font-bold uppercase tracking-wider text-[var(--color-secondary)]">
                        Due Date (Optional)
                      </label>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="doodle-input mt-1.5 w-full font-mono text-xs"
                      />
                    </div>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="doodle-btn doodle-btn-primary mt-4 w-full disabled:opacity-40"
                >
                  {loading ? "Writing Ledger Entry..." : "Confirm & Save Entry ✎"}
                </button>
              </form>
            )}

            {error && (
              <p className="mt-3 text-center text-xs font-bold text-[var(--color-danger)] font-serif">
                {error}
              </p>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
