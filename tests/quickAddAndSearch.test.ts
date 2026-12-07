import { describe, it, expect } from "vitest";
import { parseQuickAddCommand } from "@/lib/quick-add";
import { performUniversalSearch, fuzzyMatch } from "@/engine/searchEngine";
import { buildWhatsAppReminder } from "@/engine/whatsapp";
import { sanitizeCSVField, sanitizeSpreadsheetValue, cleanPhoneString } from "@/lib/money";
import type { CanonicalTransaction, Person } from "@/lib/types";

describe("Quick-Add NLP, Universal Search, WhatsApp Reminders & Security Sanitization", () => {
  it("Parses all common lending and personal finance Quick-Add phrases accurately", () => {
    const r1 = parseQuickAddCommand("Gave Rahul 5000 today");
    expect(r1?.type).toBe("given");
    expect(r1?.amount).toBe(5000);
    expect(r1?.personName).toBe("Rahul");

    const r2 = parseQuickAddCommand("Lent 2500 to Amit via UPI");
    expect(r2?.type).toBe("given");
    expect(r2?.amount).toBe(2500);
    expect(r2?.personName).toBe("Amit");
    expect(r2?.paymentMethod).toBe("UPI");

    const rAlphanum = parseQuickAddCommand("Lent 2500 to E2EPerson via UPI");
    expect(rAlphanum?.type).toBe("given");
    expect(rAlphanum?.amount).toBe(2500);
    expect(rAlphanum?.personName).toBe("E2EPerson");

    const r3 = parseQuickAddCommand("Borrowed 20000 from Mohan");
    expect(r3?.type).toBe("borrowed");
    expect(r3?.amount).toBe(20000);
    expect(r3?.personName).toBe("Mohan");

    const r4 = parseQuickAddCommand("Received 3000 from Rahul");
    expect(r4?.type).toBe("received");
    expect(r4?.amount).toBe(3000);
    expect(r4?.personName).toBe("Rahul");

    const r5 = parseQuickAddCommand("Repaid 5000 to Mohan");
    expect(r5?.type).toBe("repaid");
    expect(r5?.amount).toBe(5000);
    expect(r5?.personName).toBe("Mohan");

    const r6 = parseQuickAddCommand("Spent 450 on lunch");
    expect(r6?.type).toBe("expense");
    expect(r6?.amount).toBe(450);
    expect(r6?.primaryCategory).toBe("FOOD_AND_DRINK");

    const r7 = parseQuickAddCommand("Salary 85000");
    expect(r7?.type).toBe("income");
    expect(r7?.amount).toBe(85000);

    // Ambiguous phrase prompts user confirmation
    const rAmbiguous = parseQuickAddCommand("Received 4000");
    expect(rAmbiguous?.ambiguous).toBe(true);
    expect(rAmbiguous?.amount).toBe(4000);
  });

  it("Test 15: Universal Search matches partial and typo queries (Levenshtein tolerance)", () => {
    const people: Person[] = [
      {
        id: "p1",
        userId: "u1",
        name: "Ravinder Sharma",
        phone: "+91 9811122233",
        company: "Acme Corp",
        tags: ["vip"],
        favorite: true,
        archived: false,
        deleted: false,
        version: 1,
        createdAt: "2026-10-01T00:00:00Z",
        updatedAt: "2026-10-01T00:00:00Z",
      },
    ];
    const txs: CanonicalTransaction[] = [
      {
        id: "t1",
        userId: "u1",
        personId: "p1",
        type: "given",
        amount: 2500,
        amountMinor: 250000,
        currency: "INR",
        date: "2026-10-10",
        dueDate: "2026-10-15",
        name: "Laptop Repair Advance",
        category: "Personal Loan",
        paymentMethod: "UPI",
        tags: [],
        priority: "high",
        status: "pending",
        source: "manual",
        recurring: false,
        attachments: [],
        deleted: false,
        version: 1,
        createdAt: "2026-10-10T00:00:00Z",
        updatedAt: "2026-10-10T00:00:00Z",
      },
    ];

    // Typo tolerance: "Ravindr" -> matches "Ravinder"
    expect(fuzzyMatch("Ravindr", "Ravinder Sharma")).toBe(true);
    const res1 = performUniversalSearch("Ravindr", people, txs, { amountMin: 2000 });
    expect(res1.people.length).toBe(1);

    // Typo on transaction title: "Lapto" -> matches "Laptop Repair Advance"
    const res2 = performUniversalSearch("Lapto", people, txs, { types: ["given"] });
    expect(res2.transactions.length).toBe(1);
  });

  it("WhatsApp Reminder cleans directional phone chars, adds +91 fallback, and encodes remaining balance", () => {
    const person: Person = {
      id: "p1",
      userId: "u1",
      name: "Rahul",
      phone: "\u202a98765 43210\u202c",
      tags: [],
      favorite: false,
      archived: false,
      deleted: false,
      version: 1,
      createdAt: "2026-10-01T00:00:00Z",
      updatedAt: "2026-10-01T00:00:00Z",
    };
    expect(cleanPhoneString(person.phone)).toBe("98765 43210");

    const tx: CanonicalTransaction = {
      id: "t1",
      userId: "u1",
      personId: "p1",
      type: "given",
      amount: 5000,
      amountMinor: 500000,
      currency: "INR",
      date: "2026-10-01",
      dueDate: "2026-10-05",
      name: "Emergency medical",
      category: "Personal Loan",
      paymentMethod: "UPI",
      tags: [],
      priority: "high",
      status: "pending",
      source: "manual",
      recurring: false,
      attachments: [],
      deleted: false,
      version: 1,
      createdAt: "2026-10-01T00:00:00Z",
      updatedAt: "2026-10-01T00:00:00Z",
    };

    const payload = buildWhatsAppReminder(tx, person, "INR", undefined, 3200, "+91");
    expect(payload.whatsappUrl).toContain("https://wa.me/919876543210");
    expect(payload.messageText).toContain("3,200");
    expect(payload.isFullySettled).toBe(false);
  });

  it("CSV and Spreadsheet formula injection prevention (CWE-1236)", () => {
    expect(sanitizeCSVField("=cmd|' /C calc'!A0")).toBe(`"'=cmd|' /C calc'!A0"`);
    expect(sanitizeSpreadsheetValue("+SUM(A1:A5)")).toBe("'+SUM(A1:A5)");
    expect(sanitizeSpreadsheetValue("@HYPERLINK()")).toBe("'@HYPERLINK()");
    expect(sanitizeSpreadsheetValue("-1+1")).toBe("'-1+1");
    expect(sanitizeCSVField("Coffee & Muffin")).toBe(`"Coffee & Muffin"`);
  });
});
