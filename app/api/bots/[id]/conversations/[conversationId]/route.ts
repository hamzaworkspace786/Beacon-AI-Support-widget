import { NextResponse } from "next/server";
import { getBot } from "@/lib/bots/store";
import { deleteConversation } from "@/lib/chat/insights";
import { getUserOrNull } from "@/lib/session";

type RouteContext = { params: Promise<{ id: string; conversationId: string }> };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

// DELETE /api/bots/:id/conversations/:conversationId
export async function DELETE(_request: Request, { params }: RouteContext) {
  const user = await getUserOrNull();
  if (!user) return errorResponse("Sign in to continue.", 401);

  const { id, conversationId } = await params;
  const bot = await getBot(user.id, id);
  if (!bot) return errorResponse("Bot not found.", 404);

  const deleted = await deleteConversation(user.id, bot.id, conversationId);
  if (!deleted) return errorResponse("Conversation not found.", 404);

  return NextResponse.json({ ok: true });
}
