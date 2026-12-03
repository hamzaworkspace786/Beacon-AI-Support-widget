import { NextResponse } from "next/server";
import { z } from "zod";
import { getBot } from "@/lib/bots/store";
import { firstIssue } from "@/lib/bots/validate";
import { MAX_ORDERS_CSV_CHARS } from "@/lib/constants";
import { parseOrdersCsv } from "@/lib/orders/rules";
import { deleteAllOrders, listOrders, replaceOrders } from "@/lib/orders/store";
import { getUserOrNull } from "@/lib/session";

type RouteContext = { params: Promise<{ id: string }> };

function errorResponse(message: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

const importSchema = z.strictObject({
  csv: z
    .string("Choose a CSV file or paste its text.")
    .min(1, "The file is empty.")
    .max(MAX_ORDERS_CSV_CHARS, "That file is too large. Keep it under about 150 KB."),
});

// Same rule as every bot route: the bot must belong to the signed-in person, or it is "not found".
async function ownedBot(id: string) {
  const user = await getUserOrNull();
  if (!user) return { error: errorResponse("Sign in to continue.", 401) };
  const bot = await getBot(user.id, id);
  if (!bot) return { error: errorResponse("Bot not found.", 404) };
  return { user, bot };
}

// GET /api/bots/:id/orders: the orders the owner imported (the first rows, plus the total).
export async function GET(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  const owned = await ownedBot(id);
  if ("error" in owned) return owned.error;

  const result = await listOrders(owned.user.id, owned.bot.id);
  return NextResponse.json(result, { headers: { "Cache-Control": "no-store" } });
}

/**
 * PUT /api/bots/:id/orders: replace all of the bot's orders with a CSV file's contents.
 * The body is { csv: "order_number,email,status,...\n..." }. All or nothing: if any row is
 * wrong, the response lists the problems and the existing orders are left untouched.
 */
export async function PUT(request: Request, { params }: RouteContext) {
  const { id } = await params;
  const owned = await ownedBot(id);
  if ("error" in owned) return owned.error;

  // Refuse a huge body before reading it. Some clients don't send the length, so the
  // schema below limits the text too.
  const length = Number(request.headers.get("content-length"));
  if (Number.isFinite(length) && length > MAX_ORDERS_CSV_CHARS * 4 + 1000) {
    return errorResponse("That file is too large. Keep it under about 150 KB.", 413);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("The file could not be read. Try again.", 400);
  }

  const parsed = importSchema.safeParse(body);
  if (!parsed.success) return errorResponse(firstIssue(parsed.error), 400);

  const result = parseOrdersCsv(parsed.data.csv);
  if (result.errors.length > 0) {
    return errorResponse(
      "Some rows need fixing. Nothing was imported, and your current orders are unchanged.",
      400,
      { problems: result.errors },
    );
  }

  const imported = await replaceOrders(owned.user.id, owned.bot.id, result.orders);
  return NextResponse.json({ imported });
}

// DELETE /api/bots/:id/orders: remove every order of this bot.
export async function DELETE(_request: Request, { params }: RouteContext) {
  const { id } = await params;
  const owned = await ownedBot(id);
  if ("error" in owned) return owned.error;

  const removed = await deleteAllOrders(owned.user.id, owned.bot.id);
  return NextResponse.json({ removed });
}
