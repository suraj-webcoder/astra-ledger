import type { CanonicalTransaction, Person } from "@/lib/types";
import { isTxOverdue } from "@/lib/money";

export interface SearchFilters {
  types?: string[];
  statuses?: string[];
  personId?: string;
  category?: string;
  paymentMethod?: string;
  dateFrom?: string;
  dateTo?: string;
  amountMin?: number;
  amountMax?: number;
}

export interface SearchResults {
  people: Person[];
  transactions: CanonicalTransaction[];
  totalMatches: number;
}

function levenshteinDistance(a: string, b: string): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const matrix: number[][] = Array.from({ length: b.length + 1 }, (_, i) => [i]);
  for (let j = 0; j <= a.length; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= b.length; i++) {
    for (let j = 1; j <= a.length; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1,
          matrix[i][j - 1] + 1,
          matrix[i - 1][j] + 1
        );
      }
    }
  }

  return matrix[b.length][a.length];
}

export function fuzzyMatch(
  query: string,
  target: string,
  maxDistance: number = 2
): boolean {
  if (!query || !target) return false;
  const q = query.toLowerCase().trim();
  const t = target.toLowerCase().trim();

  if (t.includes(q)) return true;

  const words = t.split(/\s+/);
  for (const w of words) {
    if (w.length >= 3 && q.length >= 3) {
      const allowed = Math.min(maxDistance, Math.floor(w.length / 2));
      if (levenshteinDistance(q, w) <= allowed) {
        return true;
      }
    }
  }

  return false;
}

export function performUniversalSearch(
  query: string,
  people: Person[],
  transactions: CanonicalTransaction[],
  filters?: SearchFilters
): SearchResults {
  const q = query.toLowerCase().trim();
  const digitsOnly = q.replace(/[^0-9]/g, "");
  const personMap = new Map(people.map((p) => [p.id, p]));

  const hasFilters = Boolean(
    filters &&
      ((filters.types && filters.types.length > 0) ||
        (filters.statuses && filters.statuses.length > 0) ||
        filters.personId ||
        filters.category ||
        filters.paymentMethod ||
        filters.dateFrom ||
        filters.dateTo ||
        filters.amountMin !== undefined ||
        filters.amountMax !== undefined)
  );

  if (!q && !hasFilters) {
    return { people: [], transactions: [], totalMatches: 0 };
  }

  const matchedPeople = q
    ? people
        .filter((p) => {
          if (p.deleted) return false;
          if (filters?.personId && p.id !== filters.personId) return false;

          const nameMatch = fuzzyMatch(q, p.name, 2);
          const phoneDigits = (p.phone || "").replace(/[^0-9]/g, "");
          const phoneMatch = digitsOnly.length >= 3 && phoneDigits.includes(digitsOnly);
          const emailMatch = p.email ? p.email.toLowerCase().includes(q) : false;
          const companyMatch = p.company ? fuzzyMatch(q, p.company, 2) : false;
          const tagMatch = p.tags.some((t) => t.toLowerCase().includes(q));
          const notesMatch = p.notes ? p.notes.toLowerCase().includes(q) : false;
          const addressMatch = p.address ? p.address.toLowerCase().includes(q) : false;

          return (
            nameMatch ||
            phoneMatch ||
            emailMatch ||
            companyMatch ||
            tagMatch ||
            notesMatch ||
            addressMatch
          );
        })
        .sort((a, b) => {
          const aStart = a.name.toLowerCase().startsWith(q) ? 1 : 0;
          const bStart = b.name.toLowerCase().startsWith(q) ? 1 : 0;
          return bStart - aStart || a.name.localeCompare(b.name);
        })
        .slice(0, 50)
    : [];

  const matchedTx = transactions
    .filter((t) => {
      if (t.deleted) return false;

      if (filters?.types && filters.types.length > 0 && !filters.types.includes(t.type)) {
        return false;
      }
      if (filters?.personId && t.personId !== filters.personId) {
        return false;
      }
      if (filters?.category && t.category !== filters.category) {
        return false;
      }
      if (filters?.paymentMethod && t.paymentMethod !== filters.paymentMethod) {
        return false;
      }
      if (filters?.dateFrom && t.date < filters.dateFrom) {
        return false;
      }
      if (filters?.dateTo && t.date > filters.dateTo) {
        return false;
      }
      if (filters?.amountMin !== undefined && t.amount < filters.amountMin) {
        return false;
      }
      if (filters?.amountMax !== undefined && t.amount > filters.amountMax) {
        return false;
      }
      if (filters?.statuses && filters.statuses.length > 0) {
        const effectiveStatus =
          t.status !== "settled" && isTxOverdue(t) ? "overdue" : t.status;
        if (!filters.statuses.includes(effectiveStatus)) {
          return false;
        }
      }

      if (!q) return true;

      const person = t.personId ? personMap.get(t.personId) : undefined;
      const personNameMatch = person ? fuzzyMatch(q, person.name, 2) : false;
      const nameMatch = t.name ? fuzzyMatch(q, t.name, 2) : false;
      const merchantMatch = t.merchantName ? fuzzyMatch(q, t.merchantName, 2) : false;
      const idMatch = t.id.toLowerCase().includes(q);
      const amountMatch = String(t.amount).includes(q);
      const notesMatch = t.notes ? t.notes.toLowerCase().includes(q) : false;
      const categoryMatch = t.category ? t.category.toLowerCase().includes(q) : false;
      const methodMatch = t.paymentMethod ? t.paymentMethod.toLowerCase().includes(q) : false;
      const typeMatch = t.type.toLowerCase().includes(q);
      const refMatch = t.refNumber ? t.refNumber.toLowerCase().includes(q) : false;
      const tagMatch = t.tags.some((tag) => tag.toLowerCase().includes(q));
      const dateMatch = t.date.includes(q);

      return (
        personNameMatch ||
        nameMatch ||
        merchantMatch ||
        idMatch ||
        amountMatch ||
        notesMatch ||
        categoryMatch ||
        methodMatch ||
        typeMatch ||
        refMatch ||
        tagMatch ||
        dateMatch
      );
    })
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 150);

  return {
    people: matchedPeople,
    transactions: matchedTx,
    totalMatches: matchedPeople.length + matchedTx.length,
  };
}
