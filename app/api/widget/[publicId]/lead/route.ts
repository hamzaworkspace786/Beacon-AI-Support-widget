import { NextResponse } from "next/server";
import { getBotForPublic } from "@/lib/bots/store";
import { firstIssue } from "@/lib/bots/validate";
import { MAX_LEADS_PER_BOT } from "@/lib/constants";
import { createLead, countLeads } from "@/lib/leads/store";
import { leadSchema } from "@/lib/leads/validate";
import { limitResponse } from "@/lib/limit-response";
import { consume } from "@/lib/usage";
import { getClientIp, isOwnPage } from "@/lib/widget/request";
import { isValidVisitorId } from "@/lib/widget/rules";

type RouteContext = { params: Promise<{ publicId: string }> };

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

/**
 * POST /api/widget/:publicId/lead: a visitor leaves their email after the bot
 * couldn't answer, so the business can reply. Called by the chat window, which
 * Beacon itself serves, so the request must come from Beacon's own page.
 *
 * Only works when the owner turned lead capture on for the bot. Everything here
 * is aimed at spam: each visitor and each network address may send only a few,
 * the bot takes a limited number per day and in total, and a hidden form field
 * that real people never fill in gives simple spam programs away.
 */
export async function POST(request: Request, { params }: RouteContext) {
  if (!isOwnPage(request)) return errorResponse("This request isn't allowed.", 403);

  const visitorId = request.headers.get("x-beacon-visitor");
  if (!isValidVisitorId(visitorId)) return errorResponse("Reload the chat and try again.", 400);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Your message could not be read. Try again.", 400);
  }

  const parsed = leadSchema.safeParse(body);
  if (!parsed.success) return errorResponse(firstIssue(parsed.error), 400);

  // A person never sees this field. If it has text, a program filled it in. Say "ok"
  // like everything worked, so the program doesn't learn what gave it away, and save nothing.
  if (parsed.data.website) return NextResponse.json({ ok: true });

  const { publicId } = await params;
  const bot = await getBotForPublic(publicId);
  if (!bot || bot.status !== "active" || !bot.collectLeads) {
    return errorResponse("This isn't available right now.", 403);
  }

  if ((await countLeads(bot.id)) >= MAX_LEADS_PER_BOT) {
    return errorResponse("This isn't available right now.", 409);
  }

  const usage = await consume(bot.ownerId, "lead", {
    botId: bot.id,
    visitorId,
    ip: getClientIp(request),
  });
  if (!usage.ok) return limitResponse(usage);

  await createLead({
    ownerId: bot.ownerId,
    botId: bot.id,
    email: parsed.data.email,
    name: parsed.data.name ?? "",
    question: parsed.data.question ?? "",
    conversationKey: `visitor:${visitorId}`,
  });

  return NextResponse.json({ ok: true });
}
