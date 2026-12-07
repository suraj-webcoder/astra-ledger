"use client";

import { useMemo, useState } from "react";
import { FileBarChart2, Download, Printer } from "lucide-react";
import { useWorkspace } from "@/components/workspace-provider";
import {
  calculateCustomerSummary,
  calculatePaymentMethodBreakdown,
  calculateCustomerOverdue,
} from "@/engine/calculationEngine";
import {
  formatCurrency,
  formatDate,
  sanitizeCSVField,
  sanitizeSpreadsheetValue,
  daysUntilDue,
} from "@/lib/money";
import { useDoodleToast } from "@/components/doodle-toast";

type ReportType =
  | "receivables"
  | "payables"
  | "overdue"
  | "active_loans"
  | "settled_loans"
  | "payment_history"
  | "monthly_lending"
  | "payment_methods"
  | "emi"
  | "income_expense"
  | "person_statement";

export function ReportsTab() {
  const { people, activeTransactions, allocations, emiSchedules, preferences } = useWorkspace();
  const { showToast } = useDoodleToast();

  const [reportType, setReportType] = useState<ReportType>("receivables");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [personFilter, setPersonFilter] = useState("");
  const [currencyFilter, setCurrencyFilter] = useState(preferences.currency || "INR");

  const fmt = (v: number) =>
    formatCurrency(v, currencyFilter, preferences.indianNumberFormat);
  const personMap = useMemo(() => new Map(people.map((p) => [p.id, p])), [people]);

  const filteredTxs = useMemo(() => {
    return activeTransactions.filter((t) => {
      if ((t.currency || "INR") !== currencyFilter) return false;
      if (dateFrom && t.date < dateFrom) return false;
      if (dateTo && t.date > dateTo) return false;
      if (personFilter && t.personId !== personFilter) return false;
      return true;
    });
  }, [activeTransactions, currencyFilter, dateFrom, dateTo, personFilter]);

  const reportData = useMemo((): {
    title: string;
    columns: string[];
    rows: Array<Array<string | number>>;
  } => {
    const activePeopleAll = people.filter((p) => !p.deleted);

    if (reportType === "receivables") {
      const rows = activePeopleAll
        .filter((p) => !personFilter || p.id === personFilter)
        .map((p) => {
          const calc = calculateCustomerSummary(filteredTxs, p.id, allocations, currencyFilter);
          return { p, calc };
        })
        .filter((x) => x.calc.outstandingReceivable > 0)
        .sort((a, b) => b.calc.outstandingReceivable - a.calc.outstandingReceivable)
        .map(({ p, calc }) => [
          p.name,
          p.phone || "-",
          calc.given,
          calc.received,
          calc.outstandingReceivable,
          calc.overdueReceivable,
        ]);

      return {
        title: "Receivable Report (Money Owed to You)",
        columns: ["Person", "Phone", "Total Given", "Received", "Outstanding Receivable", "Overdue"],
        rows,
      };
    }

    if (reportType === "payables") {
      const rows = activePeopleAll
        .filter((p) => !personFilter || p.id === personFilter)
        .map((p) => {
          const calc = calculateCustomerSummary(filteredTxs, p.id, allocations, currencyFilter);
          return { p, calc };
        })
        .filter((x) => x.calc.outstandingPayable > 0)
        .sort((a, b) => b.calc.outstandingPayable - a.calc.outstandingPayable)
        .map(({ p, calc }) => [
          p.name,
          p.phone || "-",
          calc.borrowed,
          calc.repaid,
          calc.outstandingPayable,
          calc.overduePayable,
        ]);

      return {
        title: "Payable Report (Money You Owe)",
        columns: ["Person", "Phone", "Total Borrowed", "Repaid", "Outstanding Payable", "Overdue"],
        rows,
      };
    }

    if (reportType === "overdue" || reportType === "active_loans" || reportType === "settled_loans") {
      const rows: Array<Array<string | number>> = [];
      for (const p of activePeopleAll) {
        if (personFilter && p.id !== personFilter) continue;
        const pTxs = filteredTxs.filter((t) => t.personId === p.id);
        const { txAllocationMap } = calculateCustomerOverdue(pTxs, allocations);
        for (const t of pTxs) {
          if (t.type !== "given" && t.type !== "borrowed") continue;
          const st = txAllocationMap.get(t.id);
          if (!st) continue;
          if (reportType === "overdue" && st.status !== "overdue") continue;
          if (reportType === "active_loans" && st.isFullySettled) continue;
          if (reportType === "settled_loans" && !st.isFullySettled) continue;
          const days = t.dueDate ? daysUntilDue(t.dueDate) : null;
          rows.push([
            p.name,
            t.date,
            t.dueDate || "-",
            t.type.toUpperCase(),
            st.originalAmount,
            st.allocatedAmount,
            st.remainingAmount,
            days !== null && days < 0 ? `${Math.abs(days)}d overdue` : st.status,
          ]);
        }
      }
      return {
        title:
          reportType === "overdue"
            ? "Overdue Payments Report"
            : reportType === "active_loans"
            ? "Active Loans Report"
            : "Settled Loans Report",
        columns: ["Person", "Date", "Due Date", "Type", "Original", "Paid", "Remaining", "Status"],
        rows,
      };
    }

    if (reportType === "payment_methods") {
      const breakdown = calculatePaymentMethodBreakdown(filteredTxs, currencyFilter);
      return {
        title: "Payment Method Breakdown",
        columns: ["Payment Method", "Transactions", "Total Outflow", "Total Inflow"],
        rows: breakdown.map((b) => [b.method, b.count, b.totalOutflow, b.totalInflow]),
      };
    }

    if (reportType === "monthly_lending") {
      const byMonth = new Map<
        string,
        { given: number; received: number; borrowed: number; repaid: number }
      >();
      for (const t of filteredTxs) {
        if (!["given", "received", "borrowed", "repaid"].includes(t.type)) continue;
        const ym = t.date.slice(0, 7);
        const cur = byMonth.get(ym) || { given: 0, received: 0, borrowed: 0, repaid: 0 };
        cur[t.type as "given" | "received" | "borrowed" | "repaid"] += t.amount;
        byMonth.set(ym, cur);
      }
      const rows = Array.from(byMonth.entries())
        .sort((a, b) => b[0].localeCompare(a[0]))
        .map(([ym, v]) => [ym, v.given, v.received, v.borrowed, v.repaid]);

      return {
        title: "Monthly Lending & Repayment Report",
        columns: ["Month", "Given", "Received", "Borrowed", "Repaid"],
        rows,
      };
    }

    if (reportType === "emi") {
      return {
        title: "EMI Schedules Report",
        columns: ["Person", "Start Date", "Method", "Rate %", "Installments", "EMI Amount", "Status"],
        rows: emiSchedules
          .filter((s) => !s.deleted && (!personFilter || s.personId === personFilter))
          .map((s) => [
            personMap.get(s.personId)?.name || "Unknown",
            s.startDate,
            s.interestMethod,
            s.interestRate,
            `${s.paidInstallments}/${s.totalInstallments}`,
            s.installmentAmount,
            s.status,
          ]),
      };
    }

    if (reportType === "income_expense") {
      const rows = filteredTxs
        .filter((t) => t.type === "income" || t.type === "expense")
        .map((t) => [
          t.date,
          t.type.toUpperCase(),
          t.name,
          t.category,
          t.paymentMethod,
          t.amount,
        ]);
      return {
        title: "Income & Expense Report (Excluding Loan Principal)",
        columns: ["Date", "Type", "Description", "Category", "Method", "Amount"],
        rows,
      };
    }

    // payment_history or person_statement
    const rows = filteredTxs.map((t) => [
      t.date,
      personMap.get(t.personId || "")?.name || "-",
      t.type.toUpperCase(),
      t.name || t.notes || "-",
      t.category,
      t.paymentMethod,
      t.amount,
      t.status,
    ]);
    return {
      title:
        reportType === "person_statement" && personFilter
          ? `Statement — ${personMap.get(personFilter)?.name || ""}`
          : "Complete Payment & Transaction History",
      columns: ["Date", "Person", "Type", "Description", "Category", "Method", "Amount", "Status"],
      rows,
    };
  }, [reportType, people, filteredTxs, allocations, currencyFilter, personFilter, emiSchedules, personMap]);

  const exportCsv = () => {
    const headerLine = reportData.columns.map(sanitizeCSVField).join(",");
    const bodyLines = reportData.rows.map((r) => r.map(sanitizeCSVField).join(","));
    const csv = [headerLine, ...bodyLines].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `astra-report-${reportType}-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("CSV Exported", reportData.title);
  };

  const exportXlsx = async () => {
    try {
    const XLSX = await import("xlsx");
    const safeRows = reportData.rows.map((r) => r.map(sanitizeSpreadsheetValue));
    const ws = XLSX.utils.aoa_to_sheet([reportData.columns, ...safeRows]);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Report");
    XLSX.writeFile(wb, `astra-report-${reportType}-${new Date().toISOString().slice(0, 10)}.xlsx`);
    showToast("Excel Exported", reportData.title);
    } catch { showToast("Excel Export Failed", "Please try again when the spreadsheet module is available.", "info"); }
  };

  return (
    <div className="space-y-6 font-hand">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <FileBarChart2 className="h-7 w-7 text-[var(--color-primary)]" />
          <div>
            <h2 className="text-3xl sm:text-4xl font-black font-display tracking-tight">
              Financial Reports &amp; Statements
            </h2>
            <p className="text-xs font-mono text-[var(--muted)]">
              Formula-safe CSV &amp; Excel exports, printable statements, and PDF via Print
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2 print:hidden">
          <button type="button" onClick={exportCsv} className="doodle-btn text-xs flex items-center gap-1">
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button type="button" onClick={exportXlsx} className="doodle-btn text-xs flex items-center gap-1">
            <Download className="h-3.5 w-3.5" /> Excel (.xlsx)
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="doodle-btn doodle-btn-primary text-xs flex items-center gap-1"
          >
            <Printer className="h-3.5 w-3.5" /> Print / PDF
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="doodle-card p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-3 print:hidden">
        <select
          value={reportType}
          onChange={(e) => setReportType(e.target.value as ReportType)}
          className="doodle-input text-xs font-bold"
        >
          <option value="receivables">Receivable Report</option>
          <option value="payables">Payable Report</option>
          <option value="overdue">Overdue Payments</option>
          <option value="active_loans">Active Loans</option>
          <option value="settled_loans">Settled Loans</option>
          <option value="person_statement">Individual Person Statement</option>
          <option value="payment_history">Payment History</option>
          <option value="monthly_lending">Monthly Lending &amp; Repayment</option>
          <option value="payment_methods">Payment Method Breakdown</option>
          <option value="emi">EMI Report</option>
          <option value="income_expense">Income &amp; Expense Report</option>
        </select>

        <select
          value={personFilter}
          onChange={(e) => setPersonFilter(e.target.value)}
          className="doodle-input text-xs"
        >
          <option value="">All People</option>
          {people.filter((p) => !p.deleted).map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>

        <select
          value={currencyFilter}
          onChange={(e) => setCurrencyFilter(e.target.value)}
          className="doodle-input text-xs font-mono"
        >
          {["INR", "USD", "EUR", "GBP", "AED", "JPY"].map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => setDateFrom(e.target.value)}
          className="doodle-input text-xs"
          title="From Date"
        />
        <input
          type="date"
          value={dateTo}
          onChange={(e) => setDateTo(e.target.value)}
          className="doodle-input text-xs"
          title="To Date"
        />
      </div>

      {/* Report Table */}
      <div className="doodle-card p-6 space-y-4">
        <div className="flex items-center justify-between border-b-2 border-dashed border-[var(--border-soft)] pb-3">
          <div>
            <h3 className="font-display text-xl font-bold">{reportData.title}</h3>
            <p className="text-xs font-mono text-[var(--muted)]">
              Generated {formatDate(new Date().toISOString().slice(0, 10))} · {reportData.rows.length} rows · {currencyFilter}
            </p>
          </div>
        </div>

        <div className="overflow-x-auto">
          {reportData.rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-[var(--muted)]">
              No records match the selected report filters.
            </p>
          ) : (
            <table className="w-full text-sm text-left">
              <thead>
                <tr className="border-b-2 border-[var(--border)] font-display text-xs uppercase">
                  {reportData.columns.map((col) => (
                    <th key={col} className="py-2 pr-4">
                      {col}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-dashed divide-[var(--border-soft)]">
                {reportData.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-[var(--surface-2)]/40">
                    {row.map((cell, cIdx) => {
                      const colName = reportData.columns[cIdx] || "";
                      const isMoney =
                        typeof cell === "number" &&
                        !colName.toLowerCase().includes("count") &&
                        !colName.toLowerCase().includes("transactions") &&
                        !colName.toLowerCase().includes("rate");
                      return (
                        <td
                          key={cIdx}
                          className={`py-2.5 pr-4 ${
                            typeof cell === "number" ? "font-mono font-bold" : ""
                          }`}
                        >
                          {isMoney ? fmt(cell) : String(cell)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
}
