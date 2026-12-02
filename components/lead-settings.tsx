"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// The owner's switch for lead capture. It is off by default: collecting visitors'
// emails is a choice, and the owner is responsible for what they do with them.
export function LeadSettings({ botId, initial }: { botId: string; initial: boolean }) {
  const router = useRouter();
  const [enabled, setEnabled] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function toggle(next: boolean) {
    if (saving) return;
    setError("");
    setSaving(true);
    const previous = enabled;
    setEnabled(next); // show the change at once, and put it back if saving fails

    try {
      const response = await fetch(`/api/bots/${botId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collectLeads: next }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setEnabled(previous);
        setError(data?.error ?? "The setting could not be saved. Try again.");
        return;
      }
      router.refresh();
    } catch {
      setEnabled(previous);
      setError("The setting could not be saved. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6">
      <div className="flex items-start gap-3">
        <input
          id="collect-leads"
          type="checkbox"
          checked={enabled}
          disabled={saving}
          onChange={(event) => void toggle(event.target.checked)}
          className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-brand disabled:opacity-60"
        />
        <div>
          <label htmlFor="collect-leads" className="cursor-pointer font-display text-lg font-semibold">
            Ask visitors for their email when the bot can&rsquo;t answer
          </label>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            After an answer of &ldquo;I couldn&rsquo;t find that&rdquo;, the chat offers a short form.
            The visitor chooses whether to fill it in. Their email, optional name and the
            question they asked appear below, so you can reply.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-muted">
            You are responsible for how you use these emails. Depending on where your customers
            live, you may need to mention this in your privacy policy. Delete a lead any time
            with the button next to it.
          </p>
        </div>
      </div>
      <p role="alert" aria-live="polite" className="mt-2 min-h-5 text-sm text-danger">
        {error}
      </p>
    </section>
  );
}
