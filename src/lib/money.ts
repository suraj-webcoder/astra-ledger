/**
 * Currency-safe integer minor-unit arithmetic, date-only utilities,
 * CSV formula sanitization, and deterministic legacy ID -> UUID mapping.
 */

const CURRENCY_DECIMALS: Record<string, number> = {
  INR: 2,
  USD: 2,
  EUR: 2,
  GBP: 2,
  AED: 2,
  CAD: 2,
  AUD: 2,
  SGD: 2,
  JPY: 0,
  KRW: 0,
  KWD: 3,
  BHD: 3,
  OMR: 3,
};

const CURRENCY_LOCALES: Record<string, string> = {
  INR: "en-IN",
  USD: "en-US",
  EUR: "de-DE",
  GBP: "en-GB",
  AED: "ar-AE",
  JPY: "ja-JP",
  CAD: "en-CA",
  AUD: "en-AU",
  SGD: "en-SG",
};

export function getCurrencyDecimals(currency: string = "INR"): number {
  const code = (currency || "INR").toUpperCase();
  return CURRENCY_DECIMALS[code] ?? 2;
}

export function getCurrencyFactor(currency: string = "INR"): number {
  return Math.pow(10, getCurrencyDecimals(currency));
}

/**
 * Converts a major-unit monetary amount (e.g. 100.50 INR) into integer minor units (10050 paise).
 */
export function toMinorUnitsInt(amount: number, currency: string = "INR"): number {
  if (!Number.isFinite(amount)) return 0;
  const factor = getCurrencyFactor(currency);
  return Math.round((amount + Number.EPSILON * Math.sign(amount || 1)) * factor);
}

/**
 * Converts integer minor units (10050 paise) back into major units (100.50 INR).
 */
export function fromMinorUnitsInt(minor: number, currency: string = "INR"): number {
  if (!Number.isFinite(minor)) return 0;
  const factor = getCurrencyFactor(currency);
  return minor / factor;
}

/**
 * Currency-safe major-unit rounding via integer minor units to eliminate floating-point drift.
 */
export function toMinorUnits(amount: number, currency: string = "INR"): number {
  return fromMinorUnitsInt(toMinorUnitsInt(amount, currency), currency);
}

export function addMoney(a: number, b: number, currency: string = "INR"): number {
  return fromMinorUnitsInt(
    toMinorUnitsInt(a, currency) + toMinorUnitsInt(b, currency),
    currency
  );
}

export function subMoney(a: number, b: number, currency: string = "INR"): number {
  return fromMinorUnitsInt(
    toMinorUnitsInt(a, currency) - toMinorUnitsInt(b, currency),
    currency
  );
}

export function formatCurrency(
  amount: number,
  currency: string = "INR",
  indianNumberFormat: boolean = true
): string {
  const code = (currency || "INR").toUpperCase();
  const decimals = getCurrencyDecimals(code);
  const safeAmount = toMinorUnits(amount, code);
  const locale =
    code === "INR"
      ? indianNumberFormat
        ? "en-IN"
        : "en-US"
      : CURRENCY_LOCALES[code] || "en-US";

  const hasFraction = Math.abs(safeAmount % 1) > 1e-9;

  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      minimumFractionDigits: hasFraction ? decimals : 0,
      maximumFractionDigits: decimals,
    }).format(safeAmount);
  } catch {
    return `${code} ${safeAmount.toLocaleString(locale, {
      minimumFractionDigits: hasFraction ? decimals : 0,
      maximumFractionDigits: decimals,
    })}`;
  }
}

export function compactCurrency(amount: number, currency: string = "INR"): string {
  const code = (currency || "INR").toUpperCase();
  const locale = code === "INR" ? "en-IN" : CURRENCY_LOCALES[code] || "en-US";
  try {
    return new Intl.NumberFormat(locale, {
      style: "currency",
      currency: code,
      notation: "compact",
      maximumFractionDigits: 1,
    }).format(toMinorUnits(amount, code));
  } catch {
    return formatCurrency(amount, code);
  }
}

/**
 * Safely parse date-only (YYYY-MM-DD) strings into a Local Midnight Date without UTC shift.
 */
export function parseDateOnly(dateStr?: string): Date | null {
  if (!dateStr) return null;
  const trimmed = dateStr.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const year = parseInt(match[1], 10);
    const month = parseInt(match[2], 10) - 1;
    const day = parseInt(match[3], 10);
    const d = new Date(year, month, day, 0, 0, 0, 0);
    if (
      !Number.isNaN(d.getTime()) &&
      d.getFullYear() === year &&
      d.getMonth() === month &&
      d.getDate() === day
    ) {
      return d;
    }
    return null;
  }
  const fallback = new Date(trimmed);
  return Number.isNaN(fallback.getTime()) ? null : fallback;
}

export function toDateOnlyString(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function todayDateOnly(timezone?: string): string {
  if (timezone) {
    try {
      const parts = new Intl.DateTimeFormat("en-CA", {
        timeZone: timezone,
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
      }).format(new Date());
      if (/^\d{4}-\d{2}-\d{2}$/.test(parts)) {
        return parts;
      }
    } catch {
      // Fallback to local date
    }
  }
  return toDateOnlyString(new Date());
}

export function formatDate(dateStr?: string): string {
  if (!dateStr) return "";
  const d = parseDateOnly(dateStr);
  if (!d) return dateStr;
  return d.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function formatTimeAgo(dateStr: string): string {
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;
  const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  if (diffSec < 2592000) return `${Math.floor(diffSec / 86400)}d ago`;
  return formatDate(dateStr);
}

export function isTxOverdue(
  tx: { dueDate?: string; status?: string; type: string },
  referenceDateStr?: string
): boolean {
  if (!tx.dueDate || tx.status === "settled") return false;
  if (tx.type !== "given" && tx.type !== "borrowed") return false;

  const due = parseDateOnly(tx.dueDate);
  if (!due) return false;

  const ref = referenceDateStr ? parseDateOnly(referenceDateStr) : null;
  const today = ref || new Date();
  today.setHours(0, 0, 0, 0);

  return due.getTime() < today.getTime();
}

export function daysUntilDue(
  dueDateStr?: string,
  referenceDateStr?: string
): number | null {
  if (!dueDateStr) return null;
  const due = parseDateOnly(dueDateStr);
  if (!due) return null;

  const ref = referenceDateStr ? parseDateOnly(referenceDateStr) : null;
  const today = ref || new Date();
  today.setHours(0, 0, 0, 0);

  return Math.round((due.getTime() - today.getTime()) / 86400000);
}

export function daysRemainingInRecycle(expiresAtStr: string): number {
  const expires = new Date(expiresAtStr);
  if (Number.isNaN(expires.getTime())) return 0;
  return Math.max(0, Math.ceil((expires.getTime() - Date.now()) / 86400000));
}

/**
 * Defense against CSV / Spreadsheet formula injection (CWE-1236).
 */
export function sanitizeCSVField(field: unknown): string {
  if (field === null || field === undefined) return '""';
  let str = String(field);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  return `"${str.replace(/"/g, '""')}"`;
}

export function sanitizeSpreadsheetValue(value: unknown): string | number {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : 0;
  }
  if (value === null || value === undefined) return "";
  const str = String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    return `'${str}`;
  }
  return str;
}

/**
 * Strips Unicode directional marks (e.g. U+202A, U+202C), spaces, and formats international phone digits.
 */
export function cleanPhoneString(phone?: string): string {
  if (!phone) return "";
  return phone.replace(/[\u200E\u200F\u202A-\u202E\u00A0]/g, " ").replace(/\s+/g, " ").trim();
}

export function normalizePhoneDigits(
  phone?: string,
  defaultCountryCode: string = "+91"
): string {
  if (!phone) return "";
  const digits = phone.replace(/[^0-9]/g, "");
  if (!digits) return "";
  const ccDigits = defaultCountryCode.replace(/[^0-9]/g, "") || "91";
  if (digits.length === 10) {
    return `${ccDigits}${digits}`;
  }
  if (digits.startsWith("0") && digits.length === 11) {
    return `${ccDigits}${digits.slice(1)}`;
  }
  return digits;
}

export function generateId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // RFC 4122 v4 fallback
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === "x" ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(id?: string): boolean {
  return Boolean(id && UUID_REGEX.test(id));
}

/**
 * Deterministically maps any legacy non-UUID ID (e.g. "1785336249738-whgeh8w")
 * into a valid UUID v4-compatible identifier so relationships stay intact across migrations/imports.
 */
export function legacyIdToUuid(legacyId: string, scope: string = "astra"): string {
  if (isValidUuid(legacyId)) {
    return legacyId.toLowerCase();
  }

  const input = `${scope}:${legacyId}`;
  // 4x 32-bit FNV-1a / Murmur-style deterministic hashes -> 128 bits
  const h = [0x811c9dc5, 0x9e3779b9, 0x85ebca6b, 0xc2b2ae35];
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h[0] = Math.imul(h[0] ^ c, 0x01000193) >>> 0;
    h[1] = Math.imul(h[1] ^ (c + i), 0x85ebca6b) >>> 0;
    h[2] = Math.imul(h[2] ^ (c * 31 + i), 0xc2b2ae35) >>> 0;
    h[3] = Math.imul(h[3] ^ (c + (i << 3)), 0x27d4eb2f) >>> 0;
  }

  const bytes = new Uint8Array(16);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, h[0]);
  view.setUint32(4, h[1]);
  view.setUint32(8, h[2]);
  view.setUint32(12, h[3]);

  // Set UUID version 4 & variant bits
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;

  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
