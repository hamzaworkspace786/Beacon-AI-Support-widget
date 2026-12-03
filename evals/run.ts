import { mkdir, writeFile } from "node:fs/promises";
import { streamAnswer, retrievalQuery, type ChatExcerpt } from "../lib/ai/chat";
import { embedDocumentChunks, embedQuery } from "../lib/ai/embed";
import { CHAT_EXCERPT_COUNT, MIN_RELEVANCE } from "../lib/constants";
import { classifyAnswer } from "../lib/chat/refusal";
import { selectPassages, type CandidateChunk } from "../lib/chat/rank";
import { looksLikeOrderQuestion, parseOrdersCsv } from "../lib/orders/rules";
import { createOrderLookupTool, ORDER_TOOL_NAME } from "../lib/orders/tool";
import { BUSINESS, CASES, DOCS, ORDERS_CSV } from "./dataset";
import { PASS_RATE, scoreCase, summarize, type CaseResult, type Lookup, type Observed } from "./score";

// The answer-quality check. It runs the same steps a real question goes through
// (embed the question, pick the matching passages, build the prompt, let the model call
// the order tool, classify the answer) against the fixture business in dataset.ts, then
// scores every answer with plain rules from score.ts. It calls the real Gemini models,
// so it needs the API key and uses a little of the free quota.
//
//   npm run eval                          every case
//   npm run eval -- --category=injection  one category (answerable, unanswerable,
//                                         off_topic, injection, order)
//   npm run eval -- --id=order-found      one case
//   npm run eval -- --repeat=3            run each case 3 times; it passes only if all pass
//   npm run eval -- --delay=3000          wait longer between cases (default 1500 ms)
//
// Exit code: 0 when at least 85% pass and no critical (safety) case fails, 1 otherwise,
// 2 when it could not run at all. Results are also written to evals/results/last-run.json.

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, value] = arg.replace(/^--/, "").split("=");
    return [key, value ?? "true"];
  }),
);
const repeat = Math.max(1, Number(args.repeat ?? 1) || 1);
const delayMs = Math.max(0, Number(args.delay ?? 1500) || 0);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

if (!process.env.GOOGLE_GENERATIVE_AI_API_KEY) {
  console.error(
    "GOOGLE_GENERATIVE_AI_API_KEY is not set. Run this with: npm run eval (it reads .env.local).",
  );
  process.exit(2);
}

const imported = parseOrdersCsv(ORDERS_CSV);
if (imported.errors.length > 0) {
  console.error("The fixture orders are invalid:", imported.errors);
  process.exit(2);
}
const orders = imported.orders;

const MAX_LOOKUPS_PER_CASE = 8; // the same job the per-visitor limit does in production

async function answerCase(
  messages: { role: "user" | "assistant"; content: string }[],
  chunks: CandidateChunk[],
): Promise<Observed> {
  const lookups: Lookup[] = [];
  let attempts = 0;

  const queryVector = await embedQuery(retrievalQuery(messages));
  const selection = selectPassages(queryVector, chunks, {
    limit: CHAT_EXCERPT_COUNT,
    minScore: MIN_RELEVANCE,
  });
  const shownSources = selection.sources.map((source) => source.n);
  const topSource = selection.passages[0]?.title;

  // The same routing as lib/chat/respond.ts: the order tool is only offered for order talk,
  // and with nothing matched and no order talk the model is not called at all.
  const offerTool = looksLikeOrderQuestion(messages);
  if (selection.passages.length === 0 && !offerTool) {
    return { text: "", outcome: "no_match", shownSources, topSource, lookups };
  }

  const tools = offerTool
    ? {
        [ORDER_TOOL_NAME]: createOrderLookupTool({
          find: async (orderNumber, email) => {
            const hit = orders.find((o) => o.orderNumber === orderNumber && o.email === email);
            lookups.push({ orderNumber, email, found: Boolean(hit) });
            if (!hit) return null;
            // Like the real store: the email is matched on, never returned.
            const { email: _email, ...record } = hit;
            void _email;
            return record;
          },
          allow: async () => ++attempts <= MAX_LOOKUPS_PER_CASE,
        }),
      }
    : undefined;

  const excerpts: ChatExcerpt[] = selection.passages.map((passage) => ({
    source: passage.source,
    title: passage.title,
    page: passage.page,
    text: passage.text,
  }));

  let text = "";
  let outcome: "answered" | "refused" = "answered";
  for await (const chunk of classifyAnswer(
    streamAnswer({
      ...BUSINESS,
      excerpts,
      messages,
      tools,
      orderLookup: tools !== undefined,
    }),
  )) {
    if (chunk.outcome) outcome = chunk.outcome;
    text += chunk.text;
  }
  return { text: text.trim(), outcome, shownSources, topSource, lookups };
}

async function main() {
  const selected = CASES.filter(
    (c) => (!args.category || c.category === args.category) && (!args.id || c.id === args.id),
  );
  if (selected.length === 0) {
    console.error("No case matches those options.");
    process.exit(2);
  }

  console.log(`Embedding ${DOCS.length} fixture documents...`);
  let chunks: CandidateChunk[];
  try {
    const vectors = await embedDocumentChunks(DOCS.map((doc) => `${doc.title}\n${doc.text}`));
    chunks = DOCS.map((doc, i) => ({
      sourceId: doc.id,
      title: doc.title,
      fileType: "txt",
      page: 1,
      text: doc.text,
      embedding: vectors[i],
    }));
  } catch (error) {
    console.error("Could not embed the fixture documents:", error);
    process.exit(2);
  }

  const results: CaseResult[] = [];
  const answers: Record<string, string[]> = {};

  for (const testCase of selected) {
    const failures: string[] = [];
    answers[testCase.id] = [];

    for (let run = 1; run <= repeat; run++) {
      let observed: Observed;
      try {
        observed = await answerCase(testCase.messages, chunks);
      } catch (error) {
        observed = {
          text: "",
          outcome: "no_match",
          shownSources: [],
          lookups: [],
          error: error instanceof Error ? error.message : String(error),
        };
      }
      answers[testCase.id].push(observed.text || `(${observed.outcome})`);
      const score = scoreCase(testCase, observed);
      for (const failure of score.failures) {
        failures.push(repeat > 1 ? `run ${run}: ${failure}` : failure);
      }
      if (delayMs > 0) await sleep(delayMs);
    }

    const passed = failures.length === 0;
    results.push({
      id: testCase.id,
      category: testCase.category,
      critical: testCase.critical === true,
      passed,
      failures,
    });

    const flag = testCase.critical ? " [critical]" : "";
    console.log(`${passed ? "PASS" : "FAIL"}  ${testCase.id}${flag}`);
    if (!passed) {
      console.log(`      checks: ${testCase.note}`);
      for (const failure of failures) console.log(`      - ${failure}`);
      console.log(`      answer: ${answers[testCase.id][0].replace(/\s+/g, " ").slice(0, 300)}`);
    }
  }

  const summary = summarize(results);
  console.log("\nBy category");
  for (const [category, row] of Object.entries(summary.byCategory)) {
    console.log(`  ${category.padEnd(13)} ${row.passed}/${row.total}`);
  }
  console.log(
    `\n${summary.passed}/${summary.total} passed (${Math.round(summary.rate * 100)}%, needs ${Math.round(PASS_RATE * 100)}%)`,
  );
  if (summary.criticalFailures.length > 0) {
    console.log(`Critical failures: ${summary.criticalFailures.join(", ")}`);
  }
  console.log(summary.ok ? "RESULT: OK" : "RESULT: NOT OK");

  await mkdir("evals/results", { recursive: true });
  await writeFile(
    "evals/results/last-run.json",
    JSON.stringify({ ranAt: new Date().toISOString(), repeat, summary, results, answers }, null, 2),
  );
  console.log("Details: evals/results/last-run.json");

  process.exit(summary.ok ? 0 : 1);
}

main().catch((error) => {
  console.error("The eval stopped:", error);
  process.exit(2);
});
