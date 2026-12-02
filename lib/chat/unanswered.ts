// Finding the questions the bot couldn't answer. Pure code with no database, so it
// can be tested on its own.
//
// A saved conversation is a list of messages. A bot reply with outcome "no_match"
// or "refused" is unanswered, and the message just before it is the visitor's question.

export interface MessageLike {
  role: "user" | "assistant";
  content: string;
  outcome?: string;
  createdAt: Date | string;
}

export interface UnansweredHit {
  question: string;
  askedAt: Date;
}

export interface UnansweredGroup {
  question: string;
  count: number;
  lastAskedAt: Date;
}

/** The same question typed slightly differently should count as one. */
export function normalizeQuestion(question: string): string {
  return question
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[?!.\s]+$/, "")
    .trim();
}

/** Every question in one conversation that the bot couldn't answer. */
export function extractUnanswered(messages: MessageLike[]): UnansweredHit[] {
  const hits: UnansweredHit[] = [];
  for (let i = 1; i < messages.length; i++) {
    const message = messages[i];
    const previous = messages[i - 1];
    if (
      message.role === "assistant" &&
      (message.outcome === "no_match" || message.outcome === "refused") &&
      previous.role === "user"
    ) {
      hits.push({ question: previous.content.trim(), askedAt: new Date(previous.createdAt) });
    }
  }
  return hits;
}

/**
 * Group repeated questions (ignoring capital letters, extra spaces and a final
 * question mark), most often asked first, then most recent. Shows the wording of
 * the latest time it was asked.
 */
export function groupUnanswered(hits: UnansweredHit[], limit: number): UnansweredGroup[] {
  const groups = new Map<string, UnansweredGroup>();

  for (const hit of hits) {
    const key = normalizeQuestion(hit.question);
    if (!key) continue;

    const group = groups.get(key);
    if (!group) {
      groups.set(key, { question: hit.question, count: 1, lastAskedAt: hit.askedAt });
    } else {
      group.count++;
      if (hit.askedAt > group.lastAskedAt) {
        group.lastAskedAt = hit.askedAt;
        group.question = hit.question;
      }
    }
  }

  return [...groups.values()]
    .sort((a, b) => b.count - a.count || b.lastAskedAt.getTime() - a.lastAskedAt.getTime())
    .slice(0, limit);
}
