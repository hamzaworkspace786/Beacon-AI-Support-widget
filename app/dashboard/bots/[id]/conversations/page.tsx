import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BotHeader } from "@/components/bot-header";
import { ConversationsView } from "@/components/conversations-view";
import { DashboardSkeleton } from "@/components/dashboard-skeleton";
import { getBot } from "@/lib/bots/store";
import {
  getInsights,
  getUnansweredQuestions,
  listConversations,
} from "@/lib/chat/insights";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Conversations" };

// Same ownership rule as the other bot pages: only your own bot is ever shown.
async function ConversationsContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser({ fresh: true });
  const bot = await getBot(user.id, id);
  if (!bot) notFound();

  const [summary, unanswered, conversations] = await Promise.all([
    getInsights(user.id, bot.id),
    getUnansweredQuestions(user.id, bot.id),
    listConversations(user.id, bot.id),
  ]);

  return (
    <AppShell user={user}>
      <BotHeader bot={bot} active="conversations" />
      <ConversationsView
        botId={bot.id}
        summary={summary}
        unanswered={unanswered}
        conversations={conversations}
      />
    </AppShell>
  );
}

export default function ConversationsPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <ConversationsContent params={params} />
    </Suspense>
  );
}
