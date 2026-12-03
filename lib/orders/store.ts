import "server-only";
import { ObjectId } from "mongodb";
import { ORDER_LIST_SHOWN } from "@/lib/constants";
import { db } from "@/lib/mongodb";
import type { OrderStatus, OrderSummary } from "@/lib/types";
import type { OrderRecordShape, ParsedOrder } from "./rules";

// The orders collection: the orders an owner imported so their bot can answer "where is
// my order?". Every record carries the bot and its owner, and every query filters by both,
// so a lookup can only ever see the orders of the one bot that is answering.

interface OrderRecord {
  _id: ObjectId;
  botId: ObjectId;
  userId: string; // the bot's owner
  /** Which import wrote this record. Used to swap a whole file in without a gap. */
  importId: string;
  orderNumber: string;
  email: string;
  status: OrderStatus;
  items: string;
  carrier: string;
  trackingNumber: string;
  estimatedDelivery: string;
  createdAt: Date;
}

const orders = () => db.collection<OrderRecord>("orders");

let indexesReady: Promise<unknown> | null = null;

function ensureIndexes() {
  indexesReady ??= Promise.all([
    orders().createIndex({ botId: 1, orderNumber: 1, email: 1 }),
    orders().createIndex({ userId: 1 }),
  ]).catch((error) => {
    indexesReady = null;
    throw error;
  });
  return indexesReady;
}

function toObjectId(id: string): ObjectId | null {
  return ObjectId.isValid(id) && id.length === 24 ? new ObjectId(id) : null;
}

function toSummary(record: OrderRecord): OrderSummary {
  return {
    id: record._id.toHexString(),
    orderNumber: record.orderNumber,
    email: record.email,
    status: record.status,
    items: record.items,
    carrier: record.carrier,
    trackingNumber: record.trackingNumber,
    estimatedDelivery: record.estimatedDelivery,
  };
}

/**
 * Replaces all of a bot's orders with a new set. The new orders are written first and the
 * old ones are removed after, so a failure in the middle can never leave the bot with
 * none. Returns how many orders the bot now has.
 */
export async function replaceOrders(
  userId: string,
  botId: string,
  parsed: ParsedOrder[],
): Promise<number> {
  const _botId = toObjectId(botId);
  if (!_botId || parsed.length === 0) return 0;
  await ensureIndexes();

  const importId = new ObjectId().toHexString();
  const now = new Date();
  await orders().insertMany(
    parsed.map((order) => ({
      _id: new ObjectId(),
      botId: _botId,
      userId,
      importId,
      ...order,
      createdAt: now,
    })),
  );
  await orders().deleteMany({ botId: _botId, userId, importId: { $ne: importId } });
  return parsed.length;
}

export async function countOrders(botId: string): Promise<number> {
  const _botId = toObjectId(botId);
  if (!_botId) return 0;
  await ensureIndexes();
  return orders().countDocuments({ botId: _botId });
}

/** The owner's view of a bot's orders (for the Orders tab), plus how many there are in all. */
export async function listOrders(
  userId: string,
  botId: string,
  limit = ORDER_LIST_SHOWN,
): Promise<{ orders: OrderSummary[]; total: number }> {
  const _botId = toObjectId(botId);
  if (!_botId) return { orders: [], total: 0 };
  await ensureIndexes();
  const [records, total] = await Promise.all([
    orders().find({ userId, botId: _botId }).sort({ orderNumber: 1 }).limit(limit).toArray(),
    orders().countDocuments({ userId, botId: _botId }),
  ]);
  return { orders: records.map(toSummary), total };
}

/**
 * Finds one order by BOTH its number and the customer's email, inside one bot. The two
 * values must already be normalized strings (see rules.ts): they are compared for
 * equality only, never as patterns or operators.
 */
export async function findOrder(
  userId: string,
  botId: string,
  orderNumber: string,
  email: string,
): Promise<OrderRecordShape | null> {
  const _botId = toObjectId(botId);
  if (!_botId) return null;
  if (typeof orderNumber !== "string" || typeof email !== "string") return null;
  await ensureIndexes();
  const record = await orders().findOne({ userId, botId: _botId, orderNumber, email });
  return record
    ? {
        orderNumber: record.orderNumber,
        status: record.status,
        items: record.items,
        carrier: record.carrier,
        trackingNumber: record.trackingNumber,
        estimatedDelivery: record.estimatedDelivery,
      }
    : null;
}

/** Removes every order of one bot. Returns how many were removed. */
export async function deleteAllOrders(userId: string, botId: string): Promise<number> {
  const _botId = toObjectId(botId);
  if (!_botId) return 0;
  await ensureIndexes();
  const result = await orders().deleteMany({ userId, botId: _botId });
  return result.deletedCount;
}

/** Removes every order of a bot. Called when the bot itself is deleted. */
export async function deleteOrdersForBot(botId: ObjectId): Promise<void> {
  await ensureIndexes();
  await orders().deleteMany({ botId });
}
