import type { Person } from "@/lib/types";

export interface DuplicateGroup {
  key: string;
  confidence: "high" | "medium" | "low";
  reason: string;
  list: Person[];
}

export function findDuplicatePersonGroups(people: Person[]): DuplicateGroup[] {
  const active = people.filter((p) => !p.deleted);
  const groups: DuplicateGroup[] = [];
  const processed = new Set<string>();
  const keys = active.map(p => ({ phone: (p.phone || "").replace(/[^0-9]/g, "").slice(-10), email: (p.email || "").trim().toLowerCase(), name: p.name.trim().toLowerCase(), company: (p.company || "").trim().toLowerCase() }));
  const index = new Map<string, number[]>();
  const indexKeys = (k: typeof keys[number]) => ["name:" + k.name, ...(k.phone.length >= 7 ? ["phone:" + k.phone] : []), ...(k.email ? ["email:" + k.email] : [])];
  keys.forEach((k, i) => { for (const key of indexKeys(k)) { const list = index.get(key) || []; list.push(i); index.set(key, list); } });

  for (let i = 0; i < active.length; i++) {
    const p1 = active[i];
    if (processed.has(p1.id)) continue;

    const members: Person[] = [p1];
    let confidence: DuplicateGroup["confidence"] = "low";
    let reason = "Identical name";

    const p1Phone = (p1.phone || "").replace(/[^0-9]/g, "").slice(-10);
    const p1Email = (p1.email || "").trim().toLowerCase();
    const p1Name = p1.name.trim().toLowerCase();
    const p1Company = (p1.company || "").trim().toLowerCase();

    const candidates = new Set<number>();
    for (const key of indexKeys(keys[i])) for (const j of index.get(key) || []) if (j > i && !processed.has(active[j].id)) candidates.add(j);
    for (const j of [...candidates].sort((a, b) => a - b)) {
      const p2 = active[j];
      if (processed.has(p2.id)) continue;

      const p2Phone = (p2.phone || "").replace(/[^0-9]/g, "").slice(-10);
      const p2Email = (p2.email || "").trim().toLowerCase();
      const p2Name = p2.name.trim().toLowerCase();
      const p2Company = (p2.company || "").trim().toLowerCase();

      const matchPhone = p1Phone.length >= 7 && p2Phone.length >= 7 && p1Phone === p2Phone;
      const matchEmail = p1Email && p2Email && p1Email === p2Email;
      const matchName = p1Name === p2Name;
      const matchCompany = p1Company && p2Company && p1Company === p2Company;

      if (matchPhone || matchEmail) {
        confidence = "high";
        reason = matchPhone ? "Matching Phone Number" : "Matching Email Address";
        members.push(p2);
        processed.add(p2.id);
      } else if (matchName && matchCompany) {
        confidence = "medium";
        reason = "Matching Name & Company";
        members.push(p2);
        processed.add(p2.id);
      } else if (matchName) {
        confidence = "low";
        reason = "Matching Name Only";
        members.push(p2);
        processed.add(p2.id);
      }
    }

    if (members.length > 1) {
      processed.add(p1.id);
      groups.push({ key: p1.id, confidence, reason, list: members });
    }
  }

  return groups;
}

