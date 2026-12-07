"use client";

import { useMemo, useState } from "react";
import { motion } from "framer-motion";
import {
  Users,
  UserPlus,
  Star,
  GitMerge,
  ArrowUpRight,
  ArrowDownLeft,
  Calendar,
  AlertTriangle,
} from "lucide-react";
import type { Person, CanonicalTransaction, TransactionType } from "@/lib/types";
import { useWorkspace } from "@/components/workspace-provider";
import { calculateCustomerSummary } from "@/engine/calculationEngine";
import { togglePersonFavorite } from "@/database/repository";
import { findDuplicatePersonGroups } from "@/engine/duplicatePeople";
import { formatCurrency, formatDate } from "@/lib/money";
import { useDoodleToast } from "@/components/doodle-toast";

type FilterMode =
  | "all"
  | "owe_me"
  | "i_owe"
  | "settled"
  | "overdue"
  | "favorites"
  | "archived";

type SortMode = "name_asc" | "name_desc" | "receivable_desc" | "payable_desc";

export function PeopleTab({
  onSelectPerson,
  onAddPerson,
  onOpenMerge,
  onQuickTx,
}: {
  onSelectPerson: (person: Person) => void;
  onAddPerson: () => void;
  onOpenMerge: () => void;
  onQuickTx: (opts: { type: TransactionType; personId: string }) => void;
}) {
  const { people, activeTransactions, allocations, preferences, refreshWorkspace } = useWorkspace();
  const { showToast } = useDoodleToast();

  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<FilterMode>("all");
  const [sort, setSort] = useState<SortMode>("name_asc");

  const curr = preferences.currency || "INR";
  const fmt = (v: number) => formatCurrency(v, curr, preferences.indianNumberFormat);

  const duplicateGroups = useMemo(() => findDuplicatePersonGroups(people), [people]);

  const enriched = useMemo(() => {
    const byPerson = new Map<string, CanonicalTransaction[]>();
    for (const t of activeTransactions) { if (!t.personId) continue; const list = byPerson.get(t.personId) || []; list.push(t); byPerson.set(t.personId, list); }
    return people
      .filter((p) => !p.deleted)
      .map((p) => {
        const pTxs = (byPerson.get(p.id) || [])
          .sort((a, b) => b.date.localeCompare(a.date));
        const calc = calculateCustomerSummary(pTxs, p.id, allocations, curr);
        const upcomingDue = pTxs
          .filter((t) => t.dueDate && t.status !== "settled")
          .sort((a, b) => (a.dueDate || "").localeCompare(b.dueDate || ""))[0]?.dueDate;
        const lastTx: CanonicalTransaction | undefined = pTxs[0];
        return { person: p, calc, upcomingDue, lastTx };
      });
  }, [people, activeTransactions, allocations, curr]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return enriched
      .filter(({ person, calc }) => {
        if (filter === "archived") {
          if (!person.archived) return false;
        } else if (person.archived) {
          return false;
        }

        if (filter === "owe_me" && calc.outstandingReceivable <= 0) return false;
        if (filter === "i_owe" && calc.outstandingPayable <= 0) return false;
        if (
          filter === "settled" &&
          (calc.outstandingReceivable > 0 || calc.outstandingPayable > 0)
        ) {
          return false;
        }
        if (filter === "overdue" && calc.overdueCount === 0) return false;
        if (filter === "favorites" && !person.favorite) return false;

        if (q) {
          const hit =
            person.name.toLowerCase().includes(q) ||
            (person.phone || "").toLowerCase().includes(q) ||
            (person.email || "").toLowerCase().includes(q) ||
            (person.company || "").toLowerCase().includes(q) ||
            person.tags.some((t) => t.toLowerCase().includes(q));
          if (!hit) return false;
        }
        return true;
      })
      .sort((a, b) => {
        if (sort === "name_asc") return a.person.name.localeCompare(b.person.name);
        if (sort === "name_desc") return b.person.name.localeCompare(a.person.name);
        if (sort === "receivable_desc") {
          return b.calc.outstandingReceivable - a.calc.outstandingReceivable;
        }
        return b.calc.outstandingPayable - a.calc.outstandingPayable;
      });
  }, [enriched, filter, search, sort]);

  const FILTERS: Array<{ id: FilterMode; label: string }> = [
    { id: "all", label: "All People" },
    { id: "owe_me", label: "People Who Owe Me" },
    { id: "i_owe", label: "People I Owe" },
    { id: "settled", label: "Settled" },
    { id: "overdue", label: "Overdue" },
    { id: "favorites", label: "Favorites" },
    { id: "archived", label: "Archived" },
  ];

  return (
    <div className="space-y-6 font-hand">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Users className="h-7 w-7 text-[var(--color-primary)]" />
          <div>
            <h2 className="text-3xl sm:text-4xl font-black tracking-tight font-display">
              People &amp; Ledgers
            </h2>
            <p className="text-xs font-mono text-[var(--muted)]">
              Individual counterparty accounts · click any card to open full ledger
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {duplicateGroups.length > 0 && (
            <button
              type="button"
              onClick={onOpenMerge}
              className="doodle-btn text-xs flex items-center gap-1.5 text-[var(--color-warning)]"
            >
              <GitMerge className="h-3.5 w-3.5" />
              Merge Duplicates ({duplicateGroups.length})
            </button>
          )}
          <button
            type="button"
            onClick={onAddPerson}
            className="doodle-btn doodle-btn-primary text-xs flex items-center gap-1.5 px-4 py-2"
          >
            <UserPlus className="h-4 w-4" />
            Add Person
          </button>
        </div>
      </div>

      {/* Search & Sort Controls */}
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="✎ Search name, phone, email, company, or #tag..."
          className="doodle-input flex-1 text-sm"
        />
        <select
          value={sort}
          onChange={(e) => setSort(e.target.value as SortMode)}
          className="doodle-input text-xs font-bold"
        >
          <option value="name_asc">Name (A → Z)</option>
          <option value="name_desc">Name (Z → A)</option>
          <option value="receivable_desc">Highest Receivable</option>
          <option value="payable_desc">Highest Payable</option>
        </select>
      </div>

      {/* Filter Pills */}
      <div className="flex flex-wrap gap-2">
        {FILTERS.map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setFilter(f.id)}
            className={`rounded-2xl border-2 px-3.5 py-1 text-xs font-bold transition ${
              filter === f.id
                ? "border-[var(--border)] bg-[var(--surface-2)] shadow-[2px_2px_0px_var(--border)] text-[var(--foreground)]"
                : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted)] hover:text-[var(--foreground)]"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* People Doodle Cards Grid */}
      {filtered.length === 0 ? (
        <div className="doodle-card p-12 text-center space-y-3">
          <Users className="h-10 w-10 mx-auto text-[var(--color-primary)]" />
          <h4 className="font-display text-xl font-bold">No matching contacts</h4>
          <p className="text-xs text-[var(--muted)] max-w-md mx-auto">
            Add people you lend to or borrow from to track partial payments, due dates, WhatsApp reminders, and running statements.
          </p>
          <button
            type="button"
            onClick={onAddPerson}
            className="doodle-btn doodle-btn-primary text-xs px-4 py-2"
          >
            + Add First Person
          </button>
        </div>
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map(({ person, calc, upcomingDue, lastTx }, idx) => (
            <motion.div
              key={person.id}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.2, delay: Math.min(idx * 0.03, 0.2) }}
              onClick={() => onSelectPerson(person)}
              className="doodle-card p-5 flex flex-col justify-between cursor-pointer space-y-4"
              style={{
                borderRadius:
                  idx % 2 === 0
                    ? "20px 14px 18px 16px / 16px 18px 14px 20px"
                    : "16px 20px 14px 18px / 18px 14px 20px 16px",
              }}
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <h3 className="font-display text-lg font-bold truncate">{person.name}</h3>
                      {calc.overdueCount > 0 && (
                        <span
                          className="doodle-badge text-[10px] text-[var(--color-danger)]"
                          title="Overdue payment"
                        >
                          <AlertTriangle className="h-2.5 w-2.5 mr-0.5" /> Overdue
                        </span>
                      )}
                    </div>
                    <p className="text-xs font-mono text-[var(--muted)] truncate">
                      {person.phone || person.email || person.company || "Counterparty"}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={async (e) => {
                      e.stopPropagation();
                      const updated = await togglePersonFavorite(person.id);
                      showToast(
                        updated?.favorite ? "Starred" : "Unstarred",
                        person.name
                      );
                      refreshWorkspace();
                    }}
                    className="p-1 rounded-lg hover:bg-[var(--surface-2)]"
                    aria-label="Toggle favorite"
                  >
                    <Star
                      className={`h-4 w-4 ${
                        person.favorite
                          ? "text-amber-500 fill-amber-500"
                          : "text-[var(--muted)]"
                      }`}
                    />
                  </button>
                </div>

                {/* Receivable vs Payable */}
                <div className="mt-4 grid grid-cols-2 gap-2 rounded-xl border border-dashed border-[var(--border-soft)] bg-[var(--surface-2)]/50 p-3 text-xs">
                  <div>
                    <span className="text-[10px] font-mono uppercase text-[var(--muted)] block">
                      Will Receive
                    </span>
                    <span className="font-mono text-sm font-black text-[var(--color-success)]">
                      {fmt(calc.outstandingReceivable)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] font-mono uppercase text-[var(--muted)] block">
                      Need to Pay
                    </span>
                    <span className="font-mono text-sm font-black text-[var(--color-warning)]">
                      {fmt(calc.outstandingPayable)}
                    </span>
                  </div>
                </div>

                <div className="mt-2.5 flex items-center justify-between text-[11px] font-mono text-[var(--muted)]">
                  <span>
                    {upcomingDue ? (
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="h-3 w-3" /> Due {formatDate(upcomingDue)}
                      </span>
                    ) : (
                      "No upcoming due"
                    )}
                  </span>
                  <span>
                    {lastTx ? `Last: ${formatDate(lastTx.date)}` : "No entries"}
                  </span>
                </div>
              </div>

              {/* Quick Tx Actions */}
              <div
                className="flex gap-2 pt-2 border-t border-dashed border-[var(--border-soft)]"
                onClick={(e) => e.stopPropagation()}
              >
                <button
                  type="button"
                  onClick={() => onQuickTx({ type: "given", personId: person.id })}
                  className="doodle-btn flex-1 py-1 text-xs flex items-center justify-center gap-1"
                >
                  <ArrowUpRight className="h-3 w-3" /> Give
                </button>
                <button
                  type="button"
                  onClick={() => onQuickTx({ type: "received", personId: person.id })}
                  className="doodle-btn flex-1 py-1 text-xs flex items-center justify-center gap-1"
                >
                  <ArrowDownLeft className="h-3 w-3 text-[var(--color-success)]" /> Receive
                </button>
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
