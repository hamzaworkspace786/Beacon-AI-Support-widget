import Link from "next/link";
import { ChevronRight, MessageSquare } from "lucide-react";
import { LocalTime } from "@/components/local-time";
import { CONVERSATION_LIST_LIMIT } from "@/lib/constants";
import type { ConversationSummary, InsightsSummary, UnansweredQuestion } from "@/lib/types";

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-display text-3xl font-semibold">{value}</p>
      {hint && <p className="mt-1 text-xs text-muted">{hint}</p>}
    </div>
  );
}

// Everything on this page is about visitors. The owner's own Playground chat is
// never counted or listed here.
export function ConversationsView({
  botId,
  summary,
  unanswered,
  conversations,
}: {
  botId: string;
  summary: InsightsSummary;
  unanswered: UnansweredQuestion[];
  conversations: ConversationSummary[];
}) {
  const asked = summary.answered + summary.unanswered;
  const rate = asked === 0 ? "—" : `${Math.round((summary.answered / asked) * 100)}%`;

  return (
    <div className="mt-8 space-y-8">
      <section aria-label={`Last ${summary.days} days`}>
        <h2 className="font-display text-lg font-semibold">Last {summary.days} days</h2>
        <div className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Stat label="Conversations" value={String(summary.conversations)} />
          <Stat
            label="Questions answered"
            value={String(summary.answered)}
            hint={asked === 0 ? undefined : `${rate} of all questions`}
          />
          <Stat label="Couldn't answer" value={String(summary.unanswered)} />
          <Stat label="Emails left" value={String(summary.leads)} />
        </div>
      </section>

      <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm sm:p-6">
        <h2 className="font-display text-lg font-semibold">Questions the bot couldn&rsquo;t answer</h2>
        <p className="mt-1 text-sm text-muted">
          These questions weren&rsquo;t answered. Add or improve a source so the bot can help next
          time.
        </p>

        {unanswered.length === 0 ? (
          <p className="mt-4 rounded-xl bg-sunken px-4 py-3 text-sm text-muted">
            No unanswered questions in the last {summary.days} days.
          </p>
        ) : (
          <ul className="mt-4 divide-y divide-line">
            {unanswered.map((item) => (
              <li
                key={item.question}
                className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3"
              >
                <div className="min-w-0 flex-1">
                  <p className="break-words font-medium">{item.question}</p>
                  <p className="mt-0.5 text-xs text-muted">
                    Asked {item.count} {item.count === 1 ? "time" : "times"}, last{" "}
                    <LocalTime iso={item.lastAskedAt} />
                  </p>
                </div>
                <Link
                  href={`/dashboard/bots/${botId}/knowledge`}
                  className="shrink-0 rounded-lg border border-line px-3 py-1.5 text-sm font-medium transition-colors hover:bg-sunken"
                >
                  Add an answer
                </Link>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-xs text-muted">
          Repeated questions with similar wording are grouped together. Open a conversation below
          to review the full exchange.
        </p>
      </section>

      <section>
        <h2 className="font-display text-lg font-semibold">Conversations</h2>
        <p className="mt-1 text-sm text-muted">
          The {CONVERSATION_LIST_LIMIT} most recent. Your own Playground chat isn&rsquo;t shown here.
        </p>

        {conversations.length === 0 ? (
          <div className="mt-4 rounded-2xl border border-dashed border-line bg-surface px-6 py-12 text-center">
            <span className="mx-auto grid h-12 w-12 place-items-center rounded-full bg-brand-soft text-brand">
              <MessageSquare size={22} aria-hidden="true" />
            </span>
            <p className="mt-4 font-display text-lg font-semibold">No conversations yet</p>
            <p className="mx-auto mt-1.5 max-w-sm text-[15px] leading-relaxed text-muted">
              When visitors chat with your bot on your website, their conversations appear here.
            </p>
            <Link
              href={`/dashboard/bots/${botId}/install`}
              className="mt-5 inline-flex rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-on-brand shadow-sm transition-colors hover:bg-brand-strong"
            >
              Go to Install
            </Link>
          </div>
        ) : (
          <ul className="mt-4 space-y-2">
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <Link
                  href={`/dashboard/bots/${botId}/conversations/${conversation.id}`}
                  className="flex items-center gap-3 rounded-xl border border-line bg-surface p-4 shadow-sm transition-colors hover:border-brand/40 hover:bg-raised"
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">
                      {conversation.firstQuestion || "(empty conversation)"}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      Visitor {conversation.visitorLabel} · {conversation.messageCount}{" "}
                      {conversation.messageCount === 1 ? "message" : "messages"} ·{" "}
                      <LocalTime iso={conversation.updatedAt} />
                    </p>
                  </div>
                  {conversation.unansweredCount > 0 && (
                    <span className="shrink-0 rounded-full bg-danger-soft px-2.5 py-0.5 text-xs font-semibold text-danger">
                      {conversation.unansweredCount} unanswered
                    </span>
                  )}
                  <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
