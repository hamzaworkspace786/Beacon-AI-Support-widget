"use client";

import { useState } from "react";
import { Download, Inbox, Loader2, Trash2 } from "lucide-react";
import { LocalTime } from "@/components/local-time";
import type { LeadSummary } from "@/lib/types";

// The emails visitors left. Delete removes one for good. Export downloads all of
// them as a spreadsheet file.
export function LeadsTable({
  botId,
  initialLeads,
}: {
  botId: string;
  initialLeads: LeadSummary[];
}) {
  const [leads, setLeads] = useState(initialLeads);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState("");

  async function deleteLead(lead: LeadSummary) {
    if (deletingId) return;
    if (!window.confirm(`Delete the email ${lead.email}? This can't be undone.`)) return;

    setError("");
    setDeletingId(lead.id);
    try {
      const response = await fetch(`/api/bots/${botId}/leads/${lead.id}`, { method: "DELETE" });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        setError(data?.error ?? "The email could not be deleted. Try again.");
        return;
      }
      setLeads((current) => current.filter((item) => item.id !== lead.id));
    } catch {
      setError("The email could not be deleted. Check your connection and try again.");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-semibold">
            Emails left by visitors ({leads.length})
          </h2>
          <p className="mt-1 text-sm text-muted">Newest first.</p>
        </div>
        {leads.length > 0 && (
          <a
            href={`/api/bots/${botId}/leads/export`}
            download
            className="inline-flex items-center gap-2 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium shadow-sm transition-colors hover:bg-sunken"
          >
            <Download size={15} aria-hidden="true" />
            Export as CSV
          </a>
        )}
      </div>

      <p role="alert" aria-live="polite" className="mt-2 min-h-5 text-sm text-danger">
        {error}
      </p>

      {leads.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-surface px-6 py-12 text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-brand-soft text-brand">
            <Inbox size={22} aria-hidden="true" />
          </span>
          <p className="mt-4 font-display text-lg font-semibold">No emails yet</p>
          <p className="mx-auto mt-1.5 max-w-sm text-[15px] leading-relaxed text-muted">
            When the bot can&rsquo;t answer and a visitor leaves their email, it appears here.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {leads.map((lead) => (
            <li
              key={lead.id}
              className="flex items-start gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm"
            >
              <div className="min-w-0 flex-1">
                <p className="break-all font-medium">
                  <a
                    href={`mailto:${lead.email}`}
                    className="text-brand underline-offset-4 hover:underline"
                  >
                    {lead.email}
                  </a>
                  {lead.name && <span className="ml-2 font-normal text-muted">{lead.name}</span>}
                </p>
                {lead.question && (
                  <p className="mt-1 break-words text-sm leading-relaxed">
                    <span className="text-muted">Asked: </span>
                    {lead.question}
                  </p>
                )}
                <p className="mt-1 text-xs text-muted">
                  <LocalTime iso={lead.createdAt} />
                </p>
              </div>
              <button
                type="button"
                onClick={() => deleteLead(lead)}
                disabled={deletingId === lead.id}
                aria-label={`Delete ${lead.email}`}
                title="Delete"
                className="grid h-9 w-9 shrink-0 place-items-center rounded-lg text-muted transition-colors hover:bg-danger-soft hover:text-danger disabled:opacity-60"
              >
                {deletingId === lead.id ? (
                  <Loader2 size={17} className="animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 size={17} aria-hidden="true" />
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
