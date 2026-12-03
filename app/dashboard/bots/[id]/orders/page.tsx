import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BotHeader } from "@/components/bot-header";
import { DashboardSkeleton } from "@/components/dashboard-skeleton";
import { OrdersManager } from "@/components/orders-manager";
import { getBot } from "@/lib/bots/store";
import { listOrders } from "@/lib/orders/store";
import { requireUser } from "@/lib/session";

export const metadata: Metadata = { title: "Orders" };

// Same ownership rule as the other bot pages: only your own bot is ever shown.
async function OrdersContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const user = await requireUser({ fresh: true });
  const bot = await getBot(user.id, id);
  if (!bot) notFound();

  const { orders, total } = await listOrders(user.id, bot.id);

  return (
    <AppShell user={user}>
      <BotHeader bot={bot} active="orders" />
      <div className="mt-8">
        <OrdersManager
          botId={bot.id}
          initialEnabled={bot.orderLookup}
          initialOrders={orders}
          initialTotal={total}
        />
      </div>
    </AppShell>
  );
}

export default function OrdersPage({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <OrdersContent params={params} />
    </Suspense>
  );
}
