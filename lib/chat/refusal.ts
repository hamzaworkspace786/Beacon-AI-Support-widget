// How the bot tells Beacon that it could not answer a question.
//
// A question can fail in two ways. Either nothing in the knowledge matches at all,
// which Beacon notices by itself from the match scores. Or something related is found
// (a shipping policy for a question about gift cards), the model reads it, and the
// answer is not in it. For the second case the model is told to begin its reply with
// this marker. Beacon removes the marker before anyone sees it and records the
// question as unanswered, so it shows up in the owner's list of gaps.
//
// Pure code with no server parts, so it can be tested on its own.

export const NO_ANSWER_MARKER = "[[NO_ANSWER]]";

export type StartKind =
  /** Not enough text yet to tell (it could still turn into the marker). */
  | "pending"
  /** The reply begins with the marker: the bot could not answer. */
  | "refusal"
  /** The reply is a normal answer. */
  | "answer";

export interface ClassifiedAnswerChunk {
  text: string;
  outcome?: "answered" | "refused";
}

/**
 * Looks at the first characters of a reply. Leading whitespace is ignored. While
 * the text so far could still become the marker ("[[NO_"), the answer is "pending".
 */
export function classifyStart(buffer: string): StartKind {
  const text = buffer.trimStart();
  if (text.startsWith(NO_ANSWER_MARKER)) return "refusal";
  if (NO_ANSWER_MARKER.startsWith(text)) return "pending"; // includes an empty buffer
  return "answer";
}

/** The reply without the marker and the whitespace after it. */
export function stripMarker(buffer: string): string {
  return buffer.trimStart().slice(NO_ANSWER_MARKER.length).trimStart();
}

/** Removes the internal marker and reports whether the model declined to answer. */
export async function* classifyAnswer(
  chunks: AsyncIterable<string>,
): AsyncGenerator<ClassifiedAnswerChunk> {
  let pending = "";
  let outcome: "answered" | "refused" | undefined;

  for await (const chunk of chunks) {
    if (outcome) {
      yield { text: chunk };
      continue;
    }

    pending += chunk;
    const start = classifyStart(pending);
    if (start === "pending") continue;

    outcome = start === "refusal" ? "refused" : "answered";
    yield {
      text: outcome === "refused" ? stripMarker(pending) : pending,
      outcome,
    };
    pending = "";
  }

  if (!outcome) {
    yield { text: pending, outcome: "answered" };
  }
}
