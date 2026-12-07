"use client";

import { useState } from "react";
import {
  Settings,
  Download,
  Upload,
  Lock,
  RefreshCw,
  Shield,
  AlertTriangle,
  Sun,
  Moon,
  Monitor,
  Mail,
  Database,
} from "lucide-react";
import { useWorkspace, clearDemoWorkspace } from "@/components/workspace-provider";
import { useTheme } from "@/components/theme-provider";
import { useLedgerStore } from "@/store/useLedgerStore";
import {
  getActiveDb,
  updateLocalPreferences,
  DEFAULT_PREFERENCES,
} from "@/database/dexie";
import {
  buildAstraBackupPayload,
  encryptBackupData,
  decryptBackupData,
  validateAndNormalizeBackup,
  executeBackupImport,
  type BackupImportPreview,
} from "@/database/backupEngine";
import {
  sendEmailOtpForRecovery,
  verifyEmailOtpForRecovery,
} from "@/database/syncEngine";
import { isSupabaseConfigured, getSupabaseBrowserClient } from "@/lib/supabase/client";
import { useDoodleToast } from "@/components/doodle-toast";

export function SettingsTab({
  onOpenConflicts,
}: {
  onOpenConflicts: () => void;
}) {
  const {
    preferences,
    people,
    activeTransactions,
    isDemoMode,
    switchDemoMode,
    triggerManualSync,
    refreshWorkspace,
  } = useWorkspace();
  const { theme, setTheme } = useTheme();
  const syncState = useLedgerStore((s) => s.syncState);
  const { showToast } = useDoodleToast();

  // Preferences form
  const [currency, setCurrency] = useState(preferences.currency || "INR");
  const [indianFormat, setIndianFormat] = useState(preferences.indianNumberFormat ?? true);
  const [dateFormat, setDateFormat] = useState(preferences.dateFormat || "DD MMM YYYY");
  const [timezone, setTimezone] = useState(preferences.timezone || "Asia/Kolkata");
  const [countryCode, setCountryCode] = useState(preferences.defaultCountryCode || "+91");
  const [defaultMethod, setDefaultMethod] = useState(preferences.defaultPaymentMethod || "Cash");
  const [homeTab, setHomeTab] = useState(preferences.homeTab || "overview");
  const [autoSync, setAutoSync] = useState(preferences.autoSync ?? true);
  const [waTemplate, setWaTemplate] = useState(preferences.whatsappMessageTemplate || "");
  const [reducedMotion, setReducedMotion] = useState(preferences.reducedMotion ?? false);

  // Encrypted backup & import preview state
  const [exportPassword, setExportPassword] = useState("");
  const [selectedPersonExport, setSelectedPersonExport] = useState("");
  const [importPreview, setImportPreview] = useState<BackupImportPreview | null>(null);
  const [importMode, setImportMode] = useState<"merge" | "replace">("merge");
  const [pendingDecryptPayload, setPendingDecryptPayload] = useState<string | null>(null);
  const [importPassword, setImportPassword] = useState("");
  const [importing, setImporting] = useState(false);
  const [syncing, setSyncing] = useState(false);

  // Optional Email OTP recovery linking
  const [otpEmail, setOtpEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);

  const savePrefs = async () => {
    await updateLocalPreferences({
      currency,
      indianNumberFormat: indianFormat,
      dateFormat,
      timezone,
      defaultCountryCode: countryCode,
      defaultPaymentMethod: defaultMethod,
      homeTab,
      autoSync,
      whatsappMessageTemplate: waTemplate,
      reducedMotion,
    });
    showToast("Preferences Saved", "Workspace settings updated.");
    refreshWorkspace();
  };

  const downloadBlob = (content: string, filename: string) => {
    const blob = new Blob([content], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportPlain = async (personOnly?: string) => {
    const payload = await buildAstraBackupPayload(
      personOnly ? { selectedPersonIds: [personOnly] } : undefined
    );
    const suffix = personOnly
      ? `person-${people.find((p) => p.id === personOnly)?.name.replace(/[^a-zA-Z0-9]/g, "_") || "ledger"}`
      : "full";
    downloadBlob(
      JSON.stringify(payload, null, 2),
      `astra-ledger-${suffix}-${new Date().toISOString().slice(0, 10)}.json`
    );
    showToast(
      "Plain JSON Exported",
      "Reminder: Plain JSON backups contain private financial records."
    );
  };

  const handleExportEncrypted = async () => {
    if (!exportPassword || exportPassword.length < 6) {
      showToast("Weak Password", "Use at least 6 characters for encrypted backup.", "info");
      return;
    }
    const payload = await buildAstraBackupPayload();
    const encrypted = await encryptBackupData(JSON.stringify(payload), exportPassword);
    setExportPassword("");
    downloadBlob(
      encrypted,
      `astra-ledger-encrypted-${new Date().toISOString().slice(0, 10)}.json`
    );
    showToast("Encrypted Backup Exported", "Protected with AES-256-GCM + PBKDF2.");
  };

  const handleFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = String(reader.result || "");
        const parsed = JSON.parse(text);
        if (parsed && parsed.encrypted) {
          setPendingDecryptPayload(text);
          setImportPreview(null);
        } else {
          setPendingDecryptPayload(null);
          const preview = validateAndNormalizeBackup(parsed);
          setImportPreview(preview);
        }
      } catch (err) {
        showToast(
          "Invalid Backup File",
          err instanceof Error ? err.message : "Could not parse JSON.",
          "info"
        );
      } finally {
        e.target.value = "";
      }
    };
    reader.readAsText(file);
  };

  const handleDecryptPreview = async () => {
    if (!pendingDecryptPayload || !importPassword) return;
    try {
      const decrypted = await decryptBackupData(pendingDecryptPayload, importPassword);
      const parsed = JSON.parse(decrypted);
      const preview = validateAndNormalizeBackup(parsed);
      setImportPreview(preview);
      setPendingDecryptPayload(null);
      setImportPassword("");
    } catch (err) {
      showToast(
        "Decryption Failed",
        err instanceof Error ? err.message : "Incorrect password.",
        "info"
      );
    }
  };

  const handleConfirmImport = async () => {
    if (!importPreview) return;
    if (
      importMode === "replace" &&
      !confirm(
        "REPLACE MODE will clear all active workspace records before importing. A recoverable JSON snapshot will be downloaded automatically first. Continue?"
      )
    ) {
      return;
    }

    setImporting(true);
    try {
      const res = await executeBackupImport(importPreview, importMode);
      if (res.recoverableSnapshot) {
        downloadBlob(
          JSON.stringify(res.recoverableSnapshot, null, 2),
          `astra-pre-replace-snapshot-${new Date().toISOString().slice(0, 10)}.json`
        );
      }
      showToast(
        "Backup Imported",
        `${res.importedPeople} people, ${res.importedTransactions} transactions, ${res.importedAllocations} allocations.`
      );
      setImportPreview(null);
      refreshWorkspace();
    } catch (err) {
      showToast("Import Failed", err instanceof Error ? err.message : "Error", "info");
    } finally {
      setImporting(false);
    }
  };

  const handleClearTransactions = async () => {
    if (!confirm("Move/clear all transactions from this local workspace? Export a backup first if needed.")) {
      return;
    }
    const db = getActiveDb();
    await db.transactions.clear();
    await db.paymentAllocations.clear();
    showToast("Transactions Cleared", "All local transactions removed.");
    refreshWorkspace();
  };

  const handleResetWorkspace = async () => {
    if (!confirm("RESET ENTIRE WORKSPACE? All local people, transactions, budgets, goals, and settings will be wiped.")) {
      return;
    }
    const db = getActiveDb();
    await Promise.all([
      db.people.clear(),
      db.transactions.clear(),
      db.paymentAllocations.clear(),
      db.attachments.clear(),
      db.emiSchedules.clear(),
      db.emiInstallments.clear(),
      db.recurringDefinitions.clear(),
      db.budgets.clear(),
      db.goals.clear(),
      db.quarantineItems.clear(),
      db.recycleBin.clear(),
      db.syncQueue.clear(),
    ]);
    await updateLocalPreferences(DEFAULT_PREFERENCES);
    showToast("Workspace Reset", "Local workspace restored to clean slate.");
    refreshWorkspace();
  };

  const handleDisconnectCloud = async () => {
    const sb = getSupabaseBrowserClient();
    if (sb) {
      await sb.auth.signOut();
    }
    useLedgerStore.getState().setSyncState({
      status: "local_only",
      authMode: "local",
      ownerId: null,
      ownerEmail: null,
    });
    showToast("Cloud Disconnected", "Signed out of cloud session; local data kept.");
  };

  return (
    <div className="space-y-6 font-hand max-w-4xl">
      <div className="flex items-center gap-2.5">
        <Settings className="h-7 w-7 text-[var(--color-primary)]" />
        <div>
          <h2 className="text-3xl sm:text-4xl font-black font-display tracking-tight">
            Settings, Sync &amp; Backups
          </h2>
          <p className="text-xs font-mono text-[var(--muted)]">
            Offline-first workspace preferences, cloud sync, encrypted JSON backups, and recovery
          </p>
        </div>
      </div>

      {/* 1. General & Appearance */}
      <div className="doodle-card p-6 space-y-4">
        <h3 className="font-display text-xl font-bold border-b border-dashed border-[var(--border-soft)] pb-2">
          General &amp; Appearance
        </h3>

        <div className="grid sm:grid-cols-3 gap-3 text-xs">
          <div>
            <label className="font-bold uppercase block mb-1">Default Currency</label>
            <select
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              className="doodle-input w-full text-xs font-mono"
            >
              {["INR", "USD", "EUR", "GBP", "AED", "JPY"].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-bold uppercase block mb-1">Timezone</label>
            <input
              type="text"
              value={timezone}
              onChange={(e) => setTimezone(e.target.value)}
              className="doodle-input w-full text-xs font-mono"
            />
          </div>
          <div>
            <label className="font-bold uppercase block mb-1">Country Code</label>
            <input
              type="text"
              value={countryCode}
              onChange={(e) => setCountryCode(e.target.value)}
              className="doodle-input w-full text-xs font-mono"
            />
          </div>
          <div>
            <label className="font-bold uppercase block mb-1">Date Format</label>
            <select
              value={dateFormat}
              onChange={(e) => setDateFormat(e.target.value)}
              className="doodle-input w-full text-xs"
            >
              <option value="DD MMM YYYY">DD MMM YYYY</option>
              <option value="YYYY-MM-DD">YYYY-MM-DD</option>
              <option value="MM/DD/YYYY">MM/DD/YYYY</option>
            </select>
          </div>
          <div>
            <label className="font-bold uppercase block mb-1">Default Payment Method</label>
            <select
              value={defaultMethod}
              onChange={(e) => setDefaultMethod(e.target.value)}
              className="doodle-input w-full text-xs"
            >
              {["Cash", "UPI", "Bank Transfer", "Debit Card", "Credit Card"].map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="font-bold uppercase block mb-1">Default Home View</label>
            <select
              value={homeTab}
              onChange={(e) => setHomeTab(e.target.value)}
              className="doodle-input w-full text-xs"
            >
              <option value="overview">Overview</option>
              <option value="people">People</option>
              <option value="ledger">Ledger</option>
              <option value="analytics">Trends</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 pt-2 text-xs">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={indianFormat}
              onChange={(e) => setIndianFormat(e.target.checked)}
            />
            Indian Currency Grouping (1,00,000)
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={reducedMotion}
              onChange={(e) => setReducedMotion(e.target.checked)}
            />
            Reduced Motion
          </label>
          <div className="flex items-center gap-1.5 ml-auto">
            <button
              type="button"
              onClick={() => setTheme("light")}
              className={`doodle-btn text-xs py-1 px-2.5 flex items-center gap-1 ${
                theme === "light" ? "doodle-btn-primary" : ""
              }`}
            >
              <Sun className="h-3.5 w-3.5" /> Light Sketchbook
            </button>
            <button
              type="button"
              onClick={() => setTheme("dark")}
              className={`doodle-btn text-xs py-1 px-2.5 flex items-center gap-1 ${
                theme === "dark" ? "doodle-btn-primary" : ""
              }`}
            >
              <Moon className="h-3.5 w-3.5" /> Dark Chalkboard
            </button>
            <button
              type="button"
              onClick={() => {
                const sys = window.matchMedia("(prefers-color-scheme: light)").matches
                  ? "light"
                  : "dark";
                setTheme(sys);
              }}
              className="doodle-btn text-xs py-1 px-2.5 flex items-center gap-1"
            >
              <Monitor className="h-3.5 w-3.5" /> System
            </button>
          </div>
        </div>

        {/* WhatsApp Template */}
        <div className="pt-2 space-y-1.5">
          <label className="text-xs font-bold uppercase block">
            WhatsApp Reminder Template (tokens: {"{name}"}, {"{amount}"}, {"{dueDate}"}, {"{notes}"}, {"{overdueDays}"})
          </label>
          <textarea
            rows={3}
            value={waTemplate}
            onChange={(e) => setWaTemplate(e.target.value)}
            className="doodle-input w-full text-xs"
          />
        </div>

        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => void savePrefs()}
            className="doodle-btn doodle-btn-primary text-xs px-5"
          >
            Save Settings
          </button>
        </div>
      </div>

      {/* 2. Cloud & Offline Storage */}
      <div className="doodle-card p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-dashed border-[var(--border-soft)] pb-2">
          <h3 className="font-display text-xl font-bold flex items-center gap-2">
            <Database className="h-5 w-5 text-[var(--color-primary)]" /> Cloud &amp; Offline Storage
          </h3>
          <span className="doodle-badge uppercase text-[10px]">
            {isSupabaseConfigured() ? syncState.status : "Local-First Offline Mode"}
          </span>
        </div>

        <div className="grid sm:grid-cols-4 gap-3 text-xs font-mono">
          <div>
            <span className="text-[var(--muted)] block text-[10px]">RECORDS STORED</span>
            <strong>
              {people.length} people · {activeTransactions.length} txs
            </strong>
          </div>
          <div>
            <span className="text-[var(--muted)] block text-[10px]">PENDING / FAILED</span>
            <strong>
              {syncState.pendingCount} pending · {syncState.failedCount} failed
            </strong>
          </div>
          <div>
            <span className="text-[var(--muted)] block text-[10px]">LAST SYNC</span>
            <strong>
              {syncState.lastSyncedAt
                ? new Date(syncState.lastSyncedAt).toLocaleString()
                : "Never"}
            </strong>
          </div>
          <div>
            <span className="text-[var(--muted)] block text-[10px]">SESSION MODE</span>
            <strong>{syncState.authMode}</strong>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-xs cursor-pointer">
            <input
              type="checkbox"
              checked={autoSync}
              onChange={(e) => {
                setAutoSync(e.target.checked);
                void updateLocalPreferences({ autoSync: e.target.checked });
              }}
            />
            Automatic Background Sync
          </label>

          <button
            type="button"
            disabled={syncing || !isSupabaseConfigured()}
            onClick={async () => {
              setSyncing(true);
              await triggerManualSync();
              setSyncing(false);
              showToast("Sync Triggered", "Cloud sync cycle finished.");
            }}
            className="doodle-btn doodle-btn-primary text-xs py-1.5 px-3 flex items-center gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`} />
            Sync Now
          </button>

          {syncState.conflictCount > 0 && (
            <button
              type="button"
              onClick={onOpenConflicts}
              className="doodle-btn text-xs py-1.5 px-3 text-[var(--color-danger)]"
            >
              Resolve Conflicts ({syncState.conflictCount})
            </button>
          )}
        </div>

        {/* Optional Email OTP Recovery */}
        {isSupabaseConfigured() && (
          <div className="rounded-xl border border-dashed border-[var(--border-soft)] p-3.5 space-y-2 bg-[var(--surface-2)]/40 text-xs">
            <p className="font-bold flex items-center gap-1.5">
              <Mail className="h-3.5 w-3.5 text-[var(--color-primary)]" /> Optional Email OTP Recovery &amp; Multi-Device Linking
            </p>
            <p className="text-[var(--muted)]">
              Anonymous cloud sessions work automatically on this browser, but clearing browser storage or switching devices requires linking an email or exporting a JSON backup.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="email"
                placeholder="you@example.com"
                value={otpEmail}
                onChange={(e) => setOtpEmail(e.target.value)}
                className="doodle-input text-xs flex-1 min-w-[200px]"
              />
              {!otpSent ? (
                <button
                  type="button"
                  onClick={async () => {
                    const res = await sendEmailOtpForRecovery(otpEmail);
                    if (res.ok) {
                      setOtpSent(true);
                      showToast("OTP Sent", "Check your inbox for the verification code.");
                    } else {
                      showToast("OTP Error", res.error || "Failed", "info");
                    }
                  }}
                  className="doodle-btn text-xs"
                >
                  Send Recovery OTP
                </button>
              ) : (
                <>
                  <input
                    type="text"
                    placeholder="6-digit OTP"
                    value={otpCode}
                    onChange={(e) => setOtpCode(e.target.value)}
                    className="doodle-input text-xs w-28 font-mono"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await verifyEmailOtpForRecovery(otpEmail, otpCode);
                      if (res.ok) {
                        setOtpSent(false);
                        showToast("Account Linked", "Cloud recovery enabled.");
                      } else {
                        showToast("Verification Failed", res.error || "Invalid code", "info");
                      }
                    }}
                    className="doodle-btn doodle-btn-primary text-xs"
                  >
                    Verify
                  </button>
                </>
              )}
            </div>
          </div>
        )}
      </div>

      {/* 3. JSON Backup & Restore (Legacy + Modern Encrypted) */}
      <div className="doodle-card p-6 space-y-4">
        <div className="flex items-center justify-between border-b border-dashed border-[var(--border-soft)] pb-2">
          <h3 className="font-display text-xl font-bold flex items-center gap-2">
            <Shield className="h-5 w-5 text-[var(--color-success)]" /> JSON Backup &amp; Restore
          </h3>
          <span className="text-[11px] font-mono text-[var(--muted)]">
            Compatible with My Ledger Pro v1/v2 &amp; AES-256-GCM
          </span>
        </div>

        <p className="text-xs text-[var(--muted)]">
          Encrypted backups are strongly recommended because plain JSON files store private financial details unencrypted.
        </p>

        {/* Export Controls */}
        <div className="grid sm:grid-cols-2 gap-3">
          <div className="rounded-xl border border-dashed border-[var(--border-soft)] p-3.5 space-y-2.5">
            <p className="text-xs font-bold uppercase">Export Backups</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void handleExportPlain()}
                className="doodle-btn text-xs py-1.5 px-3 flex items-center gap-1"
              >
                <Download className="h-3.5 w-3.5" /> Export Full JSON
              </button>
              <div className="flex gap-1.5 w-full">
                <select
                  value={selectedPersonExport}
                  onChange={(e) => setSelectedPersonExport(e.target.value)}
                  className="doodle-input text-xs flex-1 py-1"
                >
                  <option value="">-- Export Single Person Ledger --</option>
                  {people.filter((p) => !p.deleted).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!selectedPersonExport}
                  onClick={() => void handleExportPlain(selectedPersonExport)}
                  className="doodle-btn text-xs py-1 px-2.5"
                >
                  Export
                </button>
              </div>
            </div>

            <div className="flex gap-2 pt-1">
              <input
                type="password"
                placeholder="Encryption password (min 6 chars)"
                value={exportPassword}
                onChange={(e) => setExportPassword(e.target.value)}
                className="doodle-input text-xs flex-1 py-1.5"
              />
              <button
                type="button"
                onClick={() => void handleExportEncrypted()}
                className="doodle-btn doodle-btn-primary text-xs py-1.5 px-3 flex items-center gap-1"
              >
                <Lock className="h-3.5 w-3.5" /> Encrypted
              </button>
            </div>
          </div>

          {/* Import Controls */}
          <div className="rounded-xl border border-dashed border-[var(--border-soft)] p-3.5 space-y-2.5">
            <p className="text-xs font-bold uppercase">Import JSON / Encrypted Backup</p>
            <label className="doodle-btn doodle-btn-primary w-full py-2 text-xs cursor-pointer flex items-center justify-center gap-1.5">
              <Upload className="h-3.5 w-3.5" /> Select Backup File (.json)
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleFileSelected}
                className="sr-only"
              />
            </label>

            {pendingDecryptPayload && (
              <div className="flex gap-2 pt-1">
                <input
                  type="password"
                  placeholder="Enter backup password"
                  value={importPassword}
                  onChange={(e) => setImportPassword(e.target.value)}
                  className="doodle-input text-xs flex-1 py-1.5"
                />
                <button
                  type="button"
                  onClick={() => void handleDecryptPreview()}
                  className="doodle-btn doodle-btn-primary text-xs py-1.5 px-3"
                >
                  Unlock
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Import Validation Preview */}
        {importPreview && (
          <div className="rounded-xl border-2 border-[var(--color-primary)] bg-[var(--color-primary)]/10 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <strong className="font-display text-sm">
                Import Validation Preview ({importPreview.sourceFormat} · v{importPreview.sourceVersion})
              </strong>
              <span className="font-mono">Currency: {importPreview.currency}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono">
              <div>People: {importPreview.peopleCount}</div>
              <div>Transactions: {importPreview.transactionsCount}</div>
              <div>Allocations: {importPreview.allocationsCount}</div>
              <div>Attachments: {importPreview.attachmentsCount}</div>
            </div>
            {importPreview.warnings.length > 0 && (
              <div className="text-[var(--color-warning)] space-y-0.5">
                {importPreview.warnings.map((w, i) => (
                  <p key={i}>⚠ {w}</p>
                ))}
              </div>
            )}
            {importPreview.errors.length > 0 && (
              <div className="text-[var(--color-danger)] space-y-0.5">
                {importPreview.errors.map((err, i) => (
                  <p key={i}>✖ {err}</p>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
              <div className="flex gap-3">
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="radio"
                    checked={importMode === "merge"}
                    onChange={() => setImportMode("merge")}
                  />
                  Merge With Existing (Idempotent)
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer text-[var(--color-danger)]">
                  <input
                    type="radio"
                    checked={importMode === "replace"}
                    onChange={() => setImportMode("replace")}
                  />
                  Replace Existing Data
                </label>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setImportPreview(null)}
                  className="doodle-btn text-xs py-1 px-3"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importing || importPreview.errors.length > 0}
                  onClick={() => void handleConfirmImport()}
                  className="doodle-btn doodle-btn-primary text-xs py-1 px-4"
                >
                  {importing ? "Importing..." : "Confirm Import"}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4. Demo Data & Dangerous Actions */}
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="doodle-card p-5 space-y-3">
          <h4 className="font-display text-lg font-bold">Isolated Demo Workspace</h4>
          <p className="text-xs text-[var(--muted)]">
            Demo records live in an isolated sandbox (`AstraLedger_demo`) and never mix with or sync to your real financial workspace.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void switchDemoMode(!isDemoMode)}
              className="doodle-btn doodle-btn-primary text-xs py-1.5 px-3"
            >
              {isDemoMode ? "Exit Demo Workspace" : "Load Isolated Demo Workspace"}
            </button>
            <button
              type="button"
              onClick={async () => {
                await clearDemoWorkspace();
                showToast("Demo Cleared", "Demo sandbox wiped.");
                refreshWorkspace();
              }}
              className="doodle-btn text-xs py-1.5 px-3"
            >
              Remove Demo Records
            </button>
          </div>
        </div>

        <div className="doodle-card p-5 space-y-3 border-[var(--color-danger)]">
          <h4 className="font-display text-lg font-bold text-[var(--color-danger)] flex items-center gap-1.5">
            <AlertTriangle className="h-4 w-4" /> Dangerous Actions
          </h4>
          <p className="text-xs text-[var(--muted)]">
            Destructive actions permanently remove local data. Export a JSON backup first.
          </p>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleClearTransactions()}
              className="doodle-btn text-xs py-1.5 px-3 text-[var(--color-danger)]"
            >
              Clear Transactions
            </button>
            <button
              type="button"
              onClick={() => void handleResetWorkspace()}
              className="doodle-btn text-xs py-1.5 px-3 text-[var(--color-danger)]"
            >
              Reset Workspace
            </button>
            {isSupabaseConfigured() && (
              <button
                type="button"
                onClick={() => void handleDisconnectCloud()}
                className="doodle-btn text-xs py-1.5 px-3"
              >
                Disconnect Cloud
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
