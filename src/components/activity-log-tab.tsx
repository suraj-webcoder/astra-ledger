"use client";

import { useMemo, useState } from "react";
import { History, Shield } from "lucide-react";
import { useWorkspace } from "@/components/workspace-provider";
import { formatDate, formatTimeAgo } from "@/lib/money";

export function ActivityLogTab() {
  const { auditLogs } = useWorkspace();
  const [entityFilter, setEntityFilter] = useState<string>("all");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return auditLogs.filter((l) => {
      if (entityFilter !== "all" && l.entityType !== entityFilter) return false;
      if (q && !l.details.toLowerCase().includes(q) && !l.action.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [auditLogs, entityFilter, search]);

  return (
    <div className="space-y-6 font-hand">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <History className="h-7 w-7 text-[var(--color-primary)]" />
          <div>
            <h2 className="text-3xl sm:text-4xl font-black font-display tracking-tight">
              Activity &amp; Audit Log
            </h2>
            <p className="text-xs font-mono text-[var(--muted)]">
              Append-only chronological journal of contacts, transactions, allocations, reminders, and imports ({auditLogs.length} events)
            </p>
          </div>
        </div>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="✎ Filter activity timeline..."
          className="doodle-input flex-1 text-sm"
        />
        <select
          value={entityFilter}
          onChange={(e) => setEntityFilter(e.target.value)}
          className="doodle-input text-xs font-bold"
        >
          <option value="all">All Entities</option>
          <option value="person">People</option>
          <option value="transaction">Transactions</option>
          <option value="payment_allocation">Allocations</option>
          <option value="backup">Backups / Imports</option>
          <option value="settings">Settings</option>
          <option value="emi">EMI Schedules</option>
        </select>
      </div>

      {filtered.length === 0 ? (
        <div className="doodle-card p-12 text-center space-y-2">
          <History className="h-10 w-10 mx-auto text-[var(--color-primary)]" />
          <h4 className="font-display text-xl font-bold">No Activity Recorded Yet</h4>
          <p className="text-xs text-[var(--muted)]">
            Every contact edit, loan entry, allocation, reminder, and import will appear here chronologically.
          </p>
        </div>
      ) : (
        <div className="doodle-card p-6 divide-y-2 divide-dashed divide-[var(--border-soft)]">
          {filtered.slice(0, 200).map((log) => (
            <div key={log.id} className="py-3.5 first:pt-0 last:pb-0 flex items-start gap-3">
              <div className="h-8 w-8 rounded-full border-2 border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-center shrink-0 mt-0.5">
                <Shield className="h-4 w-4 text-[var(--color-primary)]" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="doodle-badge uppercase text-[10px]">{log.action}</span>
                  <span className="doodle-badge uppercase text-[10px]">{log.entityType}</span>
                  <span className="font-bold text-sm">{log.details}</span>
                </div>
                <p className="text-[11px] font-mono text-[var(--muted)] mt-1">
                  {formatDate(log.timestamp)} · {formatTimeAgo(log.timestamp)}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
