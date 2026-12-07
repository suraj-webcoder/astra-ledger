"use client";

import { useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { GitMerge, X, Check } from "lucide-react";
import type { Person } from "@/lib/types";
import { mergeDuplicatePeople } from "@/database/repository";
import { useDoodleToast } from "@/components/doodle-toast";

import { findDuplicatePersonGroups, type DuplicateGroup } from "@/engine/duplicatePeople";

export function DuplicateMergeModal({
  isOpen,
  people,
  onClose,
  onMerged,
}: {
  isOpen: boolean;
  people: Person[];
  onClose: () => void;
  onMerged: () => void;
}) {
  const { showToast } = useDoodleToast();
  const [selectedPrimary, setSelectedPrimary] = useState<Record<string, string>>({});
  const [merging, setMerging] = useState(false);

  const groups = useMemo(() => findDuplicatePersonGroups(people), [people]);

  if (!isOpen) return null;

  const handleMerge = async (group: DuplicateGroup) => {
    const primaryId = selectedPrimary[group.key] || group.list[0].id;
    const secondaryIds = group.list.filter((p) => p.id !== primaryId).map((p) => p.id);
    const primaryName = group.list.find((p) => p.id === primaryId)?.name || "Primary";

    if (
      !confirm(
        `Merge ${secondaryIds.length} duplicate contact(s) into "${primaryName}"?\nAll linked transactions, allocations, attachments, and EMI schedules will be transferred atomically.`
      )
    ) {
      return;
    }

    setMerging(true);
    try {
      const res = await mergeDuplicatePeople(primaryId, secondaryIds);
      showToast(
        "Contacts Merged",
        `Transferred ${res.reassignedTransactions} transactions into ${primaryName}.`
      );
      onMerged();
    } catch (err) {
      showToast("Merge Failed", err instanceof Error ? err.message : "Error", "info");
    } finally {
      setMerging(false);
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
          className="doodle-card relative z-10 w-full max-w-2xl max-h-[85vh] overflow-y-auto p-6 sm:p-8"
        >
          <div className="doodle-tape -top-3 left-8" />
          <div className="flex items-center justify-between border-b-2 border-dashed border-[var(--border-soft)] pb-4">
            <div className="flex items-center gap-2.5">
              <GitMerge className="h-5 w-5 text-[var(--color-primary)]" />
              <div>
                <h3 className="text-xl font-bold font-display">Duplicate Contact Merge</h3>
                <p className="text-xs font-hand text-[var(--muted)]">
                  Select the primary profile to keep; all financial history is preserved atomically.
                </p>
              </div>
            </div>
            <button type="button" onClick={onClose} className="doodle-btn h-8 w-8 p-0">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-5 space-y-4">
            {groups.length === 0 ? (
              <div className="py-10 text-center font-hand">
                <Check className="h-8 w-8 mx-auto text-[var(--color-success)] mb-2" />
                <p className="font-bold">No duplicate contacts detected!</p>
              </div>
            ) : (
              groups.map((g) => (
                <div
                  key={g.key}
                  className="rounded-xl border-2 border-[var(--border)] bg-[var(--surface-2)]/50 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="doodle-badge uppercase text-[10px]">
                        {g.confidence} confidence
                      </span>
                      <span className="text-xs font-hand font-bold">{g.reason}</span>
                    </div>
                    <button
                      type="button"
                      disabled={merging}
                      onClick={() => void handleMerge(g)}
                      className="doodle-btn doodle-btn-primary text-xs py-1 px-3 flex items-center gap-1.5"
                    >
                      <GitMerge className="h-3.5 w-3.5" /> Merge
                    </button>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-2.5">
                    {g.list.map((p) => {
                      const active = (selectedPrimary[g.key] || g.list[0].id) === p.id;
                      return (
                        <label
                          key={p.id}
                          className={`p-3 rounded-xl border-2 cursor-pointer text-xs font-hand ${
                            active
                              ? "border-[var(--color-primary)] bg-[var(--surface)]"
                              : "border-[var(--border-soft)] bg-[var(--surface)]/50"
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <input
                              type="radio"
                              name={`merge-${g.key}`}
                              checked={active}
                              onChange={() =>
                                setSelectedPrimary((prev) => ({ ...prev, [g.key]: p.id }))
                              }
                            />
                            <span className="font-bold text-sm">{p.name}</span>
                          </div>
                          <p className="text-[var(--muted)] mt-1">
                            {p.phone || "No phone"} · {p.email || "No email"}
                          </p>
                          {p.notes && (
                            <p className="text-[var(--muted-2)] truncate mt-0.5">{p.notes}</p>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))
            )}
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
