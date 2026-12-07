"use client";

import { useEffect, useMemo, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { UserPlus, X, Star, AlertTriangle } from "lucide-react";
import type { Person } from "@/lib/types";
import { createOrUpdatePerson } from "@/database/repository";
import { useWorkspace } from "@/components/workspace-provider";
import { useDoodleToast } from "@/components/doodle-toast";

export function PersonFormModal({
  isOpen,
  initialPerson,
  onClose,
  onSaved,
}: {
  isOpen: boolean;
  initialPerson?: Person | null;
  onClose: () => void;
  onSaved?: (person: Person) => void;
}) {
  const { people, refreshWorkspace } = useWorkspace();
  const { showToast } = useDoodleToast();

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [company, setCompany] = useState("");
  const [address, setAddress] = useState("");
  const [birthday, setBirthday] = useState("");
  const [notes, setNotes] = useState("");
  const [tagsText, setTagsText] = useState("");
  const [favorite, setFavorite] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setName(initialPerson?.name || "");
      setPhone(initialPerson?.phone || "");
      setEmail(initialPerson?.email || "");
      setCompany(initialPerson?.company || "");
      setAddress(initialPerson?.address || "");
      setBirthday(initialPerson?.birthday || "");
      setNotes(initialPerson?.notes || "");
      setTagsText((initialPerson?.tags || []).join(", "));
      setFavorite(Boolean(initialPerson?.favorite));
      setError(null);
    }
  }, [isOpen, initialPerson]);

  // Live duplicate candidate detection before creating
  const potentialDuplicates = useMemo(() => {
    if (initialPerson) return [];
    const n = name.trim().toLowerCase();
    const pDigits = phone.replace(/[^0-9]/g, "").slice(-10);
    const em = email.trim().toLowerCase();
    const comp = company.trim().toLowerCase();
    if (!n && !pDigits && !em) return [];

    return people.filter((existing) => {
      if (existing.deleted) return false;
      const eName = existing.name.trim().toLowerCase();
      const ePhone = (existing.phone || "").replace(/[^0-9]/g, "").slice(-10);
      const eEmail = (existing.email || "").trim().toLowerCase();
      const eComp = (existing.company || "").trim().toLowerCase();

      if (n && eName === n) return true;
      if (pDigits.length >= 6 && ePhone && ePhone.includes(pDigits)) return true;
      if (em && eEmail && eEmail === em) return true;
      if (n && comp && eName.includes(n) && eComp === comp) return true;
      return false;
    });
  }, [initialPerson, name, phone, email, company, people]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError("Full name is required.");
      return;
    }
    setSaving(true);
    setError(null);

    try {
      const tags = tagsText
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean);

      const saved = await createOrUpdatePerson(
        {
          name: name.trim(),
          phone: phone.trim(),
          email: email.trim(),
          company: company.trim(),
          address: address.trim(),
          birthday: birthday.trim(),
          notes: notes.trim(),
          tags,
          favorite,
          archived: initialPerson?.archived ?? false,
        },
        initialPerson?.id
      );

      showToast(
        initialPerson ? "Contact Updated" : "Contact Added",
        `${saved.name} saved to your local ledger.`
      );
      refreshWorkspace();
      if (onSaved) onSaved(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save contact.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[130] flex items-center justify-center p-4">
        <div onClick={onClose} className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 12 }}
          className="doodle-card relative z-10 w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 sm:p-8"
        >
          <div className="doodle-tape -top-3 left-8" />
          <div className="flex items-center justify-between border-b-2 border-dashed border-[var(--border-soft)] pb-3">
            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl border-2 border-[var(--border)] bg-[var(--surface-2)] text-[var(--color-primary)]">
                <UserPlus className="h-4 w-4" />
              </div>
              <div>
                <h3 className="text-xl font-bold font-display">
                  {initialPerson ? "Edit Person" : "Add Person / Counterparty"}
                </h3>
                <p className="text-xs font-hand text-[var(--muted)]">
                  Track loans, repayments, and contact statements
                </p>
              </div>
            </div>
            <button type="button" onClick={onClose} className="doodle-btn h-8 w-8 p-0">
              <X className="h-4 w-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-5 space-y-4 font-hand">
            {potentialDuplicates.length > 0 && (
              <div className="rounded-xl border-2 border-[var(--color-warning)] bg-[var(--color-warning)]/10 p-3 text-xs">
                <div className="flex items-center gap-1.5 font-bold text-[var(--color-warning)]">
                  <AlertTriangle className="h-4 w-4" />
                  Possible duplicate contact found:
                </div>
                <p className="mt-1 text-[var(--foreground)]">
                  {potentialDuplicates.map((d) => `${d.name}${d.phone ? ` (${d.phone})` : ""}`).join(", ")}
                </p>
              </div>
            )}

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Full Name *
                </label>
                <input
                  required
                  autoFocus
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Rahul Sharma"
                  className="doodle-input w-full mt-1"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Phone
                </label>
                <input
                  type="tel"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="doodle-input w-full mt-1"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Email
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@example.com"
                  className="doodle-input w-full mt-1"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Company
                </label>
                <input
                  type="text"
                  value={company}
                  onChange={(e) => setCompany(e.target.value)}
                  placeholder="Optional"
                  className="doodle-input w-full mt-1"
                />
              </div>

              <div>
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Birthday
                </label>
                <input
                  type="date"
                  value={birthday}
                  onChange={(e) => setBirthday(e.target.value)}
                  className="doodle-input w-full mt-1"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Address
                </label>
                <input
                  type="text"
                  value={address}
                  onChange={(e) => setAddress(e.target.value)}
                  placeholder="Optional address"
                  className="doodle-input w-full mt-1"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Tags (comma-separated)
                </label>
                <input
                  type="text"
                  value={tagsText}
                  onChange={(e) => setTagsText(e.target.value)}
                  placeholder="Friend, Vendor, Client"
                  className="doodle-input w-full mt-1"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="text-xs font-bold uppercase tracking-wider text-[var(--muted)]">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Optional notes or agreement terms"
                  className="doodle-input w-full mt-1"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <input
                type="checkbox"
                checked={favorite}
                onChange={(e) => setFavorite(e.target.checked)}
              />
              <Star className={`h-4 w-4 ${favorite ? "text-amber-500 fill-amber-500" : ""}`} />
              <span>Mark as Favorite contact</span>
            </label>

            {error && (
              <p className="text-xs font-bold text-[var(--color-danger)]">{error}</p>
            )}

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={onClose} className="doodle-btn text-xs">
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving}
                className="doodle-btn doodle-btn-primary text-xs px-5"
              >
                {saving ? "Saving..." : initialPerson ? "Save Changes" : "Create Person"}
              </button>
            </div>
          </form>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
