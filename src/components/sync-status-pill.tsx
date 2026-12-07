"use client";

import { useState } from "react";
import { RefreshCw, Cloud, CloudOff, AlertTriangle, Check, HardDrive } from "lucide-react";
import { useLedgerStore } from "@/store/useLedgerStore";
import { useWorkspace } from "@/components/workspace-provider";

export function SyncStatusPill({ onOpenConflicts }: { onOpenConflicts?: () => void }) {
  const syncState = useLedgerStore((s) => s.syncState);
  const { triggerManualSync, isDemoMode } = useWorkspace();
  const [syncingNow, setSyncingNow] = useState(false);

  const handleSync = async () => {
    if (syncingNow) return;
    if (syncState.status === "conflict" && onOpenConflicts) {
      onOpenConflicts();
      return;
    }
    setSyncingNow(true);
    await triggerManualSync();
    setSyncingNow(false);
  };

  if (isDemoMode) {
    return (
      <span className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[10px] uppercase font-bold text-[var(--color-primary)] bg-[var(--surface-2)] px-2.5 py-0.5 rounded-full border border-[var(--border)]">
        <span className="h-1.5 w-1.5 rounded-full bg-[var(--color-primary)] animate-pulse" />
        Demo
      </span>
    );
  }

  let label = "Local Only";
  let dotClass = "bg-[#49B6E5]";
  let Icon = HardDrive;

  switch (syncState.status) {
    case "synced":
      label = "Synced";
      dotClass = "bg-[#16A34A]";
      Icon = Check;
      break;
    case "syncing":
      label = "Syncing";
      dotClass = "bg-[#49B6E5] animate-ping";
      Icon = RefreshCw;
      break;
    case "online":
      label = "Online";
      dotClass = "bg-[#16A34A]";
      Icon = Cloud;
      break;
    case "offline":
      label = "Offline";
      dotClass = "bg-[#D97706]";
      Icon = CloudOff;
      break;
    case "pending":
      label = `Pending (${syncState.pendingCount || 1})`;
      dotClass = "bg-[#D97706]";
      Icon = RefreshCw;
      break;
    case "failed":
      label = `Failed (${syncState.failedCount || 1})`;
      dotClass = "bg-[#DC2626]";
      Icon = AlertTriangle;
      break;
    case "conflict":
      label = `Conflict (${syncState.conflictCount})`;
      dotClass = "bg-[#DC2626] animate-pulse";
      Icon = AlertTriangle;
      break;
    default:
      label = "Local Only";
      dotClass = "bg-[#49B6E5]";
      Icon = HardDrive;
  }

  return (
    <button
      type="button"
      onClick={() => void handleSync()}
      title={
        syncState.error
          ? `${label}: ${syncState.error} (Click to retry)`
          : syncState.lastSyncedAt
          ? `${label} · Last sync: ${new Date(syncState.lastSyncedAt).toLocaleTimeString()} (Click to sync)`
          : `${label} · Offline-first IndexedDB active`
      }
      className="hidden sm:inline-flex items-center gap-1.5 font-mono text-[10px] uppercase font-bold text-[var(--foreground)] bg-[var(--surface-2)] px-2.5 py-0.5 rounded-full border border-[var(--border)] hover:border-[var(--color-primary)] transition-colors cursor-pointer"
    >
      <span className={`h-1.5 w-1.5 rounded-full ${dotClass}`} />
      <Icon className={`h-2.5 w-2.5 ${syncState.status === "syncing" ? "animate-spin" : ""}`} />
      <span>{label}</span>
    </button>
  );
}
