"use client";

import { useEffect, useMemo, useState } from "react";
import { Search, Users, Receipt, Filter, X } from "lucide-react";
import { useWorkspace } from "@/components/workspace-provider";
import { performUniversalSearch } from "@/engine/searchEngine";
import { formatCurrency, formatDate } from "@/lib/money";
import type { Person, CanonicalTransaction } from "@/lib/types";
import { useLedgerStore } from "@/store/useLedgerStore";

export function UniversalSearchTab({
  onSelectPerson,
  onEditTransaction,
}: {
  onSelectPerson: (person: Person) => void;
  onEditTransaction: (tx: CanonicalTransaction) => void;
}) {
  const { people, activeTransactions, preferences } = useWorkspace();
  const query = useLedgerStore((s) => s.universalSearchQuery);
  const setQuery = useLedgerStore((s) => s.setUniversalSearchQuery);

  const [debounced, setDebounced] = useState(query);
  const [selectedTypes, setSelectedTypes] = useState<string[]>([]);
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [amountMin, setAmountMin] = useState("");
  const [amountMax, setAmountMax] = useState("");
  const [personFilter, setPersonFilter] = useState("");
  const [methodFilter, setMethodFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query), 150);
    return () => clearTimeout(t);
  }, [query]);

  const curr = preferences.currency || "INR";
  const fmt = (v: number) => formatCurrency(v, curr, preferences.indianNumberFormat);
  const personMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const uniqueMethods = useMemo(
    () => Array.from(new Set(activeTransactions.map((t) => t.paymentMethod).filter(Boolean))),
    [activeTransactions]
  );
  const uniqueCategories = useMemo(
    () => Array.from(new Set(activeTransactions.map((t) => t.category).filter(Boolean))),
    [activeTransactions]
  );

  const results = useMemo(() => {
    return performUniversalSearch(debounced, people, activeTransactions, {
      types: selectedTypes,
      statuses: selectedStatuses,
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      amountMin: amountMin ? Number(amountMin) : undefined,
      amountMax: amountMax ? Number(amountMax) : undefined,
      personId: personFilter || undefined,
      paymentMethod: methodFilter || undefined,
      category: categoryFilter || undefined,
    });
  }, [
    debounced,
    people,
    activeTransactions,
    selectedTypes,
    selectedStatuses,
    dateFrom,
    dateTo,
    amountMin,
    amountMax,
    personFilter,
    methodFilter,
    categoryFilter,
  ]);

  const toggleArr = (arr: string[], setArr: (v: string[]) => void, val: string) => {
    setArr(arr.includes(val) ? arr.filter((x) => x !== val) : [...arr, val]);
  };

  return (
    <div className="space-y-6 font-hand">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Search className="h-7 w-7 text-[var(--color-primary)]" />
          <div>
            <h2 className="text-3xl sm:text-4xl font-black font-display tracking-tight">
              Universal Smart Search
            </h2>
            <p className="text-xs font-mono text-[var(--muted)]">
              Typo-tolerant fuzzy search across people, phones, emails, amounts, ref numbers, tags, and dates
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setShowAdvanced((p) => !p)}
          className="doodle-btn text-xs flex items-center gap-1.5"
        >
          <Filter className="h-3.5 w-3.5" /> {showAdvanced ? "Hide Filters" : "Advanced Filters"}
        </button>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <input
          autoFocus
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="✎ Try 'Rahlu' (typo-tolerant), '5000', '+91', 'UPI', 'Loan', or ref #..."
          className="doodle-input w-full py-3 pl-4 pr-10 text-base"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery("")}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-[var(--muted)]"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Type & Status Chips */}
      <div className="space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {["income", "expense", "given", "borrowed", "received", "repaid"].map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => toggleArr(selectedTypes, setSelectedTypes, t)}
              className={`rounded-2xl border-2 px-3 py-1 text-xs font-bold uppercase ${
                selectedTypes.includes(t)
                  ? "border-[var(--border)] bg-[var(--color-primary)]/20"
                  : "border-[var(--border-soft)] bg-[var(--surface)] text-[var(--muted)]"
              }`}
            >
              {t}
            </button>
          ))}
          {["pending", "partial", "settled", "overdue"].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => toggleArr(selectedStatuses, setSelectedStatuses, st)}
              className={`rounded-2xl border-2 px-3 py-1 text-xs font-bold uppercase ${
                selectedStatuses.includes(st)
                  ? "border-[var(--border)] bg-[var(--color-warning)]/20"
                  : "border-[var(--border-soft)] bg-[var(--surface)] text-[var(--muted)]"
              }`}
            >
              {st}
            </button>
          ))}
        </div>

        {showAdvanced && (
          <div className="doodle-card p-4 grid sm:grid-cols-3 lg:grid-cols-6 gap-2.5 text-xs">
            <input
              type="date"
              value={dateFrom}
              onChange={(e) => setDateFrom(e.target.value)}
              className="doodle-input py-1.5 text-xs"
              title="Date From"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => setDateTo(e.target.value)}
              className="doodle-input py-1.5 text-xs"
              title="Date To"
            />
            <input
              type="number"
              placeholder="Min Amount"
              value={amountMin}
              onChange={(e) => setAmountMin(e.target.value)}
              className="doodle-input py-1.5 text-xs font-mono"
            />
            <input
              type="number"
              placeholder="Max Amount"
              value={amountMax}
              onChange={(e) => setAmountMax(e.target.value)}
              className="doodle-input py-1.5 text-xs font-mono"
            />
            <select
              value={personFilter}
              onChange={(e) => setPersonFilter(e.target.value)}
              className="doodle-input py-1.5 text-xs"
            >
              <option value="">All People</option>
              {people.filter((p) => !p.deleted).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <div className="flex gap-1.5">
              <select
                value={methodFilter}
                onChange={(e) => setMethodFilter(e.target.value)}
                className="doodle-input py-1.5 text-xs w-1/2"
              >
                <option value="">Method</option>
                {uniqueMethods.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="doodle-input py-1.5 text-xs w-1/2"
              >
                <option value="">Category</option>
                {uniqueCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}
      </div>

      {/* Results */}
      <div className="space-y-6">
        <p className="text-xs font-mono text-[var(--muted)]">
          {results.totalMatches} match{results.totalMatches === 1 ? "" : "es"} found
        </p>

        {results.people.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="font-display text-lg font-bold flex items-center gap-1.5">
              <Users className="h-4 w-4 text-[var(--color-primary)]" /> People ({results.people.length})
            </h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {results.people.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onSelectPerson(p)}
                  className="doodle-card p-3.5 text-left hover:border-[var(--color-primary)]"
                >
                  <p className="font-bold text-base">{p.name}</p>
                  <p className="text-xs font-mono text-[var(--muted)]">
                    {[p.phone, p.company, p.email].filter(Boolean).join(" · ") || "Contact"}
                  </p>
                </button>
              ))}
            </div>
          </div>
        )}

        {results.transactions.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="font-display text-lg font-bold flex items-center gap-1.5">
              <Receipt className="h-4 w-4 text-[var(--color-primary)]" /> Transactions ({results.transactions.length})
            </h3>
            <div className="doodle-card divide-y-2 divide-dashed divide-[var(--border-soft)]">
              {results.transactions.map((t) => {
                const person = t.personId ? personMap.get(t.personId) : undefined;
                return (
                  <div
                    key={t.id}
                    onClick={() => onEditTransaction(t)}
                    className="p-3.5 flex items-center justify-between gap-3 cursor-pointer hover:bg-[var(--surface-2)]/50"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="doodle-badge uppercase text-[10px]">{t.type}</span>
                        <span className="font-bold text-sm truncate">
                          {person ? `${person.name} — ` : ""}
                          {t.notes || t.name}
                        </span>
                      </div>
                      <p className="text-xs font-mono text-[var(--muted)]">
                        {formatDate(t.date)} · {t.category} · {t.paymentMethod}
                      </p>
                    </div>
                    <span className="font-mono font-black text-sm shrink-0">
                      {fmt(t.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
