"use client";

import { useMemo, useState } from "react";
import { Trash2, RotateCcw, Archive } from "lucide-react";
import { useWorkspace } from "@/components/workspace-provider";
import {
  restoreRecycleBinItem,
  permanentlyDeleteRecycleItem,
} from "@/database/repository";
import {
  formatCurrency,
  formatDate,
  daysRemainingInRecycle,
} from "@/lib/money";
import type { CanonicalTransaction, Person } from "@/lib/types";
import { useDoodleToast } from "@/components/doodle-toast";

export function RecycleBinTab() {
  const { recycleBin, preferences, refreshWorkspace } = useWorkspace();
  const { showToast } = useDoodleToast();

  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | "person" | "transaction">("all");
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  const curr = preferences.currency || "INR";
  const fmt = (v: number) => formatCurrency(v, curr, preferences.indianNumberFormat);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return recycleBin.filter((item) => {
      if (typeFilter !== "all" && item.type !== typeFilter) return false;
      if (q) {
        const data = item.itemData as Partial<Person & CanonicalTransaction>;
        const text = `${data.name || ""} ${data.notes || ""} ${data.amount || ""} ${item.type}`.toLowerCase();
        if (!text.includes(q)) return false;
      }
      return true;
    });
  }, [recycleBin, typeFilter, search]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleRestoreSelected = async () => {
    const ids = Array.from(selectedIds);
    for (const id of ids) {
      await restoreRecycleBinItem(id);
    }
    setSelectedIds(new Set());
    showToast("Items Restored", `Restored ${ids.length} item(s).`);
    refreshWorkspace();
  };

  const handleRestoreAll = async () => {
    if (!confirm(`Restore all ${recycleBin.length} deleted records?`)) return;
    for (const item of recycleBin) {
      await restoreRecycleBinItem(item.id);
    }
    setSelectedIds(new Set());
    showToast("All Restored", "All recycle bin items restored.");
    refreshWorkspace();
  };

  const handlePurgeSelected = async () => {
    const ids = Array.from(selectedIds);
    if (!confirm(`Permanently erase ${ids.length} selected item(s)? This cannot be undone.`)) return;
    for (const id of ids) {
      await permanentlyDeleteRecycleItem(id);
    }
    setSelectedIds(new Set());
    showToast("Permanently Deleted", `Erased ${ids.length} item(s) and wrote tombstones.`);
    refreshWorkspace();
  };

  const handleEmptyBin = async () => {
    if (!confirm(`Permanently empty all ${recycleBin.length} items from Recycle Bin?`)) return;
    for (const item of recycleBin) {
      await permanentlyDeleteRecycleItem(item.id);
    }
    setSelectedIds(new Set());
    showToast("Recycle Bin Emptied", "All items permanently erased.");
    refreshWorkspace();
  };

  return (
    <div className="space-y-6 font-hand">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Trash2 className="h-7 w-7 text-[var(--color-danger)]" />
          <div>
            <h2 className="text-3xl sm:text-4xl font-black font-display tracking-tight">
              30-Day Recycle Bin
            </h2>
            <p className="text-xs font-mono text-[var(--muted)]">
              Soft-deleted contacts &amp; transactions are retained for 30 days before permanent purge
            </p>
          </div>
        </div>

        {recycleBin.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {selectedIds.size > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => void handleRestoreSelected()}
                  className="doodle-btn doodle-btn-primary text-xs px-3 py-1.5"
                >
                  Restore Selected ({selectedIds.size})
                </button>
                <button
                  type="button"
                  onClick={() => void handlePurgeSelected()}
                  className="doodle-btn text-xs px-3 py-1.5 text-[var(--color-danger)]"
                >
                  Erase Selected ({selectedIds.size})
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => void handleRestoreAll()}
              className="doodle-btn text-xs px-3 py-1.5 flex items-center gap-1"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Restore All
            </button>
            <button
              type="button"
              onClick={() => void handleEmptyBin()}
              className="doodle-btn text-xs px-3 py-1.5 text-[var(--color-danger)] flex items-center gap-1"
            >
              <Trash2 className="h-3.5 w-3.5" /> Empty Bin
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="✎ Search deleted records..."
          className="doodle-input flex-1 text-sm"
        />
        <div className="flex gap-1.5">
          {(["all", "person", "transaction"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTypeFilter(t)}
              className={`doodle-btn px-3 py-1.5 text-xs capitalize ${
                typeFilter === t ? "doodle-btn-primary" : ""
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="doodle-card p-12 text-center space-y-2">
          <Archive className="h-10 w-10 mx-auto text-[var(--muted)]" />
          <h4 className="font-display text-xl font-bold">Recycle Bin is Empty</h4>
          <p className="text-xs text-[var(--muted)]">
            Deleted people and transactions stay safely recoverable here for 30 days.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const data = item.itemData as Partial<Person & CanonicalTransaction>;
            const daysLeft = daysRemainingInRecycle(item.expiresAt);
            const checked = selectedIds.has(item.id);

            return (
              <div
                key={item.id}
                className="doodle-card p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleSelect(item.id)}
                    className="mt-1"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-bold text-base truncate">
                        {data.name ||
                          `${String(data.type || "").toUpperCase()} — ${fmt(data.amount || 0)}`}
                      </span>
                      <span className="doodle-badge uppercase text-[10px]">{item.type}</span>
                    </div>
                    <p className="text-xs font-mono text-[var(--muted)] mt-0.5">
                      Deleted {formatDate(item.deletedAt)} ·{" "}
                      <span
                        className={
                          daysLeft <= 3 ? "text-[var(--color-danger)] font-bold" : ""
                        }
                      >
                        {daysLeft} day{daysLeft === 1 ? "" : "s"} remaining
                      </span>
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      await restoreRecycleBinItem(item.id);
                      showToast("Restored", "Record restored to active ledger.");
                      refreshWorkspace();
                    }}
                    className="doodle-btn text-xs py-1.5 px-3 flex items-center gap-1"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-[var(--color-primary)]" /> Restore
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      if (!confirm("Permanently erase this record?")) return;
                      await permanentlyDeleteRecycleItem(item.id);
                      showToast("Permanently Erased", "Tombstone recorded.");
                      refreshWorkspace();
                    }}
                    className="doodle-btn text-xs py-1.5 px-3 text-[var(--color-danger)] flex items-center gap-1"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Erase
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
