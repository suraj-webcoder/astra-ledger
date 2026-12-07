import type { CanonicalTransaction, Person } from "@/lib/types";
import {
  formatCurrency,
  formatDate,
  daysUntilDue,
  toMinorUnits,
  normalizePhoneDigits,
} from "@/lib/money";

export interface WhatsAppReminderPayload {
  personName: string;
  phone?: string;
  amountFormatted: string;
  originalAmountFormatted: string;
  paidAmountFormatted: string;
  remainingAmountFormatted: string;
  dueDateFormatted: string;
  overdueDays: number;
  notes: string;
  type: string;
  messageText: string;
  whatsappUrl: string;
  isFullySettled: boolean;
}

export function buildWhatsAppReminder(
  tx: CanonicalTransaction,
  person: Person,
  currency: string = "INR",
  customTemplate?: string,
  remainingAmount?: number,
  defaultCountryCode: string = "+91",
  customMessageOverride?: string
): WhatsAppReminderPayload {
  const origAmt = toMinorUnits(tx.amount, currency);
  const remaining =
    remainingAmount !== undefined ? toMinorUnits(remainingAmount, currency) : origAmt;
  const paid = toMinorUnits(Math.max(0, origAmt - remaining), currency);
  const isFullySettled = remaining <= 0;

  const amountFormatted = formatCurrency(remaining, currency);
  const originalAmountFormatted = formatCurrency(origAmt, currency);
  const paidAmountFormatted = formatCurrency(paid, currency);
  const remainingAmountFormatted = formatCurrency(remaining, currency);
  const dueDateFormatted = tx.dueDate ? formatDate(tx.dueDate) : "Immediate";
  const notes = tx.notes || tx.name || "Ledger Entry";
  const company = person.company || "";

  let overdueDays = 0;
  if (tx.dueDate) {
    const days = daysUntilDue(tx.dueDate);
    if (days !== null && days < 0) {
      overdueDays = Math.abs(days);
    }
  }

  let messageText = customMessageOverride?.trim() || "";
  if (!messageText) {
    let template = customTemplate?.trim();
    if (!template) {
      if (tx.type === "given") {
        template =
          "Hi {name},\n\nHope you are doing well. This is a gentle reminder regarding the outstanding balance of {amount} for '{notes}' due on {dueDate}.\n\nKindly send the payment at your earliest convenience. Thank you!";
      } else {
        template =
          "Hi {name},\n\nI am sending this note regarding the scheduled payment of {amount} for '{notes}' on {dueDate}.\n\nI will process this payment shortly. Thank you!";
      }
    }

    messageText = template
      .replace(/{name}/g, person.name)
      .replace(/{amount}/g, amountFormatted)
      .replace(/{originalAmount}/g, originalAmountFormatted)
      .replace(/{paidAmount}/g, paidAmountFormatted)
      .replace(/{remainingAmount}/g, remainingAmountFormatted)
      .replace(/{dueDate}/g, dueDateFormatted)
      .replace(/{notes}/g, notes)
      .replace(/{company}/g, company)
      .replace(/{overdueDays}/g, String(overdueDays));
  }

  const rawPhone = normalizePhoneDigits(person.phone, defaultCountryCode);
  const encodedMsg = encodeURIComponent(messageText);
  const whatsappUrl = rawPhone
    ? `https://wa.me/${rawPhone}?text=${encodedMsg}`
    : `https://wa.me/?text=${encodedMsg}`;

  return {
    personName: person.name,
    phone: person.phone,
    amountFormatted,
    originalAmountFormatted,
    paidAmountFormatted,
    remainingAmountFormatted,
    dueDateFormatted,
    overdueDays,
    notes,
    type: tx.type,
    messageText,
    whatsappUrl,
    isFullySettled,
  };
}
