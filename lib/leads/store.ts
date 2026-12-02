import "server-only";
import { ObjectId } from "mongodb";
import { db } from "@/lib/mongodb";
import type { LeadSummary } from "@/lib/types";

// The leads collection: emails visitors chose to leave after the bot couldn't
// answer. Every record carries the bot and its owner, and every read and delete
// below filters by the owner, so one account can never see another's leads.

interface LeadRecord {
  _id: ObjectId;
  botId: ObjectId;
  userId: string; // the bot's owner
  email: string;
  name: string;
  question: string;
  conversationKey: string;
  createdAt: Date;
}

const leads = () => db.collection<LeadRecord>("leads");

let indexesReady: Promise<unknown> | null = null;

function ensureIndexes() {
  indexesReady ??= Promise.all([
    leads().createIndex({ botId: 1, createdAt: -1 }),
    leads().createIndex({ userId: 1 }),
  ]).catch((error) => {
    indexesReady = null;
    throw error;
  });
  return indexesReady;
}

function toObjectId(id: string): ObjectId | null {
  return ObjectId.isValid(id) && id.length === 24 ? new ObjectId(id) : null;
}

function toSummary(record: LeadRecord): LeadSummary {
  return {
    id: record._id.toHexString(),
    email: record.email,
    name: record.name,
    question: record.question,
    createdAt: record.createdAt.toISOString(),
  };
}

interface CreateInput {
  ownerId: string;
  botId: string;
  email: string;
  name: string;
  question: string;
  conversationKey: string;
}

export async function createLead(input: CreateInput): Promise<void> {
  const botId = toObjectId(input.botId);
  if (!botId) return;
  await ensureIndexes();
  await leads().insertOne({
    _id: new ObjectId(),
    botId,
    userId: input.ownerId,
    email: input.email,
    name: input.name,
    question: input.question,
    conversationKey: input.conversationKey,
    createdAt: new Date(),
  });
}

export async function countLeads(botId: string, since?: Date): Promise<number> {
  const _botId = toObjectId(botId);
  if (!_botId) return 0;
  await ensureIndexes();
  return leads().countDocuments({
    botId: _botId,
    ...(since ? { createdAt: { $gte: since } } : {}),
  });
}

/** The bot's leads, newest first. `limit` is only a safety net: a bot holds few. */
export async function listLeads(
  userId: string,
  botId: string,
  limit = 1000,
): Promise<LeadSummary[]> {
  const _botId = toObjectId(botId);
  if (!_botId) return [];
  await ensureIndexes();
  const records = await leads()
    .find({ userId, botId: _botId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray();
  return records.map(toSummary);
}

/** Returns false when the lead doesn't exist, isn't in this bot, or isn't the owner's. */
export async function deleteLead(
  userId: string,
  botId: string,
  leadId: string,
): Promise<boolean> {
  const _id = toObjectId(leadId);
  const _botId = toObjectId(botId);
  if (!_id || !_botId) return false;
  await ensureIndexes();
  const result = await leads().deleteOne({ _id, botId: _botId, userId });
  return result.deletedCount === 1;
}

/** Removes every lead of a bot. Called when the bot itself is deleted. */
export async function deleteLeadsForBot(botId: ObjectId): Promise<void> {
  await ensureIndexes();
  await leads().deleteMany({ botId });
}
