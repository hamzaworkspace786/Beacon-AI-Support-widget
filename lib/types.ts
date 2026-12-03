// Shapes shared by the API and the UI. Dates travel as ISO strings.

export type BotStatus = "active" | "paused";

export interface BotSummary {
  /** Database id. Used in the dashboard and in the dashboard's API calls. */
  id: string;
  /** Public id (bot_...). This is the one the website embed code will carry. */
  publicId: string;
  name: string;
  /** The business the bot speaks for. Used in the bot's instructions from Phase 3. */
  businessName: string;
  greeting: string;
  /** Header and button color of the chat window, like #4f46e5. */
  color: string;
  /** Websites the widget may load on. Enforced from Phase 4. */
  allowedDomains: string[];
  /** A paused bot stays saved but the widget stops answering. Enforced for visitors from Phase 4. */
  status: BotStatus;
  /**
   * When true, the widget offers visitors a way to leave their email after the bot
   * couldn't answer. Off by default, because collecting emails is the owner's choice.
   */
  collectLeads: boolean;
  /**
   * When true, the bot may look up an order's status for a visitor who gives their order
   * number and email (Phase 6). Off by default: it needs orders imported on the Orders tab.
   */
  orderLookup: boolean;
  createdAt: string;
  updatedAt: string;
}

// --- Knowledge base (Phase 2) ---------------------------------------------------

export type FileType = "pdf" | "docx" | "txt";
export type SourceKind = "file" | "text";
/** "processing" while search vectors are made, then "ready" or "failed". */
export type SourceStatus = "processing" | "ready" | "failed";

export interface SourceSummary {
  id: string;
  botId: string;
  kind: SourceKind;
  title: string;
  /** Only for uploaded files. */
  fileType?: FileType;
  fileSize?: number;
  status: SourceStatus;
  /** A message that is safe to show, when status is "failed". */
  errorMessage?: string;
  pageCount: number;
  /** Small pieces of text the chat compares questions against. */
  chunkCount: number;
  characterCount: number;
  /** The start of the text, so you can check it was read correctly. */
  excerpt: string;
  createdAt: string;
}

// --- Chat (Phase 3) -------------------------------------------------------------

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

/**
 * "answered": the bot found matching material and answered from it.
 * "no_match": nothing in the knowledge base matched, so the bot said it didn't know.
 * "refused": material matched, but it did not contain the answer.
 * Phase 5 lists the "no_match" questions so the owner knows what to add.
 */
export type ChatOutcome = "answered" | "no_match" | "refused";

/** A source an answer may cite. The answer refers to it as [n]. */
export interface SourceRef {
  n: number;
  sourceId: string;
  title: string;
  /** How closely the best passage of this source matched the question, 0 to 1. */
  score: number;
}

export interface SavedChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  outcome?: ChatOutcome;
  sources: SourceRef[];
  /** Tools the bot used for this answer, like "lookup_order". Empty for ordinary answers. */
  tools?: string[];
  createdAt: string;
}

// --- Conversations, insights and leads (Phase 5) ---------------------------------

/** One visitor's conversation, as a line in the list. */
export interface ConversationSummary {
  id: string;
  /** The first few characters of the visitor's random id, to tell visitors apart. */
  visitorLabel: string;
  firstQuestion: string;
  messageCount: number;
  /** How many of the bot's answers were "I couldn't find that". */
  unansweredCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConversationDetail {
  id: string;
  visitorLabel: string;
  messages: SavedChatMessage[];
  createdAt: string;
  updatedAt: string;
}

/** A question the bot couldn't answer, with how often it was asked. */
export interface UnansweredQuestion {
  question: string;
  count: number;
  lastAskedAt: string;
}

export interface InsightsSummary {
  /** The window these numbers cover, in days. */
  days: number;
  conversations: number;
  answered: number;
  unanswered: number;
  leads: number;
}

export interface LeadSummary {
  id: string;
  email: string;
  name: string;
  /** What the visitor had asked when they left their email. */
  question: string;
  createdAt: string;
}

// --- Orders and the lookup tool (Phase 6) ------------------------------------------

export type OrderStatus =
  | "processing"
  | "shipped"
  | "out_for_delivery"
  | "delivered"
  | "cancelled"
  | "returned";

/** One order, as the owner sees it in the Orders tab. */
export interface OrderSummary {
  id: string;
  orderNumber: string;
  email: string;
  status: OrderStatus;
  items: string;
  carrier: string;
  trackingNumber: string;
  /** YYYY-MM-DD, or empty. */
  estimatedDelivery: string;
}
