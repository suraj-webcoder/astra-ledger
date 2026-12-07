import type { TransactionType } from "@/lib/types";
import { toDateOnlyString } from "@/lib/money";

const CATEGORY_KEYWORDS: Array<{ category: string; keywords: string[] }> = [
  { category: "FOOD_AND_DRINK", keywords: ["food", "groceries", "grocery", "restaurant", "coffee", "lunch", "dinner", "cafe", "tea"] },
  { category: "TRANSPORTATION", keywords: ["uber", "ola", "taxi", "fuel", "petrol", "diesel", "metro", "bus", "flight", "train"] },
  { category: "RENT_AND_UTILITIES", keywords: ["rent", "electricity", "water", "internet", "wifi", "utility", "gas", "bill"] },
  { category: "SHOPPING", keywords: ["amazon", "flipkart", "shopping", "clothes", "purchase", "shoes", "keyboard"] },
  { category: "ENTERTAINMENT", keywords: ["movie", "netflix", "spotify", "game", "cinema"] },
  { category: "INCOME", keywords: ["salary", "payroll", "freelance", "bonus", "dividend", "wage"] },
];

const PAYMENT_METHOD_PATTERNS: Array<{ method: string; regex: RegExp }> = [
  { method: "UPI", regex: /\b(upi|gpay|google pay|phonepe|paytm|bhim)\b/i },
  { method: "Bank Transfer", regex: /\b(bank|neft|imps|rtgs|transfer|wire)\b/i },
  { method: "Credit Card", regex: /\b(credit card|cc)\b/i },
  { method: "Debit Card", regex: /\b(debit card|card|atm)\b/i },
  { method: "Cheque", regex: /\b(cheque|check)\b/i },
  { method: "Wallet", regex: /\b(wallet)\b/i },
  { method: "Cash", regex: /\b(cash)\b/i },
];

export interface QuickAddParsedResult {
  type: TransactionType;
  amount: number;
  name: string;
  personName?: string;
  date: string;
  dueDate?: string;
  paymentMethod: string;
  primaryCategory: string;
  notes: string;
  ambiguous: boolean;
  confidence: "high" | "medium";
}

function resolveDateTokens(lower: string): string {
  const now = new Date();
  if (lower.includes("yesterday")) {
    now.setDate(now.getDate() - 1);
    return toDateOnlyString(now);
  }
  if (lower.includes("tomorrow")) {
    now.setDate(now.getDate() + 1);
    return toDateOnlyString(now);
  }
  const explicit = lower.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (explicit) return explicit[1];
  return toDateOnlyString(now);
}

function resolveDueDate(lower: string): string | undefined {
  const dueMatch = lower.match(/\bdue\s+(next\s+month|next\s+week|tomorrow|in\s+(\d+)\s+days?|on\s+(20\d{2}-\d{2}-\d{2})|(20\d{2}-\d{2}-\d{2}))/);
  if (!dueMatch) return undefined;

  const base = new Date();
  if (dueMatch[3]) return dueMatch[3];
  if (dueMatch[4]) return dueMatch[4];
  if (dueMatch[1].includes("next month")) {
    base.setMonth(base.getMonth() + 1);
    return toDateOnlyString(base);
  }
  if (dueMatch[1].includes("next week")) {
    base.setDate(base.getDate() + 7);
    return toDateOnlyString(base);
  }
  if (dueMatch[1].includes("tomorrow")) {
    base.setDate(base.getDate() + 1);
    return toDateOnlyString(base);
  }
  if (dueMatch[2]) {
    base.setDate(base.getDate() + parseInt(dueMatch[2], 10));
    return toDateOnlyString(base);
  }
  return undefined;
}

function detectPaymentMethod(input: string): string {
  for (const entry of PAYMENT_METHOD_PATTERNS) {
    if (entry.regex.test(input)) return entry.method;
  }
  return "Cash";
}

function cleanPersonCandidate(raw: string): string {
  return raw
    .replace(/\b(today|yesterday|tomorrow|via|through|by|using|on|in|for|due|next|month|week|cash|upi|bank|transfer|card)\b.*$/i, "")
    .replace(/[^a-zA-Z0-9\s.'-]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

/**
 * Deterministic offline-capable NLP parser supporting personal lending + normal income/expense.
 */
export function parseQuickAddCommand(
  input: string,
  knownPeopleNames: string[] = []
): QuickAddParsedResult | null {
  const normalized = input.trim();
  if (!normalized) return null;

  const lower = normalized.toLowerCase();
  const amountMatch = normalized.match(/(?:₹|rs\.?|inr|\$)?\s*(\d[\d,]*(?:\.\d{1,2})?)/i);
  if (!amountMatch) return null;

  const rawAmount = Number(amountMatch[1].replace(/,/g, ""));
  if (!Number.isFinite(rawAmount) || rawAmount <= 0) return null;

  const date = resolveDateTokens(lower);
  const dueDate = resolveDueDate(lower);
  const paymentMethod = detectPaymentMethod(normalized);

  // Strip due phrase & payment method phrase for cleaner entity extraction
  const stripped = normalized
    .replace(/\bdue\s+(?:next\s+month|next\s+week|tomorrow|in\s+\d+\s+days?|(?:on\s+)?20\d{2}-\d{2}-\d{2})/gi, "")
    .replace(/\b(?:through|via|by|using)\s+(?:upi|gpay|phonepe|paytm|cash|bank\s+transfer|bank|card|cheque|wallet)\b/gi, "")
    .replace(/\b(?:today|yesterday|tomorrow)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  // Check explicit lending patterns first
  // 1. GIVEN: "Gave Rahul 5000", "Lent Amit 10000", "Gave 5000 to Rahul"
  const gaveBeforeAmt = stripped.match(/^(?:i\s+)?(?:gave|lent|loaned)\s+(?:to\s+)?([a-zA-Z][a-zA-Z0-9\s.'-]{1,40}?)\s+(?:₹|rs\.?|inr|\$)?\s*\d/i);
  const gaveAfterAmt = stripped.match(/^(?:i\s+)?(?:gave|lent|loaned)\s+(?:₹|rs\.?|inr|\$)?\s*\d[\d,]*(?:\.\d{1,2})?\s+(?:to\s+)?([a-zA-Z][a-zA-Z0-9\s.'-]{1,40})/i);

  if (gaveBeforeAmt || gaveAfterAmt) {
    const personName = cleanPersonCandidate((gaveBeforeAmt?.[1] || gaveAfterAmt?.[1] || ""));
    if (personName) {
      return {
        type: "given",
        amount: rawAmount,
        name: `Lent to ${personName}`,
        personName,
        date,
        dueDate,
        paymentMethod,
        primaryCategory: "Personal Loan",
        notes: normalized,
        ambiguous: false,
        confidence: "high",
      };
    }
  }

  // 2. BORROWED: "Borrowed 20000 from Mohan", "I borrowed 10000 from Ramesh", "Took 5000 loan from Amit"
  const borrowedPatternA = stripped.match(/^(?:i\s+)?(?:borrowed|took(?:\s+loan)?)\s+(?:₹|rs\.?|inr|\$)?\s*\d[\d,]*(?:\.\d{1,2})?\s+(?:from\s+)?([a-zA-Z][a-zA-Z\s.'-]{1,40})/i);
  const borrowedPatternB = stripped.match(/^(?:i\s+)?(?:borrowed)\s+from\s+([a-zA-Z][a-zA-Z\s.'-]{1,40}?)\s+(?:₹|rs\.?|inr|\$)?\s*\d/i);
  if (borrowedPatternA || borrowedPatternB) {
    const personName = cleanPersonCandidate((borrowedPatternA?.[1] || borrowedPatternB?.[1] || ""));
    if (personName) {
      return {
        type: "borrowed",
        amount: rawAmount,
        name: `Borrowed from ${personName}`,
        personName,
        date,
        dueDate,
        paymentMethod,
        primaryCategory: "Personal Loan",
        notes: normalized,
        ambiguous: false,
        confidence: "high",
      };
    }
  }

  // 3. REPAID: "Repaid 5000 to Amit", "Paid back 2000 to Suresh", "Returned 3000 to Mohan"
  const repaidPatternA = stripped.match(/^(?:i\s+)?(?:repaid|paid\s+back|returned)\s+(?:₹|rs\.?|inr|\$)?\s*\d[\d,]*(?:\.\d{1,2})?\s+(?:to\s+)?([a-zA-Z][a-zA-Z\s.'-]{1,40})/i);
  const repaidPatternB = stripped.match(/^(?:i\s+)?(?:repaid|paid\s+back)\s+(?:to\s+)?([a-zA-Z][a-zA-Z\s.'-]{1,40}?)\s+(?:₹|rs\.?|inr|\$)?\s*\d/i);
  if (repaidPatternA || repaidPatternB) {
    const personName = cleanPersonCandidate((repaidPatternA?.[1] || repaidPatternB?.[1] || ""));
    if (personName) {
      return {
        type: "repaid",
        amount: rawAmount,
        name: `Repaid to ${personName}`,
        personName,
        date,
        dueDate,
        paymentMethod,
        primaryCategory: "Personal Loan",
        notes: normalized,
        ambiguous: false,
        confidence: "high",
      };
    }
  }

  // 4. RECEIVED (Loan repayment vs Normal Income):
  // Distinguish "Received 85000 salary today" (income) vs "Received 3000 from Rahul" / "Rahul returned 2000" (received)
  const isNormalIncomeKeyword = /\b(salary|payroll|bonus|freelance|income|stipend|dividend|wage)\b/i.test(lower);
  const personReturnedMatch = stripped.match(/^([a-zA-Z][a-zA-Z\s.'-]{1,40}?)\s+(?:returned|repaid|paid\s+back|sent\s+back)\s+(?:₹|rs\.?|inr|\$)?\s*\d/i);
  const receivedFromMatch = !isNormalIncomeKeyword
    ? stripped.match(/^(?:i\s+)?(?:received|got\s+back|collected)\s+(?:₹|rs\.?|inr|\$)?\s*\d[\d,]*(?:\.\d{1,2})?\s+from\s+([a-zA-Z][a-zA-Z\s.'-]{1,40})/i)
    : null;

  if (personReturnedMatch || receivedFromMatch) {
    const personName = cleanPersonCandidate((personReturnedMatch?.[1] || receivedFromMatch?.[1] || ""));
    if (personName) {
      return {
        type: "received",
        amount: rawAmount,
        name: `Received from ${personName}`,
        personName,
        date,
        dueDate,
        paymentMethod,
        primaryCategory: "Personal Loan",
        notes: normalized,
        ambiguous: false,
        confidence: "high",
      };
    }
  }

  // Check if a known person is explicitly mentioned with "from <name>" without salary keywords
  if (!isNormalIncomeKeyword && knownPeopleNames.length > 0) {
    for (const kp of knownPeopleNames) {
      if (kp && lower.includes(kp.toLowerCase())) {
        const isIn = /\b(received|from|returned|got)\b/i.test(lower);
        return {
          type: isIn ? "received" : "given",
          amount: rawAmount,
          name: `${isIn ? "Received from" : "Gave to"} ${kp}`,
          personName: kp,
          date,
          dueDate,
          paymentMethod,
          primaryCategory: "Personal Loan",
          notes: normalized,
          ambiguous: true,
          confidence: "medium",
        };
      }
    }
  }

  // 5. Normal Income / Expense
  const isIncome = /\b(salary|income|received|earned|bonus|credited|freelance|payroll|dividend)\b/i.test(lower);
  const type: TransactionType = isIncome ? "income" : "expense";

  let primaryCategory = isIncome ? "INCOME" : "OTHER";
  if (!isIncome) {
    for (const entry of CATEGORY_KEYWORDS) {
      if (entry.keywords.some((kw) => lower.includes(kw))) {
        primaryCategory = entry.category;
        break;
      }
    }
  }

  const cleanedName = stripped
    .replace(amountMatch[0], "")
    .replace(/\b(spent|paid|received|earned|income|salary|on|for|from|at)\b/gi, "")
    .replace(/\s+/g, " ")
    .trim();

  const name = cleanedName
    ? cleanedName
        .split(" ")
        .filter(Boolean)
        .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
        .join(" ")
    : isIncome
    ? "Manual Income"
    : "Manual Expense";

  const ambiguousIncomeOrRepayment =
    !isNormalIncomeKeyword && /\b(received|got|collected)\b/i.test(lower);

  return {
    type,
    amount: rawAmount,
    name,
    date,
    dueDate,
    paymentMethod,
    primaryCategory,
    notes: normalized,
    ambiguous: ambiguousIncomeOrRepayment,
    confidence: ambiguousIncomeOrRepayment ? "medium" : "high",
  };
}

/** Legacy compatibility wrapper used by API route */
export function parseQuickAdd(input: string) {
  const res = parseQuickAddCommand(input);
  if (!res) return null;
  return {
    name: res.name,
    amount: res.amount,
    type: res.type === "income" || res.type === "received" || res.type === "borrowed" ? ("income" as const) : ("expense" as const),
    canonicalType: res.type,
    personName: res.personName,
    date: res.date,
    dueDate: res.dueDate,
    paymentMethod: res.paymentMethod,
    primaryCategory: res.primaryCategory,
    ambiguous: res.ambiguous,
  };
}
