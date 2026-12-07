"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X, Download, Trash2, FileText } from "lucide-react";
import type { Attachment } from "@/lib/types";
import { getActiveDb } from "@/database/dexie";
import { getSignedAttachmentUrl } from "@/database/syncEngine";
import { useDoodleToast } from "@/components/doodle-toast";

export function AttachmentViewerModal({
  attachment,
  onClose,
  onDeleted,
}: {
  attachment: Attachment | null;
  onClose: () => void;
  onDeleted?: () => void;
}) {
  const { showToast } = useDoodleToast();
  const [resolvedUrl, setResolvedUrl] = useState<string>("");

  useEffect(() => {
    let cancelled = false;
    async function resolve() {
      if (!attachment) return;
      if (attachment.dataUrl) {
        setResolvedUrl(attachment.dataUrl);
        return;
      }
      if (attachment.storagePath) {
        const signed = await getSignedAttachmentUrl(attachment.storagePath);
        if (!cancelled && signed) setResolvedUrl(signed);
      }
    }
    void resolve();
    return () => {
      cancelled = true;
    };
  }, [attachment]);

  if (!attachment) return null;

  const isImage = attachment.type.startsWith("image/");
  const isPdf =
    attachment.type === "application/pdf" || attachment.name.toLowerCase().endsWith(".pdf");

  const handleDownload = () => {
    if (!resolvedUrl) return;
    const a = document.createElement("a");
    a.href = resolvedUrl;
    a.download = attachment.name;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const handleDelete = async () => {
    if (!confirm(`Remove attachment "${attachment.name}"?`)) return;
    const db = getActiveDb();
    await db.attachments.delete(attachment.id);
    if (attachment.txId) {
      const tx = await db.transactions.get(attachment.txId);
      if (tx && tx.attachments) {
        await db.transactions.update(tx.id, {
          attachments: tx.attachments.filter((a) => a.id !== attachment.id),
          updatedAt: new Date().toISOString(),
        });
      }
    }
    showToast("Attachment Removed", `${attachment.name} deleted.`);
    if (onDeleted) onDeleted();
    onClose();
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-[135] flex items-center justify-center p-4">
        <div onClick={onClose} className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 12 }}
          className="doodle-card relative z-10 w-full max-w-2xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between border-b-2 border-dashed border-[var(--border-soft)] pb-3">
            <h3 className="text-lg font-bold font-display truncate pr-4">{attachment.name}</h3>
            <button type="button" onClick={onClose} className="doodle-btn h-8 w-8 p-0">
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="min-h-[280px] max-h-[60vh] rounded-xl border-2 border-[var(--border)] bg-[var(--surface-2)] flex items-center justify-center overflow-auto p-2">
            {resolvedUrl ? (
              isImage ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={resolvedUrl}
                  alt={attachment.name}
                  className="max-h-[55vh] max-w-full object-contain rounded"
                />
              ) : isPdf ? (
                <iframe
                  src={resolvedUrl}
                  title={attachment.name}
                  className="w-full h-[55vh] rounded border-0"
                />
              ) : (
                <div className="text-center p-6 font-hand">
                  <FileText className="h-12 w-12 mx-auto text-[var(--color-primary)] mb-2" />
                  <p className="font-bold">{attachment.name}</p>
                  <p className="text-xs text-[var(--muted)]">
                    {(attachment.size / 1024).toFixed(1)} KB
                  </p>
                </div>
              )
            ) : (
              <p className="text-xs font-mono text-[var(--muted)]">
                Attachment bytes unavailable offline (sync required to fetch signed URL).
              </p>
            )}
          </div>

          <div className="flex items-center justify-between pt-2">
            <button
              type="button"
              onClick={() => void handleDelete()}
              className="doodle-btn text-xs text-[var(--color-danger)] flex items-center gap-1.5"
            >
              <Trash2 className="h-3.5 w-3.5" /> Remove
            </button>

            <div className="flex items-center gap-2">
              <button type="button" onClick={onClose} className="doodle-btn text-xs">
                Close
              </button>
              <button
                type="button"
                onClick={handleDownload}
                disabled={!resolvedUrl}
                className="doodle-btn doodle-btn-primary text-xs flex items-center gap-1.5"
              >
                <Download className="h-3.5 w-3.5" /> Download
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
