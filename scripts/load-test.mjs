// Load test. Sends many requests at once and reports how the server copes.
//
//   npm run load -- --mode=health                      the database check, cheap
//   npm run load -- --mode=config --bot=bot_...        what the widget loads first
//   npm run load -- --mode=chat   --bot=bot_...        real questions (uses AI quota)
//
// Options: --url=http://localhost:3000  --requests=200  --concurrency=20
//          --visitors=5 (chat: how many different visitors the requests are spread over)
//          --question="How long does delivery take?"
//
// Run it against `npm run build && npm start`, not `npm run dev`: dev mode is much slower
// and says nothing about production. Never point it at a site you don't own.
//
// Reading the chat results: Beacon limits each visitor and each network address, so a chat
// load test is SUPPOSED to produce 429 answers once a limit is reached. That is the limiter
// working. What must never appear is a 5xx or a dropped connection.

import { randomUUID } from "node:crypto";

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, "").split("=");
    return [key, rest.length ? rest.join("=") : "true"];
  }),
);

const base = (args.url ?? "http://localhost:3000").replace(/\/$/, "");
const mode = args.mode ?? "health";
const bot = args.bot;
const question = args.question ?? "How long does delivery take?";
const visitorCount = Math.max(1, Number(args.visitors ?? 5) || 5);

const defaults = { health: [200, 20], config: [300, 30], chat: [30, 3] }[mode];
if (!defaults) fail(`Unknown --mode "${mode}". Use health, config or chat.`);
const total = Math.max(1, Number(args.requests ?? defaults[0]) || defaults[0]);
const concurrency = Math.max(1, Number(args.concurrency ?? defaults[1]) || defaults[1]);

if ((mode === "config" || mode === "chat") && !/^bot_[0-9a-f]{20}$/.test(bot ?? "")) {
  fail(`--mode=${mode} needs --bot=bot_... (the public id from the Install tab).`);
}

function fail(message) {
  console.error(message);
  process.exit(2);
}

const visitors = Array.from({ length: visitorCount }, () => randomUUID());

function buildRequest(n) {
  if (mode === "health") return { path: "/api/health", init: {} };
  if (mode === "config") return { path: `/api/widget/${bot}/config`, init: {} };
  return {
    path: `/api/widget/${bot}/chat`,
    init: {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: new URL(base).origin,
        "X-Beacon-Visitor": visitors[n % visitors.length],
      },
      body: JSON.stringify({ messages: [{ role: "user", content: question }] }),
    },
  };
}

const results = [];

async function one(n) {
  const { path, init } = buildRequest(n);
  const started = performance.now();
  try {
    const response = await fetch(base + path, init);
    const firstByte = performance.now() - started; // for chat: until the first words are ready
    await response.arrayBuffer();
    results.push({ status: response.status, firstByte, total: performance.now() - started });
  } catch (error) {
    results.push({ status: "network error", error: String(error?.cause?.code ?? error), total: performance.now() - started });
  }
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
}

function row(label, values) {
  const sorted = [...values].sort((a, b) => a - b);
  const ms = (v) => `${Math.round(v)} ms`.padStart(9);
  console.log(
    `  ${label.padEnd(18)}${ms(percentile(sorted, 50))}${ms(percentile(sorted, 95))}${ms(percentile(sorted, 99))}${ms(sorted[sorted.length - 1] ?? 0)}`,
  );
}

console.log(`${mode} test: ${total} requests, ${concurrency} at a time, against ${base}`);
if (mode === "chat") {
  console.log(
    `Each accepted request uses AI quota. Spread over ${visitorCount} visitor(s); expect 429s once a limit is reached.\n`,
  );
}

let next = 0;
const begin = performance.now();
await Promise.all(
  Array.from({ length: concurrency }, async () => {
    while (next < total) await one(next++);
  }),
);
const seconds = (performance.now() - begin) / 1000;

const byStatus = {};
for (const r of results) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;

console.log("Answers");
for (const [status, count] of Object.entries(byStatus).sort()) {
  console.log(`  ${String(status).padEnd(15)}${String(count).padStart(5)}`);
}
console.log(`\nSpeed: ${(results.length / seconds).toFixed(1)} requests per second over ${seconds.toFixed(1)} s`);

const answered = results.filter((r) => r.firstByte !== undefined);
console.log("\nTime            p50      p95      p99      max");
row(mode === "chat" ? "first words ready" : "first byte", answered.map((r) => r.firstByte));
row("whole response", answered.map((r) => r.total));

const errors = results.filter((r) => typeof r.status !== "number" || r.status >= 500);
const sample = [...new Set(errors.map((r) => r.error ?? r.status))].slice(0, 3);
if (errors.length > 0) console.log(`\nProblems: ${errors.length} (${sample.join(", ")})`);

const expectedOnly = mode === "chat" ? (s) => s === 200 || s === 429 : (s) => s === 200;
const unexpected = results.filter((r) => !expectedOnly(r.status));
console.log(
  `\nRESULT: ${unexpected.length === 0 ? "OK" : `NOT OK, ${unexpected.length} unexpected answers`}`,
);
process.exit(unexpected.length === 0 ? 0 : 1);
