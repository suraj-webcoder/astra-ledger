import { create } from "zustand";
import type { Person, SyncConflict, SyncState, UserPreferences } from "@/lib/types";

export type AstraTabId =
  | "overview"
  | "analytics"
  | "budgets"
  | "goals"
  | "recurring"
  | "ledger"
  | "people"
  | "simulator"
  | "audit"
  | "quarantine"
  | "loans"
  | "reminders"
  | "search"
  | "reports"
  | "activity"
  | "recycle-bin"
  | "settings";

interface LedgerStoreState {
  activeTab: AstraTabId;
  setActiveTab: (tab: AstraTabId) => void;

  workspaceId: string;
  setWorkspaceId: (id: string) => void;

  isDemoMode: boolean;
  setIsDemoMode: (isDemo: boolean) => void;

  selectedPerson: Person | null;
  setSelectedPerson: (person: Person | null) => void;

  preferences: UserPreferences | null;
  setPreferences: (prefs: UserPreferences | null) => void;

  syncState: SyncState;
  setSyncState: (patch: Partial<SyncState>) => void;

  syncConflicts: SyncConflict[];
  setSyncConflicts: (conflicts: SyncConflict[]) => void;

  universalSearchQuery: string;
  setUniversalSearchQuery: (q: string) => void;
}

const initialSyncState: SyncState = {
  status: "local_only",
  lastSyncedAt: null,
  pendingCount: 0,
  failedCount: 0,
  conflictCount: 0,
  error: null,
  cloudEnabled: false,
  authMode: "local",
  ownerId: null,
  ownerEmail: null,
};

export const useLedgerStore = create<LedgerStoreState>((set) => ({
  activeTab: "overview",
  setActiveTab: (activeTab) => set({ activeTab }),

  workspaceId: "00000000-0000-4000-8000-000000000001",
  setWorkspaceId: (workspaceId) => set({ workspaceId }),

  isDemoMode: false,
  setIsDemoMode: (isDemoMode) => set({ isDemoMode }),

  selectedPerson: null,
  setSelectedPerson: (selectedPerson) => set({ selectedPerson }),

  preferences: null,
  setPreferences: (preferences) => set({ preferences }),

  syncState: initialSyncState,
  setSyncState: (patch) =>
    set((state) => ({ syncState: { ...state.syncState, ...patch } })),

  syncConflicts: [],
  setSyncConflicts: (syncConflicts) =>
    set((state) => ({
      syncConflicts,
      syncState: {
        ...state.syncState,
        conflictCount: syncConflicts.length,
        status: syncConflicts.length > 0 ? "conflict" : state.syncState.status,
      },
    })),

  universalSearchQuery: "",
  setUniversalSearchQuery: (universalSearchQuery) => set({ universalSearchQuery }),
}));
