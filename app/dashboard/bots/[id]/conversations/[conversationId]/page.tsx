import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { AppShell } from "@/components/app-shell";
import { AnswerText, Chip, citedSources } from "@/components/chat-answer";
import { DashboardSkeleton } from "@/components/dashboard-skeleton";
import { DeleteConversationButton } from "@/components/delete-conversation-button";
import { LocalTime } from "@/components/local-time";
import { getBot } from "@/lib/bots/store";
import { getConversation } from "@/lib/chat/insights";
import { requireUser } from "@/lib/session";
import type { ChatTurn } from "@/lib/use-bot-chat";

export const metadata: Metadata = { title: "Conversation" };

// getConversation filters by the signed-in user, the bot and "visitor conversations
// only", so another account's conversation or a made-up id both give "not found".
async function ConversationContent({
  params,
}: {
  params: Promise<{ id: string; conversationId: string }>;
}) {
  const { id, conversationId } = await params;
  const user = await requireUser({ fresh: true });
  const bot = await getBot(user.id, id);
  if (!bot) notFound();

  const conversation = await getConversation(user.id, bot.id, conversationId);
  if (!conversation) notFound();

  const listHref = `/dashboard/bots/${bot.id}/conversations`;

  return (
    <AppShell user={user}>
      <Link
        href={listHref}
        className="inline-flex items-center gap-1.5 text-sm text-muted transition-colors hover:text-ink"
      >
        <ArrowLeft size={15} aria-hidden="true" />
        All conversations
      </Link>

      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-tight">
            Visitor {conversation.visitorLabel}
          </h1>
          <p className="mt-1 text-sm text-muted">
            Started <LocalTime iso={conversation.createdAt} />, last message{" "}
            <LocalTime iso={conversation.updatedAt} />
          </p>
        </div>
        <DeleteConversationButton botId={bot.id} conversationId={conversation.id} />
      </div>

      <div className="mt-6 max-w-2xl space-y-3">
        {conversation.messages.map((message) => {
          if (message.role === "user") {
            return (
              <div
                key={message.id}
                className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-brand-soft px-3.5 py-2.5 text-sm leading-relaxed"
              >
                {message.content}
              </div>
            );
          }

          // Reuse the same answer drawing as the chat, so [1] shows as a source chip.
          const turn: ChatTurn = {
            id: message.id,
            role: "assistant",
            content: message.content,
            state: "done",
            sources: message.sources,
            outcome: message.outcome,
          };
          const cited = citedSources(turn);

          return (
            <div key={message.id} className="max-w-[92%] space-y-1.5">
              <div className="rounded-2xl rounded-bl-md border border-line bg-surface px-3.5 py-2.5 text-sm leading-relaxed shadow-sm">
                <AnswerText turn={turn} />
              </div>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-xs text-muted">
                {message.outcome && message.outcome !== "answered" && (
                  <span className="rounded-full bg-danger-soft px-2 py-0.5 font-semibold text-danger">
                    Couldn&rsquo;t answer
                  </span>
                )}
                {message.tools?.includes("lookup_order") && (
                  <span className="rounded-full bg-brand-soft px-2 py-0.5 font-semibold text-brand">
                    Checked an order
                  </span>
                )}
                {cited.length > 0 && (
                  <>
                    <span>Sources:</span>
                    {cited.map((source) => (
                      <span key={source.n} className="inline-flex items-center">
                        <Chip n={source.n} />
                        <span className="ml-0.5">{source.title}</span>
                      </span>
                    ))}
                  </>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </AppShell>
  );
}

export default function ConversationPage({
  params,
}: {
  params: Promise<{ id: string; conversationId: string }>;
}) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <ConversationContent params={params} />
    </Suspense>
  );
}
