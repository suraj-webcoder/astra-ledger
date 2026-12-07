import { describe, it, expect } from "vitest";
import { findDuplicatePersonGroups } from "@/engine/duplicatePeople";
import type { Person } from "@/lib/types";
const person = (id: string, name: string, extra: Partial<Person> = {}): Person => ({
  id, userId: "test", name, tags: [], favorite: false, archived: false, deleted: false,
  version: 1, createdAt: "2026-01-01T00:00:00Z", updatedAt: "2026-01-01T00:00:00Z", ...extra,
});
describe("Indexed duplicate contact detection", () => {
  it("preserves name/phone/email grouping and ignores deleted contacts", () => {
    const rows = [person("1", "Rahul", {phone:"1234567890"}), person("2", "RAHUL"),
      person("3", "Amit", {email:"a@b.com"}), person("4", "Amit 2", {email:"a@b.com"}), person("5", "Rahul", {deleted:true})];
    const groups = findDuplicatePersonGroups(rows);
    expect(groups.length).toBe(2);
    expect(groups[0].list.length).toBe(2);
    expect(groups[1].confidence).toBe("high");
  });
});
