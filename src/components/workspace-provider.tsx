"use client";

import React, { createContext, useContext, useEffect, useMemo, useState, useCallback } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import {
  getActiveDb,
  getWorkspaceDb,
  getActiveWorkspaceId,
  resolveInitialWorkspaceId,
  setActiveIdentity,
  initializeWorkspaceDb,
  DEFAULT_LOCAL_WORKSPACE_ID,
  DEMO_WORKSPACE_ID,
  DEFAULT_PREFERENCES,
  broadcastWorkspaceChange,
} from "@/database/dexie";
import { seedIsolatedDemoWorkspace, clearDemoWorkspace } from "@/database/demo-seed";
import {
  syncWorkspaceWithCloud,
  triggerSyncAfterChange,
} from "@/database/syncEngine";
import { isSupabaseConfigured } from "@/lib/supabase/client";
import { generateDueRecurringOccurrences } from "@/engine/calculationEngine";
import { buildReactiveDashboardState } from "@/lib/dashboard-adapter";
import { buildDashboardData, type DashboardData } from "@/lib/finance";
import { useLedgerStore } from "@/store/useLedgerStore";
import type {
  Workspace,
  Person,
  CanonicalTransaction,
  PaymentAllocation,
  EMISchedule,
  EMIInstallment,
  RecurringDefinition,
  BudgetRecord,
  GoalRecord,
  QuarantineRecord,
  SavedSimulation,
  CategoryRecord,
  PaymentMethodRecord,
  AuditLog,
  RecycleItem,
  UserPreferences,
  CalculationSummary,
  CashflowSummary,
} from "@/lib/types";
import { toDateOnlyString } from "@/lib/money";

interface WorkspaceContextValue {
  ready: boolean;
  startupError: string | null;
  workspaceId: string;
  isDemoMode: boolean;
  workspace: Workspace | undefined;
  preferences: UserPreferences;
  people: Person[];
  activePeople: Person[];
  transactions: CanonicalTransaction[];
  activeTransactions: CanonicalTransaction[];
  allocations: PaymentAllocation[];
  emiSchedules: EMISchedule[];
  emiInstallments: EMIInstallment[];
  recurringDefinitions: RecurringDefinition[];
  budgets: BudgetRecord[];
  goals: GoalRecord[];
  quarantineItems: QuarantineRecord[];
  savedSimulations: SavedSimulation[];
  categories: CategoryRecord[];
  paymentMethods: PaymentMethodRecord[];
  auditLogs: AuditLog[];
  recycleBin: RecycleItem[];
  dashboardData: DashboardData;
  lendingSummary: CalculationSummary;
  cashflowSummary: CashflowSummary;
  switchDemoMode: (enableDemo: boolean) => Promise<void>;
  triggerManualSync: () => Promise<void>;
  refreshWorkspace: () => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function WorkspaceProvider({
  children,
  initialServerData,
}: {
  children: React.ReactNode;
  initialServerData?: DashboardData;
}) {
  const safeInitialData = useMemo(
    () =>
      initialServerData ??
      buildDashboardData({
        mode: "live",
        accounts: [],
        transactions: [],
        budgets: [],
        goals: [],
        recurringItems: [],
        manualEntryCount: 0,
        ledgerHints: { demoMode: false, openingBalance: 0 },
      }),
    [initialServerData]
  );
  const [ready, setReady] = useState(false);
  const [startupError, setStartupError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  const workspaceId = useLedgerStore((s) => s.workspaceId);
  const setWorkspaceId = useLedgerStore((s) => s.setWorkspaceId);
  const isDemoMode = useLedgerStore((s) => s.isDemoMode);
  const setIsDemoMode = useLedgerStore((s) => s.setIsDemoMode);
  const setPreferences = useLedgerStore((s) => s.setPreferences);
  const setSyncState = useLedgerStore((s) => s.setSyncState);

  // Initialize local IndexedDB workspace + background anonymous cloud session
  useEffect(() => {
    let cancelled = false;

    async function boot() {
      let savedDemo = false;
      try { savedDemo = localStorage.getItem("astra_demo_mode") === "1"; } catch { /* storage denied */ }
      const targetWs = savedDemo ? DEMO_WORKSPACE_ID : await resolveInitialWorkspaceId();
      if (cancelled) return;

      setActiveIdentity(targetWs, savedDemo ? "demo" : "local");
      setWorkspaceId(targetWs);
      setIsDemoMode(savedDemo);

      if (savedDemo) {
        await seedIsolatedDemoWorkspace();
      } else {
        await initializeWorkspaceDb(targetWs, "local");
      }

      const activeDb = getActiveDb();
      const prefs = await activeDb.preferences.get("user_preferences");
      if (prefs && !cancelled) {
        setPreferences(prefs);
      }

      // Generate any due autoCreate recurring occurrences idempotently
      const defs = await activeDb.recurringDefinitions.toArray();
      const txs = defs.some(d => !d.deleted && !d.paused && d.autoCreate)
        ? await activeDb.transactions.toArray() : [];
      const { generated, updatedDefinitions } = generateDueRecurringOccurrences(
        defs,
        txs,
        toDateOnlyString(new Date()),
        targetWs
      );
      if (generated.length > 0) {
        await activeDb.transactions.bulkPut(generated);
        for (const upd of updatedDefinitions) {
          await activeDb.recurringDefinitions.update(upd.id, { nextDate: upd.nextDate });
        }
      }

      if (!cancelled) {
        setReady(true);
        setTick((t) => t + 1);
      }

      // Sync is not a prerequisite for rendering or accepting local edits.
      if (!cancelled && !savedDemo && isSupabaseConfigured()) {
        setSyncState({ cloudEnabled: true, status: navigator.onLine ? "online" : "offline" });
        if (navigator.onLine && prefs?.autoSync !== false) {
          window.setTimeout(() => {
            if (!cancelled && getActiveWorkspaceId() === targetWs) void syncWorkspaceWithCloud();
          }, 800);
        }
      } else if (!cancelled) {
        setSyncState({ cloudEnabled: false, authMode: "local", status: "local_only" });
      }
    }

    void boot().catch((error: unknown) => {
      if (!cancelled) setStartupError(error instanceof Error ? error.message : "Unable to open local storage.");
    });
    return () => {
      cancelled = true;
    };
  }, [setWorkspaceId, setIsDemoMode, setPreferences, setSyncState]);

  // Listen to cross-tab BroadcastChannel & online/offline transitions
  useEffect(() => {
    const onOnline = () => {
      if (isSupabaseConfigured() && getActiveWorkspaceId() !== DEMO_WORKSPACE_ID) {
        setSyncState({ status: "online" });
        void syncWorkspaceWithCloud();
      }
    };
    const onOffline = () => {
      if (isSupabaseConfigured()) {
        setSyncState({ status: "offline" });
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      bc = new BroadcastChannel("astra_ledger_events");
      bc.onmessage = (ev) => {
        if (ev.data?.workspaceId === getActiveWorkspaceId() && ev.data?.event === "workspace_switched") {
          setTick((t) => t + 1);
        }
      };
    }

    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
      if (bc) bc.close();
    };
  }, [setSyncState]);

  const db = useMemo(() => getWorkspaceDb(workspaceId), [workspaceId]);

  const workspace = useLiveQuery(
    () => (ready ? db.workspaces.get(workspaceId) : undefined),
    [ready, db, workspaceId, tick]
  );
  const rawPreferences = useLiveQuery(
    () => (ready ? db.preferences.get("user_preferences") : undefined),
    [ready, db, workspaceId, tick]
  );
  const rawPeople = useLiveQuery(
    () => (ready ? db.people.toArray() : []),
    [ready, db, workspaceId, tick]
  );
  const people = useMemo(() => rawPeople ?? [], [rawPeople]);

  const rawTransactions = useLiveQuery(
    () => (ready ? db.transactions.toArray() : []),
    [ready, db, workspaceId, tick]
  );
  const transactions = useMemo(() => rawTransactions ?? [], [rawTransactions]);

  const rawAllocations = useLiveQuery(
    () => (ready ? db.paymentAllocations.toArray() : []),
    [ready, db, workspaceId, tick]
  );
  const allocations = useMemo(() => rawAllocations ?? [], [rawAllocations]);

  const emiSchedules =
    useLiveQuery(() => (ready ? db.emiSchedules.toArray() : []), [ready, db, workspaceId, tick]) ?? [];
  const emiInstallments =
    useLiveQuery(() => (ready ? db.emiInstallments.toArray() : []), [ready, db, workspaceId, tick]) ?? [];

  const rawRecurringDefinitions = useLiveQuery(
    () => (ready ? db.recurringDefinitions.toArray() : []),
    [ready, db, workspaceId, tick]
  );
  const recurringDefinitions = useMemo(
    () => rawRecurringDefinitions ?? [],
    [rawRecurringDefinitions]
  );

  const rawBudgets = useLiveQuery(
    () => (ready ? db.budgets.toArray() : []),
    [ready, db, workspaceId, tick]
  );
  const budgets = useMemo(() => rawBudgets ?? [], [rawBudgets]);

  const rawGoals = useLiveQuery(
    () => (ready ? db.goals.toArray() : []),
    [ready, db, workspaceId, tick]
  );
  const goals = useMemo(() => rawGoals ?? [], [rawGoals]);

  const quarantineItems =
    useLiveQuery(() => (ready ? db.quarantineItems.toArray() : []), [ready, db, workspaceId, tick]) ?? [];
  const savedSimulations =
    useLiveQuery(() => (ready ? db.savedSimulations.toArray() : []), [ready, db, workspaceId, tick]) ?? [];
  const categories =
    useLiveQuery(() => (ready ? db.categories.toArray() : []), [ready, db, workspaceId, tick]) ?? [];
  const paymentMethods =
    useLiveQuery(() => (ready ? db.paymentMethods.toArray() : []), [ready, db, workspaceId, tick]) ?? [];
  const auditLogs =
    useLiveQuery(
      () => (ready ? db.auditLogs.orderBy("timestamp").reverse().toArray() : []),
      [ready, db, workspaceId, tick]
    ) ?? [];
  const recycleBin =
    useLiveQuery(() => (ready ? db.recycleBin.toArray() : []), [ready, db, workspaceId, tick]) ?? [];

  const preferences: UserPreferences = useMemo(
    () =>
      rawPreferences || {
        id: "user_preferences",
        workspaceId,
        ...DEFAULT_PREFERENCES,
      },
    [rawPreferences, workspaceId]
  );

  useEffect(() => {
    if (rawPreferences) {
      setPreferences(rawPreferences);
    }
  }, [rawPreferences, setPreferences]);

  const activePeople = useMemo(
    () => people.filter((p) => !p.deleted && !p.archived),
    [people]
  );
  const activeTransactions = useMemo(
    () => transactions.filter((t) => !t.deleted),
    [transactions]
  );

  const computed = useMemo(() => {
    if (!ready) {
      return {
        dashboardData: safeInitialData,
        lendingSummary: {
          currency: preferences.currency || "INR",
          given: 0,
          received: 0,
          borrowed: 0,
          repaid: 0,
          totalReceivable: 0,
          totalPayable: 0,
          advanceReceived: 0,
          advancePaid: 0,
          pendingGiven: 0,
          pendingBorrowed: 0,
          net: 0,
          adjustedNet: 0,
          overdueCount: 0,
          overdueAmount: 0,
          overdueReceivable: 0,
          overduePayable: 0,
          activeLoansCount: 0,
          settledLoansCount: 0,
          totalPeopleCount: 0,
        },
        cashflowSummary: {
          currency: preferences.currency || "INR",
          openingCash: 0,
          normalIncome: 0,
          normalExpense: 0,
          lendingGiven: 0,
          lendingReceived: 0,
          lendingBorrowed: 0,
          lendingRepaid: 0,
          interestIncome: 0,
          interestExpense: 0,
          currentCashBalance: 0,
        },
      };
    }

    return buildReactiveDashboardState({
      workspace,
      people,
      transactions,
      allocations,
      budgets,
      goals,
      recurringDefinitions,
      isDemoMode,
      currency: preferences.currency || "INR",
    });
  }, [
    ready,
    safeInitialData,
    workspace,
    people,
    transactions,
    allocations,
    budgets,
    goals,
    recurringDefinitions,
    isDemoMode,
    preferences.currency,
  ]);

  const switchDemoMode = async (enableDemo: boolean) => {
    if (typeof window !== "undefined") {
      localStorage.setItem("astra_demo_mode", enableDemo ? "1" : "0");
    }
    if (enableDemo) {
      setActiveIdentity(DEMO_WORKSPACE_ID, "demo");
      await seedIsolatedDemoWorkspace();
      setWorkspaceId(DEMO_WORKSPACE_ID);
      setIsDemoMode(true);
    } else {
      const realWs = await resolveInitialWorkspaceId();
      const safeRealWs = realWs === DEMO_WORKSPACE_ID ? DEFAULT_LOCAL_WORKSPACE_ID : realWs;
      setActiveIdentity(safeRealWs, "local");
      await initializeWorkspaceDb(safeRealWs, "local");
      setWorkspaceId(safeRealWs);
      setIsDemoMode(false);
    }
    broadcastWorkspaceChange("workspace_switched");
    setTick((t) => t + 1);
  };

  const triggerManualSync = useCallback(async () => {
    await syncWorkspaceWithCloud();
  }, []);

  const refreshWorkspace = useCallback(() => {
    triggerSyncAfterChange();
  }, []);

  return (
    <WorkspaceContext.Provider
      value={{
        ready,
        startupError,
        workspaceId,
        isDemoMode,
        workspace,
        preferences,
        people,
        activePeople,
        transactions,
        activeTransactions,
        allocations,
        emiSchedules,
        emiInstallments,
        recurringDefinitions,
        budgets,
        goals,
        quarantineItems,
        savedSimulations,
        categories,
        paymentMethods,
        auditLogs,
        recycleBin,
        dashboardData: computed.dashboardData,
        lendingSummary: computed.lendingSummary,
        cashflowSummary: computed.cashflowSummary,
        switchDemoMode,
        triggerManualSync,
        refreshWorkspace,
      }}
    >
      {children}
    </WorkspaceContext.Provider>
  );
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error("useWorkspace must be used within WorkspaceProvider");
  }
  return ctx;
}

export { clearDemoWorkspace };
