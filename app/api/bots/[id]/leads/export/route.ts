import { NextResponse } from "next/server";
import { getBot } from "@/lib/bots/store";
import { listLeads } from "@/lib/leads/store";
import { leadsToCsv } from "@/lib/leads/validate";
import { getUserOrNull } from "@/lib/session";

type RouteContext = { params: Promise<{ id: string }> };

// A file name made only of safe characters, from the bot's name.
function fileSafe(name: string) {
  const slug = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return slug || "bot";
}

// GET /api/bots/:id/leads/export: all of the bot's leads as a CSV file download.
export async function GET(_request: Request, { params }: RouteContext) {
  const user = await getUserOrNull();
  if (!user) return NextResponse.json({ error: "Sign in to continue." }, { status: 401 });

  const { id } = await params;
  const bot = await getBot(user.id, id);
  if (!bot) return NextResponse.json({ error: "Bot not found." }, { status: 404 });

  const leads = await listLeads(user.id, bot.id);

  return new Response(leadsToCsv(leads), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="beacon-leads-${fileSafe(bot.name)}.csv"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
