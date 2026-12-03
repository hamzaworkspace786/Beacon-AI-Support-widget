import {
  MAX_ORDERS_PER_BOT,
  ORDER_ITEMS_MAX,
  ORDER_NUMBER_MAX,
  ORDER_SHORT_FIELD_MAX,
} from "../constants";
import { isValidEmail } from "../leads/validate";
import type { ChatMessage, OrderStatus } from "../types";

// The pure rules of the order lookup: how order numbers and emails are cleaned,
// how an imported CSV file becomes orders, what the model is allowed to see of an
// order, and when a conversation is about an order at all. No database and no
// server code, so all of it can be tested on its own.

export const ORDER_STATUSES: OrderStatus[] = [
  "processing",
  "shipped",
  "out_for_delivery",
  "delivered",
  "cancelled",
  "returned",
];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  processing: "Processing",
  shipped: "Shipped",
  out_for_delivery: "Out for delivery",
  delivered: "Delivered",
  cancelled: "Cancelled",
  returned: "Returned",
};

export interface ParsedOrder {
  /** Normalized: uppercase, no "#" and no spaces. */
  orderNumber: string;
  /** Normalized: lowercase. */
  email: string;
  status: OrderStatus;
  items: string;
  carrier: string;
  trackingNumber: string;
  /** YYYY-MM-DD, or an empty string. */
  estimatedDelivery: string;
}

// --- Cleaning what people type ---------------------------------------------------

const ORDER_NUMBER = /^[A-Z0-9][A-Z0-9_-]{1,}$/;

/**
 * "#ord-1042", " ORD 1042 " and "ORD-1042" are the same order. Returns null when it
 * can't be an order number. Only letters, digits, "-" and "_" survive, so nothing a
 * visitor types can become a database operator or a pattern.
 */
export function normalizeOrderNumber(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim().replace(/^#/, "").replace(/\s+/g, "").toUpperCase();
  if (value.length > ORDER_NUMBER_MAX || !ORDER_NUMBER.test(value)) return null;
  return value;
}

export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const value = input.trim().toLowerCase();
  return isValidEmail(value) ? value : null;
}

/**
 * Text that came from the owner's file and goes to the model: control characters and
 * angle brackets are removed (so it can't close or open a tag), "[[" is broken (so it
 * can't imitate the bot's internal marker), spaces are collapsed and the length is capped.
 */
export function sanitizeField(value: unknown, max: number): string {
  if (typeof value !== "string") return "";
  return value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/[<>]/g, " ")
    .replace(/\[\[/g, "[")
    .replace(/\]\]/g, "]")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, max);
}

/** True for a real calendar date written YYYY-MM-DD. */
export function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function parseStatus(input: string): OrderStatus | null {
  const value = input.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return (ORDER_STATUSES as string[]).includes(value) ? (value as OrderStatus) : null;
}

// --- Reading a CSV file ----------------------------------------------------------

/**
 * Splits CSV text into rows of cells. Handles quoted cells with commas, doubled quotes
 * and line breaks inside quotes, Windows line endings and a leading byte-order mark.
 * Rows that are completely empty are skipped.
 */
export function parseCsv(text: string): string[][] {
  const source = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;

  const endCell = () => {
    row.push(cell);
    cell = "";
  };
  const endRow = () => {
    endCell();
    if (row.some((value) => value.trim() !== "")) rows.push(row);
    row = [];
  };

  for (let i = 0; i < source.length; i++) {
    const char = source[i];
    if (quoted) {
      if (char === '"') {
        if (source[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        cell += char;
      }
    } else if (char === '"' && cell === "") {
      quoted = true;
    } else if (char === ",") {
      endCell();
    } else if (char === "\n") {
      endRow();
    } else if (char === "\r") {
      // Part of "\r\n", or a lone "\r" used as a line break.
      if (source[i + 1] !== "\n") endRow();
    } else {
      cell += char;
    }
  }
  endRow();
  return rows;
}

const HEADER_ALIASES: Record<string, string> = {
  order: "order_number",
  order_no: "order_number",
  order_id: "order_number",
  number: "order_number",
  email_address: "email",
  customer_email: "email",
  tracking: "tracking_number",
  tracking_no: "tracking_number",
  tracking_id: "tracking_number",
  eta: "estimated_delivery",
  delivery_date: "estimated_delivery",
  expected_delivery: "estimated_delivery",
  item: "items",
  products: "items",
};

function headerKey(raw: string): string {
  const key = raw.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return HEADER_ALIASES[key] ?? key;
}

export interface OrdersParseResult {
  orders: ParsedOrder[];
  /** Problems that are safe to show, with row numbers. Any problem means nothing is imported. */
  errors: string[];
}

const MAX_ERRORS_SHOWN = 8;

/**
 * Turns CSV text into orders. All or nothing: if any row has a problem the result has
 * errors and the caller imports nothing, so the owner never ends up with half a file.
 *
 * Needed columns: order_number, email, status. Optional: items, carrier,
 * tracking_number, estimated_delivery (YYYY-MM-DD). Other columns are ignored.
 */
export function parseOrdersCsv(text: string): OrdersParseResult {
  const rows = parseCsv(text);
  if (rows.length === 0) return { orders: [], errors: ["The file is empty."] };

  const header = rows[0].map(headerKey);
  const missing = ["order_number", "email", "status"].filter((name) => !header.includes(name));
  if (missing.length > 0) {
    return {
      orders: [],
      errors: [
        `The first row must name the columns. Missing: ${missing.join(", ")}. Needed: order_number, email, status.`,
      ],
    };
  }

  const dataRows = rows.slice(1);
  if (dataRows.length === 0) {
    return { orders: [], errors: ["The file has no orders below the first row."] };
  }
  if (dataRows.length > MAX_ORDERS_PER_BOT) {
    return {
      orders: [],
      errors: [`A bot can hold ${MAX_ORDERS_PER_BOT} orders. This file has ${dataRows.length}.`],
    };
  }

  const orders: ParsedOrder[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  const problem = (rowNumber: number, message: string) => {
    if (errors.length < MAX_ERRORS_SHOWN) errors.push(`Row ${rowNumber}: ${message}`);
    else if (errors.length === MAX_ERRORS_SHOWN) errors.push("More problems were found.");
  };

  dataRows.forEach((cells, index) => {
    const rowNumber = index + 2; // the header is row 1
    const get = (name: string) => cells[header.indexOf(name)] ?? "";

    const orderNumber = normalizeOrderNumber(get("order_number"));
    if (!orderNumber) {
      return problem(
        rowNumber,
        `"${sanitizeField(get("order_number"), 30)}" isn't a valid order number (letters, digits, "-" and "_" only).`,
      );
    }
    if (seen.has(orderNumber)) return problem(rowNumber, `order ${orderNumber} appears twice.`);
    seen.add(orderNumber);

    const email = normalizeEmail(get("email"));
    if (!email) {
      return problem(rowNumber, `"${sanitizeField(get("email"), 40)}" isn't a valid email address.`);
    }

    const status = parseStatus(get("status"));
    if (!status) {
      return problem(
        rowNumber,
        `"${sanitizeField(get("status"), 30)}" isn't a known status. Use: ${ORDER_STATUSES.join(", ")}.`,
      );
    }

    const estimatedDelivery = get("estimated_delivery").trim();
    if (estimatedDelivery && !isIsoDate(estimatedDelivery)) {
      return problem(
        rowNumber,
        `the delivery date "${sanitizeField(estimatedDelivery, 20)}" must look like 2026-12-24.`,
      );
    }

    orders.push({
      orderNumber,
      email,
      status,
      items: sanitizeField(get("items"), ORDER_ITEMS_MAX),
      carrier: sanitizeField(get("carrier"), ORDER_SHORT_FIELD_MAX),
      trackingNumber: sanitizeField(get("tracking_number"), ORDER_SHORT_FIELD_MAX),
      estimatedDelivery,
    });
  });

  return errors.length > 0 ? { orders: [], errors } : { orders, errors: [] };
}

/** A small example file the owner can load to try the feature. */
export const SAMPLE_ORDERS_CSV = `order_number,email,status,items,carrier,tracking_number,estimated_delivery
ORD-1042,ana@example.com,shipped,"Blue running shoes (size 9); Sports socks",TCS,TCS-77120045,2026-12-08
ORD-1043,bilal@example.com,processing,"Leather wallet",,,2026-12-12
ORD-1044,ana@example.com,delivered,"Phone case",Leopards,LEO-55120987,2026-11-28
ORD-1045,sara@example.com,out_for_delivery,"Desk lamp",TCS,TCS-77120311,2026-12-04
ORD-1046,omar@example.com,cancelled,"Water bottle",,,
`;

// --- What the model may see ------------------------------------------------------

export interface OrderRecordShape {
  orderNumber: string;
  status: OrderStatus;
  items?: string;
  carrier?: string;
  trackingNumber?: string;
  estimatedDelivery?: string;
  // Anything else on the record (the email, the owner's id, database ids) is never listed
  // below, so it can never reach the model, even if a record gains new fields later.
  [extra: string]: unknown;
}

export interface OrderModelView {
  orderNumber: string;
  status: OrderStatus;
  statusLabel: string;
  items?: string;
  carrier?: string;
  trackingNumber?: string;
  estimatedDelivery?: string;
}

/**
 * The only shape in which an order reaches the model. It is built field by field from an
 * allow-list, never by copying the record. The customer's email is left out on purpose:
 * they already know it, and the model has no use for it.
 */
export function toModelView(order: OrderRecordShape): OrderModelView {
  const view: OrderModelView = {
    orderNumber: sanitizeField(order.orderNumber, ORDER_NUMBER_MAX),
    status: order.status,
    statusLabel: STATUS_LABEL[order.status] ?? "Unknown",
  };
  const items = sanitizeField(order.items, ORDER_ITEMS_MAX);
  const carrier = sanitizeField(order.carrier, ORDER_SHORT_FIELD_MAX);
  const trackingNumber = sanitizeField(order.trackingNumber, ORDER_SHORT_FIELD_MAX);
  const estimatedDelivery =
    typeof order.estimatedDelivery === "string" ? order.estimatedDelivery : "";
  if (items) view.items = items;
  if (carrier) view.carrier = carrier;
  if (trackingNumber) view.trackingNumber = trackingNumber;
  if (isIsoDate(estimatedDelivery)) view.estimatedDelivery = estimatedDelivery;
  return view;
}

// --- Is this conversation about an order? -----------------------------------------

const ORDER_WORDS =
  /\b(orders?|tracking|track(?:ed|ing)?|shipments?|shipped|shipping status|parcels?|packages?|dispatch(?:ed)?|delivery status|where(?:'s| is) my|status of my)\b/i;
// "ORD-1042", "TCS-77120045" or "#1042"
const ORDER_NUMBER_SHAPE = /\b[A-Za-z]{2,6}-\d{3,10}\b|#\d{3,10}\b/;

/**
 * A cheap check, with no AI, of whether the order tool should be offered for this
 * question. The tool is only given to the model when the customer's last few messages
 * talk about an order or contain something shaped like an order number. Everywhere else
 * the model has no tools at all: no tool, no way to misuse it. A wrong "yes" only costs
 * one slightly bigger model call, and a wrong "no" makes the bot say it can't help.
 */
export function looksLikeOrderQuestion(messages: ChatMessage[]): boolean {
  const recent = messages
    .filter((message) => message.role === "user")
    .slice(-3)
    .map((message) => message.content);
  return recent.some((text) => ORDER_WORDS.test(text) || ORDER_NUMBER_SHAPE.test(text));
}
