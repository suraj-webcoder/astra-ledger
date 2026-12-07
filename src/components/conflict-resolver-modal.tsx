"use client";

import { motion, AnimatePresence } from "framer-motion";
import { AlertTriangle, X, Check } from "lucide-react";
import { useLedgerStore } from "@/store/useLedgerStore";
import { resolveSyncConflict } from "@/database/syncEngine";
import { useDoodleToast } from "@/components/doodle-toast";

export function ConflictResolverModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const conflicts = useLedgerStore((s) => s.syncConflicts);
  const { showToast } = useDoodleToast();

  if (!isOpen) return null;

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
              <AlertTriangle className="h-5 w-5 text-[var(--color-warning)]" />
              <div>
                <h3 className="text-xl font-bold font-display text-[var(--foreground)]">
                  Sync Conflict Resolution
                </h3>
                <p className="text-xs font-hand text-[var(--muted)]">
                  Competing edits detected between this device and Supabase cloud. Choose which version to keep.
                </p>
              </div>
            </div>
            <button type="button" onClick={onClose} className="doodle-btn h-8 w-8 p-0">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="mt-5 space-y-4">
            {conflicts.length === 0 ? (
              <div className="py-10 text-center font-hand text-sm text-[var(--muted)]">
                <Check className="h-8 w-8 mx-auto text-[var(--color-success)] mb-2" />
                All synchronization conflicts are resolved!
              </div>
            ) : (
              conflicts.map((c) => (
                <div
                  key={c.id}
                  className="rounded-xl border-2 border-[var(--border)] bg-[var(--surface-2)]/60 p-4 space-y-3"
                >
                  <div className="flex items-center justify-between text-xs font-mono">
                    <span className="font-bold uppercase text-[var(--color-warning)]">
                      {c.table} · {c.recordId.slice(0, 8)}
                    </span>
                    <span className="text-[var(--muted)]">
                      Local v{c.localVersion} vs Cloud v{c.remoteVersion}
                    </span>
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3 text-xs font-hand">
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                      <p className="font-bold text-[var(--color-primary)] mb-1">This Device (Local)</p>
                      <pre className="font-mono text-[10px] whitespace-pre-wrap break-all text-[var(--foreground)]">
                        {JSON.stringify(
                          {
                            name: c.localRecord.name,
                            amount: c.localRecord.amount,
                            date: c.localRecord.date,
                            notes: c.localRecord.notes,
                            updatedAt: c.localUpdatedAt,
                          },
                          null,
                          2
                        )}
                      </pre>
                      <button
                        type="button"
                        onClick={async () => {
                          await resolveSyncConflict(c, "keep_local");
                          showToast("Conflict Resolved", "Kept local version and queued push.");
                        }}
                        className="doodle-btn doodle-btn-primary w-full mt-3 text-xs py-1.5"
                      >
                        Keep Local Version
                      </button>
                    </div>

                    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
                      <p className="font-bold text-[var(--color-success)] mb-1">Supabase Cloud</p>
                      <pre className="font-mono text-[10px] whitespace-pre-wrap break-all text-[var(--foreground)]">
                        {JSON.stringify(
                          {
                            name: c.remoteRecord.name,
                            amountMinor: c.remoteRecord.amount_minor,
                            date: c.remoteRecord.tx_date,
                            notes: c.remoteRecord.notes,
                            updatedAt: c.remoteUpdatedAt,
                          },
                          null,
                          2
                        )}
                      </pre>
                      <button
                        type="button"
                        onClick={async () => {
                          await resolveSyncConflict(c, "keep_remote");
                          showToast("Conflict Resolved", "Adopted cloud version.");
                        }}
                        className="doodle-btn w-full mt-3 text-xs py-1.5"
                      >
                        Keep Cloud Version
                      </button>
                    </div>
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
