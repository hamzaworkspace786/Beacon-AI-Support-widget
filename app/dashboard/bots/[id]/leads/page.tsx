import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BotHeader } from "@/components/bot-header";
import { DashboardSkeleton } from "@/components/dashboard-skeleton";
import { LeadSettings } from "@/components/lead-settings";
import { LeadsTable } from "@/components/leads-table";
import { getBot } from "@/lib/bots/store";
import { listLeads } from "@/lib/leads/store";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Leads" };

// Same ownership rule as the other bot pages: only your own bot is ever shown.
async function LeadsContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser({ fresh: true });
  const bot = await getBot(user.id, id);
  if (!bot) notFound();

  const leads = await listLeads(user.id, bot.id);

  return (
    <AppShell user={user}>
      <BotHeader bot={bot} active="leads" />
      <div className="mt-8 space-y-8">
        <LeadSettings botId={bot.id} initial={bot.collectLeads} />
        <LeadsTable botId={bot.id} initialLeads={leads} />
      </div>
    </AppShell>
  );
}

export default function LeadsPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <LeadsContent params={params} />
    </Suspense>
  );
}
