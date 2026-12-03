import "server-only";
import { ObjectId } from "mongodb";
import {
  CONVERSATION_LIST_LIMIT,
  INSIGHTS_DAYS,
  UNANSWERED_LIST_LIMIT,
  UNANSWERED_SCAN_LIMIT,
} from "@/lib/constants";
import { countLeads } from "@/lib/leads/store";
import { db } from "@/lib/mongodb";
import type {
  ChatOutcome,
  ConversationDetail,
  ConversationSummary,
  InsightsSummary,
  SavedChatMessage,
  SourceRef,
  UnansweredQuestion,
} from "@/lib/types";
import { extractUnanswered, groupUnanswered } from "./unanswered";

// What the owner sees about visitors' conversations. Only visitor conversations
// (keys starting "visitor:") are read: the owner's own Playground chat is not a
// customer conversation and is never counted. Every query filters by the owner.

interface StoredMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  outcome?: ChatOutcome;
  sources?: SourceRef[];
  tools?: string[];
  createdAt: Date;
}

interface ConversationRecord {
  _id: ObjectId;
  botId: ObjectId;
  userId: string;
  conversationKey: string;
  messages: StoredMessage[];
  createdAt: Date;
  updatedAt: Date;
}

const chats = () => db.collection<ConversationRecord>("chats");

const VISITOR_PREFIX = "visitor:";
const visitorFilter = { $regex: "^visitor:" };

function toObjectId(id: string): ObjectId | null {
  return ObjectId.isValid(id) && id.length === 24 ? new ObjectId(id) : null;
}

/** The first characters of the visitor's random id, enough to tell visitors apart. */
function visitorLabel(conversationKey: string) {
  return conversationKey.slice(VISITOR_PREFIX.length, VISITOR_PREFIX.length + 8);
}

function daysAgo(days: number) {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

/** Numbers for the last INSIGHTS_DAYS days. */
export async function getInsights(userId: string, botId: string): Promise<InsightsSummary> {
  const _botId = toObjectId(botId);
  const since = daysAgo(INSIGHTS_DAYS);
  const empty: InsightsSummary = {
    days: INSIGHTS_DAYS,
    conversations: 0,
    answered: 0,
    unanswered: 0,
    leads: 0,
  };
  if (!_botId) return empty;

  const [conversations, outcomes, leads] = await Promise.all([
    chats().countDocuments({
      botId: _botId,
      userId,
      conversationKey: visitorFilter,
      updatedAt: { $gte: since },
    }),
    chats()
      .aggregate<{ _id: string | null; n: number }>([
        { $match: { botId: _botId, userId, conversationKey: visitorFilter } },
        { $unwind: "$messages" },
        { $match: { "messages.role": "assistant", "messages.createdAt": { $gte: since } } },
        { $group: { _id: "$messages.outcome", n: { $sum: 1 } } },
      ])
      .toArray(),
    countLeads(botId, since),
  ]);

  const count = (outcome: string) => outcomes.find((row) => row._id === outcome)?.n ?? 0;
  return {
    days: INSIGHTS_DAYS,
    conversations,
    answered: count("answered"),
    unanswered: count("no_match") + count("refused"),
    leads,
  };
}

/** The questions the bot couldn't answer lately, most often asked first. */
export async function getUnansweredQuestions(
  userId: string,
  botId: string,
): Promise<UnansweredQuestion[]> {
  const _botId = toObjectId(botId);
  if (!_botId) return [];

  const records = await chats()
    .find(
      {
        botId: _botId,
        userId,
        conversationKey: visitorFilter,
        updatedAt: { $gte: daysAgo(INSIGHTS_DAYS) },
      },
      { projection: { messages: 1 } },
    )
    .sort({ updatedAt: -1 })
    .limit(UNANSWERED_SCAN_LIMIT)
    .toArray();

  const hits = records.flatMap((record) => extractUnanswered(record.messages));
  return groupUnanswered(hits, UNANSWERED_LIST_LIMIT).map((group) => ({
    question: group.question,
    count: group.count,
    lastAskedAt: group.lastAskedAt.toISOString(),
  }));
}

/** The newest visitor conversations, as lines for a list. */
export async function listConversations(
  userId: string,
  botId: string,
): Promise<ConversationSummary[]> {
  const _botId = toObjectId(botId);
  if (!_botId) return [];

  // The database works out the summary, so the messages themselves aren't sent over.
  const rows = await chats()
    .aggregate<{
      _id: ObjectId;
      conversationKey: string;
      createdAt: Date;
      updatedAt: Date;
      messageCount: number;
      firstQuestion?: string;
      unansweredCount: number;
    }>([
      { $match: { botId: _botId, userId, conversationKey: visitorFilter } },
      { $sort: { updatedAt: -1 } },
      { $limit: CONVERSATION_LIST_LIMIT },
      {
        $project: {
          conversationKey: 1,
          createdAt: 1,
          updatedAt: 1,
          messageCount: { $size: "$messages" },
          firstQuestion: { $arrayElemAt: ["$messages.content", 0] },
          unansweredCount: {
            $size: {
              $filter: {
                input: "$messages",
                as: "message",
                cond: { $in: ["$$message.outcome", ["no_match", "refused"]] },
              },
            },
          },
        },
      },
    ])
    .toArray();

  return rows.map((row) => ({
    id: row._id.toHexString(),
    visitorLabel: visitorLabel(row.conversationKey),
    firstQuestion: row.firstQuestion ?? "",
    messageCount: row.messageCount,
    unansweredCount: row.unansweredCount,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }));
}

/** One visitor conversation, with every message. Null if it isn't this owner's. */
export async function getConversation(
  userId: string,
  botId: string,
  conversationId: string,
): Promise<ConversationDetail | null> {
  const _id = toObjectId(conversationId);
  const _botId = toObjectId(botId);
  if (!_id || !_botId) return null;

  const record = await chats().findOne({
    _id,
    botId: _botId,
    userId,
    conversationKey: visitorFilter,
  });
  if (!record) return null;

  const messages: SavedChatMessage[] = record.messages.map((message) => ({
    id: message.id,
    role: message.role,
    content: message.content,
    outcome: message.outcome,
    sources: message.sources ?? [],
    tools: message.tools,
    createdAt: message.createdAt.toISOString(),
  }));

  return {
    id: record._id.toHexString(),
    visitorLabel: visitorLabel(record.conversationKey),
    messages,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}

/** Returns false when it doesn't exist, isn't in this bot, or isn't the owner's. */
export async function deleteConversation(
  userId: string,
  botId: string,
  conversationId: string,
): Promise<boolean> {
  const _id = toObjectId(conversationId);
  const _botId = toObjectId(botId);
  if (!_id || !_botId) return false;

  const result = await chats().deleteOne({
    _id,
    botId: _botId,
    userId,
    conversationKey: visitorFilter,
  });
  return result.deletedCount === 1;
}
