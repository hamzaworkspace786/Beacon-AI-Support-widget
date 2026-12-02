"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";

// Deletes one visitor conversation for good (the owner's way to honor "please delete
// my chat"). Resets before it navigates, because Next.js keeps pages alive in the
// background and a flag that is never reset would still be stuck when you come back.
export function DeleteConversationButton({
  botId,
  conversationId,
}: {
  botId: string;
  conversationId: string;
}) {
  const router = useRouter();
  const [navigating, startNavigation] = useTransition();
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");

  const busy = deleting || navigating;

  async function handleDelete() {
    if (busy) return;
    if (!window.confirm("Delete this conversation? This can't be undone.")) return;

    setError("");
    setDeleting(true);
    try {
      const response = await fetch(`/api/bots/${botId}/conversations/${conversationId}`, {
        method: "DELETE",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.error ?? "The conversation could not be deleted. Try again.");
        setDeleting(false);
        return;
      }
      setDeleting(false);
      startNavigation(() => {
        router.replace(`/dashboard/bots/${botId}/conversations`);
        router.refresh();
      });
    } catch {
      setError("The conversation could not be deleted. Check your connection and try again.");
      setDeleting(false);
    }
  }

  return (
    <div className="text-right">
      <button
        type="button"
        onClick={handleDelete}
        disabled={busy}
        className="inline-flex items-center gap-2 rounded-lg border border-danger/40 bg-surface px-3.5 py-2 text-sm font-medium text-danger transition-colors hover:bg-danger-soft disabled:opacity-60"
      >
        <Trash2 size={15} aria-hidden="true" />
        {busy ? "Deleting..." : "Delete conversation"}
      </button>
      <p role="alert" aria-live="polite" className="mt-1 min-h-4 text-xs text-danger">
        {error}
      </p>
    </div>
  );
}
