import assert from "node:assert/strict";
import test from "node:test";
import {
  extractUnanswered,
  groupUnanswered,
  normalizeQuestion,
  type MessageLike,
} from "../lib/chat/unanswered";
import { classifyAnswer } from "../lib/chat/refusal";
import { csvCell, isValidEmail, leadSchema, leadsToCsv } from "../lib/leads/validate";

const at = (minutes: number) => new Date(Date.UTC(2026, 10, 20, 10, minutes));

// --- unanswered questions -------------------------------------------------------

test("normalizeQuestion ignores case, extra spaces and a final question mark", () => {
  assert.equal(normalizeQuestion("  Do you SHIP   to Dubai?? "), "do you ship to dubai");
  assert.equal(normalizeQuestion("Do you ship to Dubai"), "do you ship to dubai");
  assert.equal(normalizeQuestion("   ?  "), "");
});

test("extractUnanswered finds the question before each 'couldn't answer' reply", () => {
  const messages: MessageLike[] = [
    { role: "user", content: "How long is delivery?", createdAt: at(0) },
    { role: "assistant", content: "2 days [1]", outcome: "answered", createdAt: at(1) },
    { role: "user", content: " Do you sell gift cards? ", createdAt: at(2) },
    { role: "assistant", content: "I couldn't find that", outcome: "no_match", createdAt: at(3) },
    { role: "user", content: "Do you ship to Dubai?", createdAt: at(4) },
    { role: "assistant", content: "I couldn't find that", outcome: "no_match", createdAt: at(5) },
  ];
  const hits = extractUnanswered(messages);
  assert.deepEqual(
    hits.map((hit) => hit.question),
    ["Do you sell gift cards?", "Do you ship to Dubai?"],
  );
  assert.equal(hits[0].askedAt.getTime(), at(2).getTime());
});

test("extractUnanswered handles messages saved with ISO date strings and empty lists", () => {
  assert.deepEqual(extractUnanswered([]), []);
  const hits = extractUnanswered([
    { role: "user", content: "Q", createdAt: at(0).toISOString() },
    { role: "assistant", content: "A", outcome: "no_match", createdAt: at(1).toISOString() },
  ]);
  assert.equal(hits.length, 1);
  assert.equal(hits[0].askedAt.getTime(), at(0).getTime());
});

test("extractUnanswered ignores an unanswered-looking reply with no question before it", () => {
  const hits = extractUnanswered([
    { role: "assistant", content: "A", outcome: "no_match", createdAt: at(0) },
    { role: "assistant", content: "B", outcome: "no_match", createdAt: at(1) },
  ]);
  assert.deepEqual(hits, []);
});

test("extractUnanswered includes replies that refused despite related knowledge matching", () => {
  const hits = extractUnanswered([
    { role: "user", content: "Related but still unanswered?", createdAt: at(0) },
    { role: "assistant", content: "I couldn't find that", outcome: "refused", createdAt: at(1) },
    { role: "user", content: "Nothing matched?", createdAt: at(2) },
    { role: "assistant", content: "I couldn't find that", outcome: "no_match", createdAt: at(3) },
  ]);
  assert.deepEqual(hits.map((hit) => hit.question), [
    "Related but still unanswered?",
    "Nothing matched?",
  ]);
});

test("groupUnanswered merges repeats, counts them, and keeps the latest wording", () => {
  const groups = groupUnanswered(
    [
      { question: "Do you ship to Dubai?", askedAt: at(0) },
      { question: "Gift cards?", askedAt: at(5) },
      { question: "do you SHIP to dubai", askedAt: at(10) },
      { question: "  ", askedAt: at(11) },
    ],
    10,
  );
  assert.equal(groups.length, 2);
  assert.equal(groups[0].count, 2);
  assert.equal(groups[0].question, "do you SHIP to dubai"); // the latest time it was asked
  assert.equal(groups[0].lastAskedAt.getTime(), at(10).getTime());
  assert.equal(groups[1].question, "Gift cards?");
});

test("groupUnanswered sorts by count then recency, and applies the limit", () => {
  const hits = [
    { question: "a", askedAt: at(1) },
    { question: "b", askedAt: at(9) },
    { question: "c", askedAt: at(5) },
    { question: "c", askedAt: at(6) },
  ];
  assert.deepEqual(
    groupUnanswered(hits, 10).map((group) => group.question),
    ["c", "b", "a"],
  );
  assert.equal(groupUnanswered(hits, 2).length, 2);
});

test("classifyAnswer recognizes a refusal marker split across stream chunks and removes it", async () => {
  async function* chunks() {
    yield "  [[NO_";
    yield "ANSWER]] I couldn't find that.";
  }

  const result = [];
  for await (const chunk of classifyAnswer(chunks())) result.push(chunk);
  assert.deepEqual(result, [
    { text: "I couldn't find that.", outcome: "refused" },
  ]);
});

test("classifyAnswer leaves ordinary answers unchanged", async () => {
  async function* chunks() {
    yield "Delivery ";
    yield "takes two days.";
  }

  const result = [];
  for await (const chunk of classifyAnswer(chunks())) result.push(chunk);
  assert.deepEqual(result, [
    { text: "Delivery ", outcome: "answered" },
    { text: "takes two days." },
  ]);
});

// --- leads ----------------------------------------------------------------------

test("isValidEmail catches typos but accepts ordinary addresses", () => {
  assert.equal(isValidEmail("ana@example.com"), true);
  assert.equal(isValidEmail("ana.b+shop@mail.example.co.uk"), true);
  assert.equal(isValidEmail("ana@example"), false);
  assert.equal(isValidEmail("ana example@x.com"), false);
  assert.equal(isValidEmail("@example.com"), false);
  assert.equal(isValidEmail("ana@"), false);
  assert.equal(isValidEmail(`${"a".repeat(250)}@x.com`), false);
});

test("leadSchema trims and lowercases the email and allows the optional fields", () => {
  const ok = leadSchema.safeParse({ email: "  Ana@Example.COM ", name: " Ana ", question: "Gift cards?" });
  assert.equal(ok.success, true);
  if (ok.success) {
    assert.equal(ok.data.email, "ana@example.com");
    assert.equal(ok.data.name, "Ana");
  }
  assert.equal(leadSchema.safeParse({ email: "ana@example.com" }).success, true);
});

test("leadSchema rejects bad emails, long fields and unknown fields", () => {
  assert.equal(leadSchema.safeParse({ email: "" }).success, false);
  assert.equal(leadSchema.safeParse({ email: "not an email" }).success, false);
  assert.equal(leadSchema.safeParse({ name: "Ana" }).success, false);
  assert.equal(leadSchema.safeParse({ email: "a@b.co", name: "x".repeat(81) }).success, false);
  assert.equal(leadSchema.safeParse({ email: "a@b.co", question: "x".repeat(501) }).success, false);
  assert.equal(leadSchema.safeParse({ email: "a@b.co", botId: "someone-else" }).success, false);
});

test("leadSchema accepts the hidden spam-trap field so the route can check it", () => {
  const parsed = leadSchema.safeParse({ email: "a@b.co", website: "http://spam.example" });
  assert.equal(parsed.success, true);
  if (parsed.success) assert.equal(parsed.data.website, "http://spam.example");
});

test("csvCell doubles quotes and neutralizes spreadsheet formulas", () => {
  assert.equal(csvCell('He said "hi"'), '"He said ""hi"""');
  assert.equal(csvCell("plain"), '"plain"');
  assert.equal(csvCell("=HYPERLINK(\"http://evil\")"), '"\'=HYPERLINK(""http://evil"")"');
  assert.equal(csvCell("+1 555"), '"\'+1 555"');
  assert.equal(csvCell("-2"), '"\'-2"');
  assert.equal(csvCell("@SUM(A1)"), '"\'@SUM(A1)"');
  assert.equal(csvCell("a,b\nc"), '"a,b\nc"');
});

test("leadsToCsv has a header row, a byte-order mark and Windows line endings", () => {
  const csv = leadsToCsv([
    { createdAt: "2026-11-20T10:00:00.000Z", email: "a@b.co", name: "Ana", question: "Gift cards?" },
  ]);
  assert.ok(csv.startsWith("\uFEFF"));
  const lines = csv.slice(1).split("\r\n");
  assert.equal(lines[0], '"Date","Email","Name","Question"');
  assert.equal(lines[1], '"2026-11-20T10:00:00.000Z","a@b.co","Ana","Gift cards?"');
  assert.equal(lines[2], "");
});
