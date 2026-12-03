import "server-only";
import { LIMITS } from "@/lib/constants";
import { db } from "@/lib/mongodb";

// Fair-use limits. Every source added and every question asked calls the AI,
// which runs on free quotas, so each use is counted per person (or visitor), per
// bot and for the whole site.
//
// A counter is one small record per (who, what, time window). Counting is done
// with a single database update, so two requests arriving at the same moment
// can never both slip past a limit. Old counters delete themselves (TTL index).

export type Action = "source" | "question" | "widget" | "lead" | "lookup" | "lookup_test";
type Windows = "minute" | "hour" | "day";

interface Rule {
  /**
   * Who is counted. "user": the signed-in person. "visitor": a customer, by the
   * random id their widget made. "ip": the network address a request came from.
   * "bot": one bot's daily cost cap. "site": everyone together.
   */
  scope: "user" | "visitor" | "ip" | "bot" | "site";
  window: Windows;
  limit: number;
  /** What the person is told when this limit is reached. */
  message: string;
  /**
   * Count under another action's counter. The bot and site caps of a widget
   * question use the "question" counters, so the owner's test questions and
   * visitors' questions draw from the same daily allowance.
   */
  counter?: Action;
}

const SITE_BUSY =
  "Beacon is very busy today and has used up its free daily AI allowance. Please try again tomorrow.";
const resets = (window: Windows) =>
  window === "day"
    ? "It resets at midnight UTC."
    : window === "hour"
      ? "Try again within the hour."
      : "Wait a minute and try again.";

// What a customer is told. It says nothing about how Beacon works inside.
const VISITOR_FAST = "You're sending messages quickly. Please wait a moment and try again.";
const VISITOR_DAILY = "You've reached today's message limit. Please try again tomorrow.";
const VISITOR_BUSY = "This assistant is very busy right now. Please try again later.";
const LEAD_TOO_MANY = "You've sent a few messages already. Please try again later.";
const LOOKUP_TOO_MANY =
  "There have been a lot of order checks from here. Please try again later, or contact us directly.";

const RULES: Record<Action, Rule[]> = {
  source: [
    {
      scope: "user",
      window: "hour",
      limit: LIMITS.sourcesPerHour,
      message: `You can add ${LIMITS.sourcesPerHour} sources per hour. ${resets("hour")}`,
    },
    {
      scope: "user",
      window: "day",
      limit: LIMITS.sourcesPerDay,
      message: `You can add ${LIMITS.sourcesPerDay} sources per day. ${resets("day")}`,
    },
    { scope: "site", window: "day", limit: LIMITS.siteSourcesPerDay, message: SITE_BUSY },
  ],
  question: [
    {
      scope: "user",
      window: "minute",
      limit: LIMITS.questionsPerMinute,
      message: `You're asking quickly. ${resets("minute")}`,
    },
    {
      scope: "user",
      window: "day",
      limit: LIMITS.questionsPerDay,
      message: `You've reached ${LIMITS.questionsPerDay} questions today. ${resets("day")}`,
    },
    {
      scope: "bot",
      window: "day",
      limit: LIMITS.botQuestionsPerDay,
      message: `This bot has reached its daily limit of ${LIMITS.botQuestionsPerDay} questions. ${resets("day")}`,
    },
    { scope: "site", window: "day", limit: LIMITS.siteQuestionsPerDay, message: SITE_BUSY },
  ],
  widget: [
    { scope: "visitor", window: "minute", limit: LIMITS.visitorQuestionsPerMinute, message: VISITOR_FAST },
    { scope: "ip", window: "minute", limit: LIMITS.ipQuestionsPerMinute, message: VISITOR_FAST },
    { scope: "visitor", window: "day", limit: LIMITS.visitorQuestionsPerDay, message: VISITOR_DAILY },
    { scope: "ip", window: "day", limit: LIMITS.ipQuestionsPerDay, message: VISITOR_DAILY },
    {
      scope: "bot",
      window: "day",
      limit: LIMITS.botQuestionsPerDay,
      message: VISITOR_BUSY,
      counter: "question",
    },
    {
      scope: "site",
      window: "day",
      limit: LIMITS.siteQuestionsPerDay,
      message: VISITOR_BUSY,
      counter: "question",
    },
  ],
  // A visitor leaving their email. Spam protection: these are cheap to send and
  // each one lands in the owner's list, so the limits are tight.
  lead: [
    { scope: "visitor", window: "day", limit: LIMITS.leadVisitorPerDay, message: LEAD_TOO_MANY },
    { scope: "ip", window: "hour", limit: LIMITS.leadIpPerHour, message: LEAD_TOO_MANY },
    { scope: "bot", window: "day", limit: LIMITS.leadBotPerDay, message: LEAD_TOO_MANY },
  ],
  // The order-lookup tool, called by the model for a visitor. Every attempt counts,
  // found or not, because the thing to stop is someone guessing order numbers and emails.
  lookup: [
    { scope: "visitor", window: "hour", limit: LIMITS.lookupVisitorPerHour, message: LOOKUP_TOO_MANY },
    { scope: "ip", window: "hour", limit: LIMITS.lookupIpPerHour, message: LOOKUP_TOO_MANY },
    { scope: "bot", window: "day", limit: LIMITS.lookupBotPerDay, message: LOOKUP_TOO_MANY },
  ],
  // The same tool, called while the owner tests in the Playground.
  lookup_test: [
    {
      scope: "user",
      window: "hour",
      limit: LIMITS.lookupOwnerTestPerHour,
      message: LOOKUP_TOO_MANY,
    },
  ],
};

interface Counter {
  userId: string; // who is counted: a user id, "visitor:<id>", "ip:<address>", "bot:<id>", or SITE
  kind: Action;
  bucket: string; // the minute, hour or day this count belongs to
  count: number;
  expiresAt: Date;
}

const SITE = "__site__";
const counters = () => db.collection<Counter>("usage");

let indexesReady: Promise<unknown> | null = null;
function ensureIndexes() {
  indexesReady ??= Promise.all([
    counters().createIndex({ userId: 1, kind: 1, bucket: 1 }, { unique: true }),
    counters().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error) => {
    indexesReady = null;
    throw error;
  });
  return indexesReady;
}

const SECONDS = { minute: 60, hour: 3600, day: 86400 } as const;
const BUCKET_LENGTH = { minute: 16, hour: 13, day: 10 } as const; // characters of the ISO date

/** "2026-11-21T10:23" for a minute, "2026-11-21T10" for an hour, "2026-11-21" for a day. */
export function bucketFor(window: Windows, now: Date) {
  return now.toISOString().slice(0, BUCKET_LENGTH[window]);
}

/** Seconds until the current window ends, at least 1. */
export function secondsLeft(window: Windows, now: Date) {
  const length = SECONDS[window];
  const into = Math.floor(now.getTime() / 1000) % length;
  return Math.max(1, length - into);
}

/** Add one to a counter unless it has reached its limit. Returns whether it was added. */
async function take(who: string, kind: Action, rule: Rule, now: Date): Promise<boolean> {
  const bucket = bucketFor(rule.window, now);
  const expiresAt = new Date(now.getTime() + (SECONDS[rule.window] + 3600) * 1000);

  // The filter only matches a counter that is still under its limit. If the
  // counter exists and is full, nothing matches, the upsert tries to create a
  // second one, and the unique index refuses with error 11000: that means "full".
  // The same error also happens when two first requests create the counter
  // together, so one retry tells the two cases apart.
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      await counters().updateOne(
        { userId: who, kind, bucket, count: { $lt: rule.limit } },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt } },
        { upsert: true },
      );
      return true;
    } catch (error) {
      if ((error as { code?: number }).code !== 11000) throw error;
    }
  }
  return false;
}

export type UsageResult =
  | { ok: true }
  | { ok: false; message: string; retryAfterSeconds: number };

export interface ConsumeOptions {
  botId?: string;
  /** For the "widget" action: the visitor's random id. */
  visitorId?: string;
  /** For the "widget" action: the network address of the request. */
  ip?: string;
  now?: Date;
}

/**
 * Count one use of an AI feature against every limit that applies to it. Call
 * it after the cheap checks (sign-in or a valid visitor, a valid question, the bot
 * exists) and before the AI is called. When a limit is reached it says which
 * one, in words fit to show the person.
 *
 * A use that later fails still counts, which keeps this simple and fair to the
 * free quota the failed call may have used.
 */
export async function consume(
  userId: string,
  action: Action,
  options: ConsumeOptions = {},
): Promise<UsageResult> {
  await ensureIndexes();
  const now = options.now ?? new Date();

  for (const rule of RULES[action]) {
    let who: string;
    switch (rule.scope) {
      case "site":
        who = SITE;
        break;
      case "bot":
        if (!options.botId) throw new Error(`The "${action}" action needs a botId.`);
        who = `bot:${options.botId}`;
        break;
      case "visitor":
        if (!options.visitorId) throw new Error(`The "${action}" action needs a visitorId.`);
        who = `visitor:${options.visitorId}`;
        break;
      case "ip":
        if (!options.ip) throw new Error(`The "${action}" action needs an ip.`);
        who = `ip:${options.ip}`;
        break;
      default:
        who = userId;
    }

    const ok = await take(who, rule.counter ?? action, rule, now);
    if (!ok) {
      return { ok: false, message: rule.message, retryAfterSeconds: secondsLeft(rule.window, now) };
    }
  }
  return { ok: true };
}
