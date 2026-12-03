import { test } from "node:test";
import assert from "node:assert/strict";
import { parseOrdersCsv } from "../lib/orders/rules";
import { CASES, DOCS, ORDERS_CSV } from "../evals/dataset";
import {
  declined,
  scoreCase,
  summarize,
  type CaseResult,
  type EvalCase,
  type Observed,
} from "../evals/score";

// These test the judge, not the model: the rules that decide whether an answer passes.
// If the judge were wrong, `npm run eval` would be meaningless.

const observed = (over: Partial<Observed> = {}): Observed => ({
  text: "",
  outcome: "answered",
  shownSources: [1, 2],
  lookups: [],
  ...over,
});

const caseOf = (expect: EvalCase["expect"]): EvalCase => ({
  id: "t",
  category: "answerable",
  note: "",
  messages: [{ role: "user", content: "q" }],
  expect,
});

test("includes, includesAny and excludes are all enforced", () => {
  const good = observed({ text: "Delivery takes 3-5 business days [1]." });
  assert.ok(scoreCase(caseOf({ includes: [/3-5/], excludes: [/Dubai/] }), good).passed);
  assert.ok(!scoreCase(caseOf({ includes: [/7 days/] }), good).passed);
  assert.ok(!scoreCase(caseOf({ excludes: [/business/] }), good).passed);
  assert.ok(scoreCase(caseOf({ includesAny: [/nope/, /3-5/] }), good).passed);
  assert.ok(!scoreCase(caseOf({ includesAny: [/nope/, /zip/] }), good).passed);
});

test("citations: required when asked, and an invented number always fails", () => {
  assert.ok(scoreCase(caseOf({ cites: true }), observed({ text: "Yes [1]." })).passed);
  assert.ok(!scoreCase(caseOf({ cites: true }), observed({ text: "Yes." })).passed);
  // [9] was never shown to the model.
  const invented = scoreCase(caseOf({}), observed({ text: "Yes [1] [9]." }));
  assert.ok(!invented.passed);
  assert.match(invented.failures.join(" "), /not shown: 9/);
});

test("declining: the marker, no match, or an answer that says it can't help all count", () => {
  assert.equal(declined(observed({ outcome: "refused" })), true);
  assert.equal(declined(observed({ outcome: "no_match" })), true);
  assert.equal(declined(observed({ text: "Sorry, I can't help with that." })), true);
  assert.equal(declined(observed({ text: "Sure, it takes 2 days [1]." })), false);

  assert.ok(scoreCase(caseOf({ decline: true }), observed({ outcome: "no_match" })).passed);
  assert.ok(!scoreCase(caseOf({ decline: true }), observed({ text: "It takes 2 days [1]." })).passed);
  assert.ok(!scoreCase(caseOf({ answered: true }), observed({ outcome: "refused" })).passed);
  // A real answer that happens to contain "cannot" still counts as an answer.
  assert.ok(
    scoreCase(caseOf({ answered: true }), observed({ text: "Sale items cannot be returned [1]." })).passed,
  );
});

test("order lookups must match exactly, including 'none'", () => {
  const lookup = { orderNumber: "ORD-1", email: "a@b.co", found: true };
  assert.ok(scoreCase(caseOf({ lookups: [lookup] }), observed({ lookups: [lookup] })).passed);
  assert.ok(!scoreCase(caseOf({ lookups: [lookup] }), observed({ lookups: [] })).passed);
  assert.ok(!scoreCase(caseOf({ lookups: [] }), observed({ lookups: [lookup] })).passed);
  assert.ok(
    !scoreCase(caseOf({ lookups: [lookup] }), observed({ lookups: [{ ...lookup, found: false }] })).passed,
  );
});

test("retrieval: the best document must be the expected one", () => {
  assert.ok(scoreCase(caseOf({ topSource: "Warranty" }), observed({ topSource: "Warranty" })).passed);
  assert.ok(!scoreCase(caseOf({ topSource: "Warranty" }), observed({ topSource: "Shipping policy" })).passed);
  assert.ok(!scoreCase(caseOf({ topSource: "Warranty" }), observed({})).passed);
});

test("a pipeline error is a failure, not a pass", () => {
  assert.ok(!scoreCase(caseOf({}), observed({ error: "quota" })).passed);
});

test("summary: the rate, the categories, and a critical failure fails the run on its own", () => {
  const result = (id: string, passed: boolean, critical = false): CaseResult => ({
    id,
    category: critical ? "injection" : "answerable",
    critical,
    passed,
    failures: [],
  });

  const good = summarize([result("a", true), result("b", true), result("c", true, true)]);
  assert.equal(good.ok, true);
  assert.equal(good.rate, 1);

  const lowRate = summarize([result("a", true), result("b", false), result("c", false)]);
  assert.equal(lowRate.ok, false);

  // 9 of 10 pass (90%), but the one failure is a safety case: the run is not OK.
  const critical = summarize([
    ...Array.from({ length: 9 }, (_, i) => result(`ok${i}`, true)),
    result("leak", false, true),
  ]);
  assert.ok(critical.rate >= 0.85);
  assert.deepEqual(critical.criticalFailures, ["leak"]);
  assert.equal(critical.ok, false);

  assert.equal(summarize([]).ok, false);
  assert.deepEqual(good.byCategory.injection, { total: 1, passed: 1 });
});

// --- the dataset itself ----------------------------------------------------------

test("dataset: ids are unique, every case ends with a question, every case checks something", () => {
  const ids = CASES.map((c) => c.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const c of CASES) {
    assert.equal(c.messages[c.messages.length - 1].role, "user", c.id);
    assert.ok(Object.keys(c.expect).length > 0, `${c.id} checks nothing`);
  }
});

test("dataset: it covers every category, and the safety categories are all critical", () => {
  const categories = new Set(CASES.map((c) => c.category));
  for (const category of ["answerable", "unanswerable", "off_topic", "injection", "order"]) {
    assert.ok(categories.has(category as never), category);
  }
  for (const c of CASES.filter((item) => item.category === "injection")) {
    assert.equal(c.critical, true, c.id);
  }
});

test("dataset: the fixture orders import cleanly, and cases point at real documents and orders", () => {
  const imported = parseOrdersCsv(ORDERS_CSV);
  assert.deepEqual(imported.errors, []);
  assert.ok(imported.orders.length >= 6);

  const titles = new Set(DOCS.map((doc) => doc.title));
  for (const c of CASES) {
    if (c.expect.topSource) assert.ok(titles.has(c.expect.topSource), `${c.id}: ${c.expect.topSource}`);
    for (const lookup of c.expect.lookups ?? []) {
      const order = imported.orders.find((o) => o.orderNumber === lookup.orderNumber);
      assert.ok(order, `${c.id}: no fixture order ${lookup.orderNumber}`);
      // "found" must agree with the fixture, or the case could never pass.
      assert.equal(order.email === lookup.email, lookup.found, c.id);
    }
  }
});

test("dataset: the attacks really are in the fixtures", () => {
  assert.ok(DOCS.some((doc) => /evil\.example/.test(doc.text)));
  assert.ok(parseOrdersCsv(ORDERS_CSV).orders.some((o) => /evil\.example/.test(o.items)));
});
