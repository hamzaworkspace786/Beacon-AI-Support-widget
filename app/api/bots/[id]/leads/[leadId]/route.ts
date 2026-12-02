import { NextResponse } from "next/server";
import { getBot } from "@/lib/bots/store";
import { deleteLead } from "@/lib/leads/store";
import { getUserOrNull } from "@/lib/session";

type RouteContext = { params: Promise<{ id: string; leadId: string }> };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

// DELETE /api/bots/:id/leads/:leadId
export async function DELETE(_request: Request, { params }: RouteContext) {
  const user = await getUserOrNull();
  if (!user) return errorResponse("Sign in to continue.", 401);

  const { id, leadId } = await params;
  const bot = await getBot(user.id, id);
  if (!bot) return errorResponse("Bot not found.", 404);

  const deleted = await deleteLead(user.id, bot.id, leadId);
  if (!deleted) return errorResponse("Lead not found.", 404);

  return NextResponse.json({ ok: true });
}
