"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { MotionConfig, motion, AnimatePresence } from "framer-motion";
import dynamic from "next/dynamic";
import type { WorkSheet } from "xlsx";
import type { ReactNode } from "react";
import {
  Sparkles,
  LayoutDashboard,
  LineChart,
  SlidersHorizontal,
  Target,
  RefreshCw,
  BookOpen,
  Plus,
  Wallet,
  Command,
  Download,
  GitBranch,
  ShieldAlert,
  Receipt,
  MoreHorizontal,
  ChevronDown,
  Lock,
  AlertTriangle,
  Users,
  Percent,
  Bell,
  Search,
  FileBarChart2,
  History,
  Trash2,
  Settings,
} from "lucide-react";

import { FinanceChatPanel } from "@/components/finance-chat-panel";
import { PlaidConnect } from "@/components/plaid-connect";
import { PlaidLinkProvider } from "@/components/plaid-link-provider";
import { DepthHero } from "@/components/depth-hero";
import { SceneBackdrop } from "@/components/scene-backdrop";
import { ThemeToggle } from "@/components/theme-toggle";
import { useTheme } from "@/components/theme-provider";
import { OverviewTab } from "@/components/overview-tab";
import { SyncStatusPill } from "@/components/sync-status-pill";
import { useDoodleToast } from "@/components/doodle-toast";
import { useWorkspace } from "@/components/workspace-provider";
import { saveTransaction } from "@/database/repository";
import { updateWorkspaceOpeningCash } from "@/database/dexie";
import { sanitizeCSVField } from "@/lib/money";
import { currency } from "@/lib/finance";
import type {
  Person,
  CanonicalTransaction,
  TransactionType,
  Attachment,
} from "@/lib/types";

// Load secondary screens only when selected; closed dialogs do not fetch their chunks.
function TabLoading() {
  return <div className="doodle-card p-5 font-hand text-[var(--muted)]" role="status">Opening notebook…</div>;
}
function ModalLoading() {
  return <div className="doodle-card fixed bottom-6 left-1/2 z-[100] -translate-x-1/2 px-4 py-2 font-hand" role="status">Opening…</div>;
}
function DeferredModal({ active, children }: { active: boolean; children: ReactNode }) {
  const [mounted, setMounted] = useState(active);
  useEffect(() => {
    if (active) { setMounted(true); return; }
    const timer = window.setTimeout(() => setMounted(false), 260);
    return () => window.clearTimeout(timer);
  }, [active]);
  return active || mounted ? <>{children}</> : null;
}

const AnalyticsTab = dynamic(() => import("@/components/analytics-tab").then((m) => m.AnalyticsTab), { loading: TabLoading, ssr: false });
const BudgetsTab = dynamic(() => import("@/components/budgets-tab").then((m) => m.BudgetsTab), { loading: TabLoading, ssr: false });
const GoalsTab = dynamic(() => import("@/components/goals-tab").then((m) => m.GoalsTab), { loading: TabLoading, ssr: false });
const RecurringTab = dynamic(() => import("@/components/recurring-tab").then((m) => m.RecurringTab), { loading: TabLoading, ssr: false });
const LedgerTab = dynamic(() => import("@/components/ledger-tab").then((m) => m.LedgerTab), { loading: TabLoading, ssr: false });
const PeopleTab = dynamic(() => import("@/components/people-tab").then((m) => m.PeopleTab), { loading: TabLoading, ssr: false });
const WhatIfSimulator = dynamic(() => import("@/components/what-if-simulator").then((m) => m.WhatIfSimulator), { loading: TabLoading, ssr: false });
const FinancialLeakAudit = dynamic(() => import("@/components/financial-leak-audit").then((m) => m.FinancialLeakAudit), { loading: TabLoading, ssr: false });
const QuarantineVault = dynamic(() => import("@/components/quarantine-vault").then((m) => m.QuarantineVault), { loading: TabLoading, ssr: false });
const LoansEmiTab = dynamic(() => import("@/components/loans-emi-tab").then((m) => m.LoansEmiTab), { loading: TabLoading, ssr: false });
const RemindersTab = dynamic(() => import("@/components/reminders-tab").then((m) => m.RemindersTab), { loading: TabLoading, ssr: false });
const UniversalSearchTab = dynamic(() => import("@/components/universal-search-tab").then((m) => m.UniversalSearchTab), { loading: TabLoading, ssr: false });
const ReportsTab = dynamic(() => import("@/components/reports-tab").then((m) => m.ReportsTab), { loading: TabLoading, ssr: false });
const ActivityLogTab = dynamic(() => import("@/components/activity-log-tab").then((m) => m.ActivityLogTab), { loading: TabLoading, ssr: false });
const RecycleBinTab = dynamic(() => import("@/components/recycle-bin-tab").then((m) => m.RecycleBinTab), { loading: TabLoading, ssr: false });
const SettingsTab = dynamic(() => import("@/components/settings-tab").then((m) => m.SettingsTab), { loading: TabLoading, ssr: false });
const QuickAddModal = dynamic(() => import("@/components/quick-add-modal").then((m) => m.QuickAddModal), { loading: ModalLoading, ssr: false });
const ReceiptScannerModal = dynamic(() => import("@/components/receipt-scanner-modal").then((m) => m.ReceiptScannerModal), { loading: ModalLoading, ssr: false });
const BudgetModal = dynamic(() => import("@/components/budget-modal").then((m) => m.BudgetModal), { loading: ModalLoading, ssr: false });
const GoalModal = dynamic(() => import("@/components/goal-modal").then((m) => m.GoalModal), { loading: ModalLoading, ssr: false });
const StressTestDrawer = dynamic(() => import("@/components/stress-test-drawer").then((m) => m.StressTestDrawer), { loading: ModalLoading, ssr: false });
const KeyboardShortcutsModal = dynamic(() => import("@/components/keyboard-shortcuts-modal").then((m) => m.KeyboardShortcutsModal), { loading: ModalLoading, ssr: false });
const PersonLedgerDrawer = dynamic(() => import("@/components/person-ledger-drawer").then((m) => m.PersonLedgerDrawer), { loading: ModalLoading, ssr: false });
const PersonFormModal = dynamic(() => import("@/components/person-form-modal").then((m) => m.PersonFormModal), { loading: ModalLoading, ssr: false });
const TransactionModal = dynamic(() => import("@/components/transaction-modal").then((m) => m.TransactionModal), { loading: ModalLoading, ssr: false });
const DuplicateMergeModal = dynamic(() => import("@/components/duplicate-merge-modal").then((m) => m.DuplicateMergeModal), { loading: ModalLoading, ssr: false });
const ConflictResolverModal = dynamic(() => import("@/components/conflict-resolver-modal").then((m) => m.ConflictResolverModal), { loading: ModalLoading, ssr: false });
const AttachmentViewerModal = dynamic(() => import("@/components/attachment-viewer-modal").then((m) => m.AttachmentViewerModal), { loading: ModalLoading, ssr: false });

export type TabId =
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
  | "emi"
  | "reminders"
  | "search"
  | "reports"
  | "activity"
  | "recycle"
  | "settings";

interface TabItem {
  id: TabId;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const CORE_TABS: TabItem[] = [
  { id: "overview", label: "Overview", icon: LayoutDashboard },
  { id: "analytics", label: "Trends", icon: LineChart },
  { id: "budgets", label: "Budgets", icon: SlidersHorizontal },
  { id: "goals", label: "Goals", icon: Target },
  { id: "recurring", label: "Subscriptions", icon: RefreshCw },
  { id: "ledger", label: "Ledger", icon: BookOpen },
  { id: "people", label: "People", icon: Users },
];

const LAB_TABS = [
  { id: "simulator" as const, label: "What-If Multiverse", desc: "Interactive timeline branching", icon: GitBranch, key: "7" },
  { id: "audit" as const, label: "Leak Audit Sentinel", desc: "Weekend burn & phantom creep", icon: ShieldAlert, key: "8" },
  { id: "quarantine" as const, label: "Quarantine Locker", desc: "Anti-impulse & life-energy price", icon: Lock, key: "9" },
];

type DashboardShellProps = {
  initialTab?: TabId;
  canConnectPlaid: boolean;
  allowDemoToggle: boolean;
};

function normalizeHeaderKey(s: string) {
  return String(s).trim().toLowerCase().replace(/\s+/g, "");
}

function pickCell(row: Record<string, unknown>, candidates: string[]) {
  const entries = Object.entries(row);
  for (const want of candidates) {
    const nw = normalizeHeaderKey(want);
    for (const [k, v] of entries) {
      if (normalizeHeaderKey(k) === nw) {
        return v;
      }
    }
  }
  return undefined;
}

function excelSerialToIso(n: number): string | null {
  if (!Number.isFinite(n) || n < 1) {
    return null;
  }
  const utc = Math.round((n - 25569) * 86400 * 1000);
  return new Date(utc).toISOString().slice(0, 10);
}

function cellToIsoDate(val: unknown): string | null {
  if (typeof val === "number") {
    if (val > 30000 && val < 100000) {
      return excelSerialToIso(val);
    }
  }
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === "string") {
    const t = val.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(t)) {
      return t;
    }
  }
  return null;
}

function parseAmount(val: unknown): number | null {
  if (typeof val === "number" && Number.isFinite(val)) {
    return val;
  }
  if (typeof val === "string") {
    const n = Number(val.replace(/,/g, "").trim());
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function parseSheetToRows(sheet: WorkSheet, sheetToJson: typeof import("xlsx").utils.sheet_to_json): Array<{
  name: string;
  amount: number;
  date: string;
  primaryCategory: string;
  type: "expense" | "income";
}> {
  const json = sheetToJson<Record<string, unknown>>(sheet, { defval: "" });
  const out: Array<{
    name: string;
    amount: number;
    date: string;
    primaryCategory: string;
    type: "expense" | "income";
  }> = [];

  for (const row of json) {
    const nameRaw = pickCell(row, ["name", "description", "merchant", "memo", "title"]);
    const name = String(nameRaw ?? "").trim();
    if (!name) continue;

    const dateRaw = pickCell(row, ["date", "day", "posted"]);
    const date = cellToIsoDate(dateRaw);
    if (!date) continue;

    let amount = parseAmount(pickCell(row, ["amount", "amt", "value", "sum"]));
    if (amount === null) continue;

    const typeCell = String(pickCell(row, ["type", "direction", "dr/cr"]) ?? "")
      .trim()
      .toLowerCase();
    let type: "expense" | "income" = "expense";
    if (amount < 0) {
      type = "income";
      amount = Math.abs(amount);
    }
    if (typeCell.includes("income") || typeCell === "in" || typeCell === "cr") {
      type = "income";
    }
    if (typeCell.includes("expense") || typeCell === "out" || typeCell === "dr") {
      type = "expense";
    }

    const catRaw = String(pickCell(row, ["category", "cat", "group"]) ?? "")
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "_");

    const primaryCategory = [
      "FOOD_AND_DRINK",
      "TRANSPORTATION",
      "RENT_AND_UTILITIES",
      "SHOPPING",
      "ENTERTAINMENT",
      "INCOME",
      "OTHER",
    ].includes(catRaw)
      ? catRaw
      : "OTHER";

    out.push({ name, amount, date, primaryCategory, type });
  }

  return out;
}

const VALID_TABS: TabId[] = [
  "overview",
  "analytics",
  "budgets",
  "goals",
  "recurring",
  "ledger",
  "people",
  "simulator",
  "audit",
  "quarantine",
  "emi",
  "reminders",
  "search",
  "reports",
  "activity",
  "recycle",
  "settings",
];

export function DashboardShell({
  initialTab = "overview",
  canConnectPlaid,
  allowDemoToggle,
}: DashboardShellProps) {
  const {
    dashboardData: data,
    ready,
    startupError,
    activeTransactions,
    people,
    recycleBin,
    isDemoMode,
    preferences,
    switchDemoMode,
    refreshWorkspace,
  } = useWorkspace();

  const { theme, toggleTheme } = useTheme();
  const { showToast } = useDoodleToast();
  const [pending, setPending] = useState(false);
  const [activeTab, setActiveTab] = useState<TabId>(initialTab);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [monthsAhead, setMonthsAhead] = useState(0);

  // Sync tab with URL search parameter (?tab=...)
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab") as TabId | null;
    if (tabParam && VALID_TABS.includes(tabParam)) {
      setActiveTab(tabParam);
    }
    if (params.get("stress") === "1") setStressTestOpen(true);
    if (params.get("add") === "1") setQuickAddOpen(true);
    if (params.get("scan") === "1") setReceiptScannerOpen(true);
  }, []);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (url.searchParams.get("tab") !== activeTab) {
      url.searchParams.set("tab", activeTab);
      window.history.replaceState(null, "", url.toString());
    }
  }, [activeTab]);

  // Dropdown and drawer states
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [labsMenuOpen, setLabsMenuOpen] = useState(false);
  const [stressTestOpen, setStressTestOpen] = useState(false);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const labsDropdownRef = useRef<HTMLDivElement | null>(null);

  // Astra Modals
  const [quickAddOpen, setQuickAddOpen] = useState(false);
  const [quickAddDefaultType, setQuickAddDefaultType] = useState<TransactionType>("expense");
  const [receiptScannerOpen, setReceiptScannerOpen] = useState(false);
  const [budgetModalOpen, setBudgetModalOpen] = useState(false);
  const [selectedBudgetCategory, setSelectedBudgetCategory] = useState<string | undefined>();
  const [selectedBudgetLimit, setSelectedBudgetLimit] = useState<number | undefined>();
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [contributeGoal, setContributeGoal] = useState<{
    id: string;
    name: string;
    currentAmount: number;
    targetAmount: number;
  } | null>(null);

  // Pro Lending / Person / Sync Modals & Drawers
  const [selectedPersonId, setSelectedPersonId] = useState<string | null>(null);
  const [personModalOpen, setPersonModalOpen] = useState(false);
  const [editingPerson, setEditingPerson] = useState<Person | null>(null);
  const [txModalOpen, setTxModalOpen] = useState(false);
  const [editingTx, setEditingTx] = useState<CanonicalTransaction | null>(null);
  const [txDefaultType, setTxDefaultType] = useState<TransactionType>("expense");
  const [txDefaultPersonId, setTxDefaultPersonId] = useState<string>("");
  const [mergeModalOpen, setMergeModalOpen] = useState(false);
  const [conflictModalOpen, setConflictModalOpen] = useState(false);
  const [previewAttachment, setPreviewAttachment] = useState<Attachment | null>(null);

  const [openingBalanceOpen, setOpeningBalanceOpen] = useState(false);
  const openingInputRef = useRef<HTMLInputElement | null>(null);

  const selectedPerson = useMemo(
    () => people.find((p) => p.id === selectedPersonId) || null,
    [people, selectedPersonId]
  );

  const totalBalance = useMemo(
    () => data.accounts.reduce((sum, a) => sum + a.balanceCurrent, 0),
    [data.accounts]
  );

  const showOpeningBalanceOption = true;

  // Click outside to close dropdowns
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMoreMenuOpen(false);
      }
      if (labsDropdownRef.current && !labsDropdownRef.current.contains(e.target as Node)) {
        setLabsMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  // Global Keyboard Shortcuts
  useEffect(() => {
    const closeAllDialogs = () => {
      setQuickAddOpen(false);
      setReceiptScannerOpen(false);
      setBudgetModalOpen(false);
      setGoalModalOpen(false);
      setOpeningBalanceOpen(false);
      setShortcutsOpen(false);
      setMoreMenuOpen(false);
      setLabsMenuOpen(false);
      setStressTestOpen(false);
      setPersonModalOpen(false);
      setTxModalOpen(false);
      setMergeModalOpen(false);
      setConflictModalOpen(false);
      setPreviewAttachment(null);
      setSelectedPersonId(null);
    };

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)) {
        if (e.key === "Escape") closeAllDialogs();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setQuickAddOpen((prev) => !prev);
        return;
      }

      if (e.key === "1") setActiveTab("overview");
      else if (e.key === "2") setActiveTab("analytics");
      else if (e.key === "3") setActiveTab("budgets");
      else if (e.key === "4") setActiveTab("goals");
      else if (e.key === "5") setActiveTab("recurring");
      else if (e.key === "6") setActiveTab("ledger");
      else if (e.key === "7") setActiveTab("simulator");
      else if (e.key === "8") setActiveTab("audit");
      else if (e.key === "9") setActiveTab("quarantine");
      else if (e.key === "0") setStressTestOpen((p) => !p);
      else if (e.key === "p" || e.key === "P") setActiveTab("people");
      else if (e.key === "/") {
        e.preventDefault();
        setActiveTab("search");
      } else if (e.key === "n" || e.key === "N") {
        setQuickAddDefaultType("expense");
        setQuickAddOpen(true);
      } else if (e.key === "r" || e.key === "R") {
        setReceiptScannerOpen(true);
      } else if (e.key === "d" || e.key === "D") {
        if (allowDemoToggle) {
          void handleDemoToggle(!isDemoMode);
        }
      } else if (e.key === "t" || e.key === "T") {
        toggleTheme();
      } else if (e.key === "?") {
        setShortcutsOpen((p) => !p);
      } else if (e.key === "Escape") {
        closeAllDialogs();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const refresh = () => {
    void refreshWorkspace();
  };

  const exportCsv = () => {
    if (activeTransactions.length === 0) return;
    const headers = "Date,Name,Category,Amount,Type,Currency,Person\n";
    const personNames = new Map(people.map(p => [p.id, p.name]));
    const rows = activeTransactions
      .map((t) =>
        [
          sanitizeCSVField(t.date),
          sanitizeCSVField(t.name),
          sanitizeCSVField(t.category),
          String(Math.abs(t.amount)),
          sanitizeCSVField(t.type),
          sanitizeCSVField(t.currency),
          sanitizeCSVField(t.personId ? personNames.get(t.personId) || "" : ""),
        ].join(",")
      )
      .join("\n");
    const blob = new Blob([headers + rows], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `astra-ledger-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("Ledger CSV Exported", "Sanitized CSV saved to your downloads.");
  };

  const handleDemoToggle = async (demo: boolean) => {
    setPending(true);
    try {
      await switchDemoMode(demo);
      showToast(
        demo ? "Sample Ledger Active" : "Personal Notebook Active",
        demo
          ? "Loaded isolated sample demo sketchbook."
          : "Switched to your offline-first personal workspace."
      );
    } catch {
      showToast("Update Failed", "Could not switch workspace mode.", "info");
    } finally {
      setPending(false);
    }
  };

  const saveOpeningBalance = async () => {
    const raw = openingInputRef.current?.value ?? "";
    const n = Number(raw);
    if (!Number.isFinite(n)) {
      showToast("Invalid Input", "Opening balance must be a valid number.", "info");
      return;
    }
    setPending(true);
    try {
      await updateWorkspaceOpeningCash(n, preferences.currency || "INR");
      await refreshWorkspace();
      setOpeningBalanceOpen(false);
      showToast(
        "Balance Updated",
        `Opening balance adjusted to ${currency(n, preferences.currency || "INR")}.`
      );
    } catch {
      showToast("Update Failed", "Could not save opening balance.", "info");
    } finally {
      setPending(false);
    }
  };

  const handleExcelImport = async (file: File) => {
    const [XLSX, buf] = await Promise.all([import("xlsx"), file.arrayBuffer()]);
    const wb = XLSX.read(buf, { type: "array" });
    const sheet = wb.Sheets[wb.SheetNames[0]];
    if (!sheet) {
      throw new Error("Empty workbook.");
    }
    const rows = parseSheetToRows(sheet, XLSX.utils.sheet_to_json);
    if (rows.length === 0) {
      throw new Error("No valid rows found in spreadsheet.");
    }
    for (const row of rows) {
      await saveTransaction(
        {
          type: row.type,
          amount: Math.abs(row.amount),
          currency: preferences.currency || "INR",
          date: row.date,
          name: row.name,
          category: row.primaryCategory,
          paymentMethod: preferences.defaultPaymentMethod || "Bank Transfer",
          notes: "Excel/CSV batch import",
          tags: ["import"],
          priority: "normal",
          recurring: false,
          isInterest: false,
        },
        { source: "import" }
      );
    }
    await refreshWorkspace();
    showToast("Spreadsheet Imported", `${rows.length} transactions saved to IndexedDB.`);
  };

  const openPersonDrawer = (person: Person) => {
    setSelectedPersonId(person.id);
  };

  return (
    <MotionConfig reducedMotion={preferences.reducedMotion ? "always" : "user"}>
      <PlaidLinkProvider canConnect={canConnectPlaid} mode={data.mode}>
        <div className="relative min-h-screen overflow-x-hidden bg-[var(--background)] text-[var(--foreground)] selection:bg-[var(--accent)] selection:text-[var(--accent-ink)]">
          {/* Subtle Ambient CSS Lighting */}
          <SceneBackdrop theme={theme} />

          {/* Floating Command Bar / Header */}
          <header className="fixed left-0 right-0 top-0 z-[80] px-4 py-3 sm:px-8">
            <div
              className="doodle-card mx-auto flex max-w-7xl items-center justify-between px-4 py-2 sm:px-6"
              style={{ borderRadius: "20px 14px 18px 16px / 16px 18px 14px 20px" }}
            >
              {/* Brand Logo & Offline/Sync Indicator */}
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setActiveTab("overview")}
                  className="font-display text-xl sm:text-2xl font-black tracking-tight text-[var(--foreground)] text-left"
                >
                  Astra Ledger
                </button>
                <SyncStatusPill onOpenConflicts={() => setConflictModalOpen(true)} />
              </div>

              {/* Navigation Tabs (Desktop): Core tabs + Labs dropdown */}
              <nav className="hidden lg:flex items-center gap-1 xl:gap-1.5">
                {CORE_TABS.map((tab) => {
                  const Icon = tab.icon;
                  const isActive = activeTab === tab.id;

                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setActiveTab(tab.id)}
                      className={`flex flex-col items-center justify-center px-2.5 xl:px-3.5 py-1.5 rounded-xl border-2 transition-all select-none ${
                        isActive
                          ? "border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] shadow-[2px_2px_0px_var(--border)] font-bold scale-[1.02]"
                          : "border-[var(--border)] bg-transparent text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-2)]/60 hover:-translate-y-0.5"
                      }`}
                    >
                      <Icon className="h-4 w-4 mb-0.5" />
                      <span className="text-xs font-hand font-bold tracking-wide whitespace-nowrap">
                        {tab.label}
                      </span>
                    </button>
                  );
                })}

                {/* Labs Dropdown Tab */}
                <div className="relative" ref={labsDropdownRef}>
                  <button
                    type="button"
                    onClick={() => setLabsMenuOpen((prev) => !prev)}
                    className={`flex flex-col items-center justify-center px-2.5 xl:px-3 py-1.5 rounded-xl border-2 transition-all select-none ${
                      activeTab === "simulator" || activeTab === "audit" || activeTab === "quarantine"
                        ? "border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] shadow-[2px_2px_0px_var(--border)] font-bold scale-[1.02]"
                        : "border-[var(--border)] bg-transparent text-[var(--muted)] hover:text-[var(--foreground)] hover:bg-[var(--surface-2)]/60 hover:-translate-y-0.5"
                    }`}
                  >
                    <div className="flex items-center gap-0.5 mb-0.5">
                      <Sparkles className="h-4 w-4 text-[var(--color-primary)]" />
                      <ChevronDown
                        className={`h-3 w-3 transition-transform ${labsMenuOpen ? "rotate-180" : ""}`}
                      />
                    </div>
                    <span className="text-xs font-hand font-bold tracking-wide whitespace-nowrap">
                      {activeTab === "simulator"
                        ? "What-If"
                        : activeTab === "audit"
                        ? "Audit"
                        : activeTab === "quarantine"
                        ? "Quarantine"
                        : "Labs"}
                    </span>
                  </button>

                  <AnimatePresence>
                    {labsMenuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.95 }}
                        transition={{ duration: 0.15 }}
                        className="doodle-card absolute top-full mt-2 left-1/2 -translate-x-1/2 w-64 p-2 bg-[var(--surface)] z-50 shadow-xl border-2 border-[var(--border)] font-hand"
                        style={{ borderRadius: "14px 16px 12px 14px / 16px 12px 14px 16px" }}
                      >
                        <div className="doodle-tape -top-2 left-1/2 -translate-x-1/2 w-12 h-3" />
                        <div className="p-1 space-y-1">
                          {LAB_TABS.map((lab) => {
                            const Icon = lab.icon;
                            const isSelected = activeTab === lab.id;
                            return (
                              <button
                                key={lab.id}
                                type="button"
                                onClick={() => {
                                  setActiveTab(lab.id);
                                  setLabsMenuOpen(false);
                                }}
                                className={`w-full flex items-start gap-2.5 p-2 rounded-lg text-left transition-colors ${
                                  isSelected
                                    ? "bg-[var(--surface-2)] text-[var(--foreground)] font-bold"
                                    : "hover:bg-[var(--surface-2)]/60 text-[var(--muted)] hover:text-[var(--foreground)]"
                                }`}
                              >
                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] mt-0.5">
                                  <Icon className="h-4 w-4 text-[var(--color-primary)]" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-bold font-display text-[var(--foreground)]">
                                      {lab.label}
                                    </span>
                                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded border border-[var(--border)] text-[var(--muted)]">
                                      {lab.key}
                                    </span>
                                  </div>
                                  <p className="text-[11px] text-[var(--muted)] leading-tight mt-0.5">
                                    {lab.desc}
                                  </p>
                                </div>
                              </button>
                            );
                          })}

                          <button
                            type="button"
                            onClick={() => {
                              setLabsMenuOpen(false);
                              setStressTestOpen(true);
                            }}
                            className="w-full flex items-start gap-2.5 p-2 rounded-lg text-left transition-colors hover:bg-[var(--surface-2)]/60 text-[var(--muted)] hover:text-[var(--foreground)]"
                          >
                            <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] mt-0.5">
                              <AlertTriangle className="h-4 w-4 text-[var(--color-danger)]" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold font-display text-[var(--foreground)]">
                                  Crisis Stress-Test
                                </span>
                                <span className="text-[10px] font-mono px-1.5 py-0.2 rounded border border-[var(--border)] text-[var(--muted)]">
                                  0
                                </span>
                              </div>
                              <p className="text-[11px] text-[var(--muted)] leading-tight mt-0.5">
                                Macro shocks &amp; black swan triage
                              </p>
                            </div>
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </nav>

              {/* Right Hub: Uncluttered 3-Element Toolbar (+ Add, ... Tools, Theme) */}
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setQuickAddDefaultType("expense");
                    setQuickAddOpen(true);
                  }}
                  className="doodle-btn doodle-btn-primary flex items-center gap-1.5 px-3 sm:px-4 py-2 text-xs font-bold shadow-sm"
                  title="Add Transaction (Ctrl+K or N)"
                >
                  <Plus className="h-3.5 w-3.5 stroke-[2.5]" />
                  <span>Add</span>
                </button>

                {/* Consolidated Doodle Action Menu (...) */}
                <div className="relative" ref={moreMenuRef}>
                  <button
                    type="button"
                    onClick={() => setMoreMenuOpen((prev) => !prev)}
                    className="doodle-btn !p-0 h-9 w-9 flex items-center justify-center bg-[var(--surface-2)] text-[var(--foreground)]"
                    title="Tools and options"
                    aria-label="More options"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>

                  <AnimatePresence>
                    {moreMenuOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: 6, scale: 0.95 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 6, scale: 0.95 }}
                        transition={{ duration: 0.15 }}
                        className="doodle-card absolute right-0 top-full mt-2 w-68 max-h-[78vh] overflow-y-auto p-3 bg-[var(--surface)] z-50 shadow-2xl border-2 border-[var(--border)] font-hand"
                        style={{ borderRadius: "16px 14px 18px 12px / 14px 18px 12px 16px" }}
                      >
                        <div className="doodle-tape -top-2.5 right-6 w-14 h-3.5" />

                        <p className="text-[10px] font-mono uppercase font-bold text-[var(--muted)] px-1 pb-1 border-b border-dashed border-[var(--border-soft)]">
                          Lending &amp; Notebook Modules
                        </p>
                        <div className="mt-1 space-y-0.5">
                          {(
                            [
                              { id: "people", label: "People & Balances", icon: Users, badge: "P" },
                              { id: "emi", label: "Loans & EMI Schedules", icon: Percent },
                              { id: "reminders", label: "Payment Reminders", icon: Bell },
                              { id: "search", label: "Universal Search", icon: Search, badge: "/" },
                              { id: "reports", label: "Reports & Statements", icon: FileBarChart2 },
                              { id: "activity", label: "Activity & Audit Log", icon: History },
                              {
                                id: "recycle",
                                label: "Recycle Bin (30d)",
                                icon: Trash2,
                                badge: recycleBin.length > 0 ? String(recycleBin.length) : undefined,
                              },
                              { id: "settings", label: "Settings & Backups", icon: Settings },
                            ] as Array<{
                              id: TabId;
                              label: string;
                              icon: React.ComponentType<{ className?: string }>;
                              badge?: string;
                            }>
                          ).map((item) => {
                            const Icon = item.icon;
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => {
                                  setMoreMenuOpen(false);
                                  setActiveTab(item.id);
                                }}
                                className="w-full flex items-center justify-between p-1.5 rounded-lg text-left hover:bg-[var(--surface-2)] transition-colors text-[var(--foreground)]"
                              >
                                <div className="flex items-center gap-2.5">
                                  <Icon className="h-4 w-4 text-[#49B6E5]" />
                                  <span className="text-xs font-bold">{item.label}</span>
                                </div>
                                {item.badge && (
                                  <span className="text-[10px] font-mono px-1.5 py-0.2 rounded border border-[var(--border)] text-[var(--muted)]">
                                    {item.badge}
                                  </span>
                                )}
                              </button>
                            );
                          })}
                        </div>

                        <p className="text-[10px] font-mono uppercase font-bold text-[var(--muted)] px-1 pt-2.5 pb-1 border-b border-dashed border-[var(--border-soft)]">
                          Sketchbook Tools
                        </p>

                        <div className="mt-1 space-y-0.5">
                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              setReceiptScannerOpen(true);
                            }}
                            className="w-full flex items-center justify-between p-1.5 rounded-lg text-left hover:bg-[var(--surface-2)] transition-colors text-[var(--foreground)]"
                          >
                            <div className="flex items-center gap-2.5">
                              <Receipt className="h-4 w-4 text-[#49B6E5]" />
                              <span className="text-xs font-bold">Scan &amp; Split Bill</span>
                            </div>
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded border border-[var(--border)] text-[var(--muted)]">
                              R
                            </span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              setStressTestOpen(true);
                            }}
                            className="w-full flex items-center justify-between p-1.5 rounded-lg text-left hover:bg-[var(--surface-2)] transition-colors text-[var(--foreground)]"
                          >
                            <div className="flex items-center gap-2.5">
                              <AlertTriangle className="h-4 w-4 text-[var(--color-danger)]" />
                              <span className="text-xs font-bold">Crisis Stress-Test</span>
                            </div>
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded border border-[var(--border)] text-[var(--muted)]">
                              0
                            </span>
                          </button>

                          {allowDemoToggle && (
                            <button
                              type="button"
                              onClick={() => {
                                setMoreMenuOpen(false);
                                void handleDemoToggle(!isDemoMode);
                              }}
                              disabled={pending}
                              className="w-full flex items-center justify-between p-1.5 rounded-lg text-left hover:bg-[var(--surface-2)] transition-colors text-[var(--foreground)] disabled:opacity-40"
                            >
                              <div className="flex items-center gap-2.5">
                                <Sparkles className="h-4 w-4 text-[var(--color-primary)]" />
                                <span className="text-xs font-bold">
                                  {isDemoMode ? "Personal Workspace" : "Load Demo Notebook"}
                                </span>
                              </div>
                              <span className="text-[10px] font-mono px-1.5 py-0.2 rounded border border-[var(--border)] text-[var(--muted)]">
                                D
                              </span>
                            </button>
                          )}

                          {activeTransactions.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setMoreMenuOpen(false);
                                exportCsv();
                              }}
                              className="w-full flex items-center justify-between p-1.5 rounded-lg text-left hover:bg-[var(--surface-2)] transition-colors text-[var(--foreground)]"
                            >
                              <div className="flex items-center gap-2.5">
                                <Download className="h-4 w-4 text-[#16A34A]" />
                                <span className="text-xs font-bold">Export Ledger (CSV)</span>
                              </div>
                            </button>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setMoreMenuOpen(false);
                              setShortcutsOpen(true);
                            }}
                            className="w-full flex items-center justify-between p-1.5 rounded-lg text-left hover:bg-[var(--surface-2)] transition-colors text-[var(--foreground)]"
                          >
                            <div className="flex items-center gap-2.5">
                              <Command className="h-4 w-4 text-[var(--muted)]" />
                              <span className="text-xs font-bold">Shortcuts Reference</span>
                            </div>
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded border border-[var(--border)] text-[var(--muted)]">
                              ?
                            </span>
                          </button>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                {/* Theme Toggle */}
                <ThemeToggle />
              </div>
            </div>

            {/* Mobile Tab Navigation matching sketchbook aesthetic */}
            <div className="mt-2 flex lg:hidden overflow-x-auto gap-2 p-1 no-scrollbar">
              {CORE_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;

                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-xs font-hand font-bold transition-all ${
                      isActive
                        ? "border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] shadow-[2px_2px_0px_var(--border)]"
                        : "border-[var(--border)]/60 bg-[var(--surface-2)]/50 text-[var(--muted)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
              {LAB_TABS.map((lab) => {
                const Icon = lab.icon;
                const isActive = activeTab === lab.id;

                return (
                  <button
                    key={lab.id}
                    type="button"
                    onClick={() => setActiveTab(lab.id)}
                    className={`flex shrink-0 items-center gap-1.5 rounded-xl border-2 px-3 py-1.5 text-xs font-hand font-bold transition-all ${
                      isActive
                        ? "border-[var(--border)] bg-[var(--surface)] text-[var(--foreground)] shadow-[2px_2px_0px_var(--border)]"
                        : "border-[var(--border)]/60 bg-[var(--surface-2)]/50 text-[var(--muted)] hover:text-[var(--foreground)]"
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{lab.id === "simulator" ? "What-If" : lab.id === "audit" ? "Audit" : "Vault"}</span>
                  </button>
                );
              })}
            </div>
          </header>

          {/* Main Layout Container (extra top padding on mobile so mobile tabs never overlap DepthHero washi tape) */}
          <main className="relative z-10 mx-auto max-w-7xl px-4 pb-36 pt-36 sm:px-8 sm:pt-36 lg:pt-28">
            {/* Executive Wealth Hero Header */}
            <div className="mb-10">
              <DepthHero>
                <div className="flex flex-col items-start justify-center text-left py-2">
                  <div className="flex items-center gap-2 mb-1">
                    <span className="font-mono text-xs uppercase tracking-widest text-[var(--muted)] font-bold">
                      Astra Ledger · Wealth Command Sketchbook
                    </span>
                  </div>
                  <h2 className="text-3xl sm:text-4xl font-black tracking-tight text-[var(--foreground)] font-display">
                    Net Liquidity
                  </h2>

                  <div className="mt-2 text-5xl sm:text-6xl lg:text-7xl font-black tracking-tight text-[var(--foreground)] font-display tabular-nums">
                    {currency(totalBalance, preferences.currency || "INR")}
                  </div>

                  {/* Opening Balance Editor Trigger */}
                  {showOpeningBalanceOption && (
                    <button
                      type="button"
                      onClick={() => setOpeningBalanceOpen(true)}
                      className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-[var(--color-primary)] transition hover:underline font-hand"
                    >
                      <Wallet className="h-3.5 w-3.5" />
                      Adjust Base Cash Balance (
                      {currency(data.ledgerHints.openingBalance, preferences.currency || "INR")})
                    </button>
                  )}
                </div>
              </DepthHero>
            </div>

            {/* Opening Balance Modal */}
            <AnimatePresence>
              {openingBalanceOpen && (
                <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
                  <div
                    onClick={() => setOpeningBalanceOpen(false)}
                    className="absolute inset-0 bg-black/60 backdrop-blur-sm"
                  />
                  <div
                    className="doodle-card relative z-10 w-full max-w-sm p-6"
                    style={{ borderRadius: "20px 14px 18px 16px / 16px 18px 14px 20px" }}
                  >
                    <h4 className="font-bold text-base text-[var(--foreground)]">
                      Opening Cash Balance
                    </h4>
                    <p className="mt-1 text-xs text-[var(--muted)]">
                      Set your starting balance for manual tracking.
                    </p>
                    <div className="mt-4">
                      <input
                        ref={openingInputRef}
                        type="number"
                        step="100"
                        defaultValue={String(data.ledgerHints.openingBalance)}
                        className="doodle-input w-full px-4 py-2 text-sm text-[var(--foreground)]"
                      />
                    </div>
                    <div className="mt-5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => setOpeningBalanceOpen(false)}
                        className="doodle-btn flex-1 bg-[var(--surface-2)] py-2 text-xs font-bold text-[var(--muted)]"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => void saveOpeningBalance()}
                        disabled={pending}
                        className="doodle-btn flex-1 bg-[#49B6E5] py-2 text-xs font-bold text-white"
                      >
                        Save Balance
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </AnimatePresence>

            {/* Active Tab View with Smooth Transitions */}
            {!ready ? (
              <div className="doodle-card p-6 font-hand" role={startupError ? "alert" : "status"}>
                <h2 className="font-display text-xl font-bold">{startupError ? "Could not open notebook" : "Opening your notebook…"}</h2>
                <p className="mt-2 text-[var(--muted)]">{startupError || "Loading your local records. Internet is not required."}</p>
                {startupError && <button type="button" className="doodle-btn mt-3" onClick={() => window.location.reload()}>Retry</button>}
              </div>
            ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={activeTab}
                initial={false}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -8 }}
                transition={{ duration: 0.12 }}
              >
                {activeTab === "overview" && (
                  <OverviewTab
                    data={data}
                    onOpenQuickAdd={() => {
                      setQuickAddDefaultType("expense");
                      setQuickAddOpen(true);
                    }}
                    onOpenGoalContribute={(g) => {
                      setContributeGoal(g);
                      setGoalModalOpen(true);
                    }}
                    monthsAhead={monthsAhead}
                    onMonthsAheadChange={setMonthsAhead}
                    onNavigateToLedger={() => setActiveTab("ledger")}
                    onOpenStressTest={() => setStressTestOpen(true)}
                    onNavigateToQuarantine={() => setActiveTab("quarantine")}
                    onOpenPerson={openPersonDrawer}
                    onNavigateToPeople={() => setActiveTab("people")}
                    onNavigateToReminders={() => setActiveTab("reminders")}
                    onQuickAddLending={(type) => {
                      setEditingTx(null);
                      setTxDefaultType(type);
                      setTxDefaultPersonId("");
                      setTxModalOpen(true);
                    }}
                  />
                )}

                {activeTab === "analytics" && <AnalyticsTab data={data} />}

                {activeTab === "budgets" && (
                  <BudgetsTab
                    data={data}
                    onOpenBudgetModal={(cat, limit) => {
                      setSelectedBudgetCategory(cat);
                      setSelectedBudgetLimit(limit);
                      setBudgetModalOpen(true);
                    }}
                    onOpenQuickAdd={() => setQuickAddOpen(true)}
                  />
                )}

                {activeTab === "goals" && (
                  <GoalsTab
                    goals={data.goals}
                    onOpenCreateGoal={() => {
                      setContributeGoal(null);
                      setGoalModalOpen(true);
                    }}
                    onOpenContribute={(g) => {
                      setContributeGoal(g);
                      setGoalModalOpen(true);
                    }}
                  />
                )}

                {activeTab === "recurring" && (
                  <RecurringTab
                    recurringItems={data.recurringItems}
                    upcomingCharges={data.upcomingCharges}
                    planner={data.planner}
                  />
                )}

                {activeTab === "ledger" && (
                  <LedgerTab
                    transactions={data.transactions}
                    onOpenQuickAdd={() => setQuickAddOpen(true)}
                    onRefresh={refresh}
                    onExcelImport={handleExcelImport}
                    onOpenReceiptScanner={() => setReceiptScannerOpen(true)}
                    onEditTransaction={(tx) => {
                      setEditingTx(tx);
                      setTxModalOpen(true);
                    }}
                    onOpenPerson={openPersonDrawer}
                    onPreviewAttachment={(att) => setPreviewAttachment(att)}
                  />
                )}

                {activeTab === "people" && (
                  <PeopleTab
                    onSelectPerson={openPersonDrawer}
                    onAddPerson={() => {
                      setEditingPerson(null);
                      setPersonModalOpen(true);
                    }}
                    onOpenMerge={() => setMergeModalOpen(true)}
                    onQuickTx={({ type, personId }) => {
                      setEditingTx(null);
                      setTxDefaultType(type);
                      setTxDefaultPersonId(personId);
                      setTxModalOpen(true);
                    }}
                  />
                )}

                {activeTab === "simulator" && <WhatIfSimulator data={data} />}

                {activeTab === "audit" && (
                  <FinancialLeakAudit
                    data={data}
                    onOpenBudgetModal={(cat, limit) => {
                      setSelectedBudgetCategory(cat);
                      setSelectedBudgetLimit(limit);
                      setBudgetModalOpen(true);
                    }}
                  />
                )}

                {activeTab === "quarantine" && (
                  <QuarantineVault data={data} onRefresh={refresh} />
                )}

                {activeTab === "emi" && <LoansEmiTab />}

                {activeTab === "reminders" && (
                  <RemindersTab onSelectPerson={openPersonDrawer} />
                )}

                {activeTab === "search" && (
                  <UniversalSearchTab
                    onSelectPerson={openPersonDrawer}
                    onEditTransaction={(tx) => {
                      setEditingTx(tx);
                      setTxModalOpen(true);
                    }}
                  />
                )}

                {activeTab === "reports" && <ReportsTab />}
                {activeTab === "activity" && <ActivityLogTab />}
                {activeTab === "recycle" && <RecycleBinTab />}
                {activeTab === "settings" && (
                  <SettingsTab onOpenConflicts={() => setConflictModalOpen(true)} />
                )}
              </motion.div>
            </AnimatePresence>
            )}

            {/* Plaid Connect Action */}
            {canConnectPlaid && <div className="mt-14 max-w-xl mx-auto text-center">
              <PlaidConnect />
            </div>}

            {/* Astra Ledger Footer */}
            <footer className="mt-16 pt-8 border-t border-dashed border-[var(--border)] text-center text-xs font-hand text-[var(--muted)] flex flex-col sm:flex-row items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-display font-bold text-sm text-[var(--foreground)]">
                  Astra Ledger
                </span>
                <span>· Hand-Drawn Personal Finance &amp; Lending Sketchbook</span>
              </div>
              <div className="font-mono text-[11px]">
                TypeUI Doodle System · Offline-First · Supabase Ready
              </div>
            </footer>
          </main>

          {/* Clean Functional Modals */}
          <DeferredModal active={ready && (quickAddOpen)}>
          <QuickAddModal
            isOpen={quickAddOpen}
            onClose={() => setQuickAddOpen(false)}
            onSuccess={() => {
              showToast("Transaction Logged", "Entry recorded to your ledger.");
              refresh();
            }}
            quickExamples={data.quickAddExamples}
            initialType={quickAddDefaultType}
          />
          </DeferredModal>

          <DeferredModal active={ready && (receiptScannerOpen)}>
          <ReceiptScannerModal
            isOpen={receiptScannerOpen}
            onClose={() => setReceiptScannerOpen(false)}
            onSuccess={() => {
              showToast("Receipt Stamped", "Receipt items recorded to ledger.");
              refresh();
            }}
          />
          </DeferredModal>

          <DeferredModal active={ready && (budgetModalOpen)}>
          <BudgetModal
            isOpen={budgetModalOpen}
            onClose={() => setBudgetModalOpen(false)}
            onSuccess={() => {
              showToast("Budget Updated", "Monthly spending limit adjusted.");
              refresh();
            }}
            initialCategory={selectedBudgetCategory}
            initialLimit={selectedBudgetLimit}
          />
          </DeferredModal>

          <DeferredModal active={ready && (goalModalOpen)}>
          <GoalModal
            isOpen={goalModalOpen}
            onClose={() => {
              setGoalModalOpen(false);
              setContributeGoal(null);
            }}
            onSuccess={() => {
              showToast("Savings Goal Saved", "Target progress updated.");
              refresh();
            }}
            contributeGoal={contributeGoal}
          />
          </DeferredModal>

          <DeferredModal active={ready && (stressTestOpen)}>
          <StressTestDrawer
            data={data}
            isOpen={stressTestOpen}
            onClose={() => setStressTestOpen(false)}
          />
          </DeferredModal>

          <DeferredModal active={ready && (shortcutsOpen)}>
          <KeyboardShortcutsModal
            isOpen={shortcutsOpen}
            onClose={() => setShortcutsOpen(false)}
          />
          </DeferredModal>

          {/* My Ledger Pro Modals & Drawers in TypeUI Doodle Style */}
          <DeferredModal active={ready && (Boolean(selectedPerson))}>
          <PersonLedgerDrawer
            person={selectedPerson}
            onClose={() => setSelectedPersonId(null)}
            onEditPerson={(p) => {
              setEditingPerson(p);
              setPersonModalOpen(true);
            }}
            onOpenTxModal={({ tx, type, personId }) => {
              setEditingTx(tx || null);
              setTxDefaultType(type || "given");
              setTxDefaultPersonId(personId || selectedPersonId || "");
              setTxModalOpen(true);
            }}
          />
          </DeferredModal>

          <DeferredModal active={ready && (personModalOpen)}>
          <PersonFormModal
            isOpen={personModalOpen}
            initialPerson={editingPerson}
            onClose={() => {
              setPersonModalOpen(false);
              setEditingPerson(null);
            }}
          />
          </DeferredModal>

          <DeferredModal active={ready && (txModalOpen)}>
          <TransactionModal
            isOpen={txModalOpen}
            initialTx={editingTx}
            defaultType={txDefaultType}
            defaultPersonId={txDefaultPersonId}
            onClose={() => {
              setTxModalOpen(false);
              setEditingTx(null);
            }}
          />
          </DeferredModal>

          <DeferredModal active={ready && (mergeModalOpen)}>
          <DuplicateMergeModal
            isOpen={mergeModalOpen}
            people={people}
            onClose={() => setMergeModalOpen(false)}
            onMerged={() => {
              void refreshWorkspace();
            }}
          />
          </DeferredModal>

          <DeferredModal active={ready && (conflictModalOpen)}>
          <ConflictResolverModal
            isOpen={conflictModalOpen}
            onClose={() => setConflictModalOpen(false)}
          />
          </DeferredModal>

          <DeferredModal active={ready && (Boolean(previewAttachment))}>
          <AttachmentViewerModal
            attachment={previewAttachment}
            onClose={() => setPreviewAttachment(null)}
            onDeleted={() => {
              void refreshWorkspace();
            }}
          />
          </DeferredModal>

          {/* AI Financial Copilot Chat Drawer */}
          <FinanceChatPanel />
        </div>
      </PlaidLinkProvider>
    </MotionConfig>
  );
}
