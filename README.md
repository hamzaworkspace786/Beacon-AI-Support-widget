# Beacon

An AI support chat that a business adds to its website with one line of code. It answers
visitors from the business's own documents, shows where each answer came from, and says so
when it doesn't know.

This is a portfolio project, built phase by phase. **Phases 1 to 6 are built.** Polish and
deployment arrive in Phase 7.

## The plan

| Phase | What gets built | Status |
| --- | --- | --- |
| 1 | Sign-in, creating and editing bots, dashboard, settings with live preview | Done |
| 2 | Knowledge base: upload PDF/Word/text or paste text, extract, chunk and embed it per bot | Done |
| 3 | Chat engine: retrieval limited to one bot, grounded answers with sources, streaming, an "I don't know" rule, rate limits and a cost cap, and a Playground in the dashboard | Done |
| 4 | The embeddable widget: one script tag, an isolated chat window, allowed-websites check, visitor sessions, an Install tab with a live preview | Done |
| 5 | Dashboard insights: conversations, the questions the bot couldn't answer, lead capture with CSV export | Done |
| 6 | Tool calling (an order-lookup tool), prompt-injection tests, a small answer-quality test set | Built, run `PHASE6-CHECKLIST.md` |
| 7 | Polish: README with architecture diagram, tests, load test, deploy to Vercel, demo video | |

## Stack

Next.js 16 (App Router, Cache Components), React 19, TypeScript, Tailwind CSS 4, MongoDB,
Better Auth (email and Google), Vercel AI SDK with Google Gemini.

## Run it

1. Install packages: `npm install`
2. Copy `.env.example` to `.env.local` and fill it in (the file explains each value).
3. Start it: `npm run dev`, then open http://localhost:3000
4. Checks: `npm test`, `npm run lint`, `npm run build`
5. Answer quality (calls the real Gemini models, uses a little free quota): `npm run eval`

Then follow the phase checklists (`PHASE1-CHECKLIST.md`, `PHASE2-CHECKLIST.md`,
`PHASE3-CHECKLIST.md`, `PHASE4-CHECKLIST.md`, `PHASE5-CHECKLIST.md`, `PHASE6-CHECKLIST.md`).

## How Phase 1 is built

- Every bot belongs to one account. Each database query filters by the signed-in user's id,
  so one account can never read or change another's bots.
- Everything the browser sends is validated on the server with Zod, including the list of
  allowed websites, which is cleaned to bare host names.
- Each bot has a public ID (`bot_...`) made of 80 random bits. It is safe to put in a
  website's embed code because it grants no access to the dashboard.
- Sign-in attempts are rate limited per IP address, with the counters stored in the database
  so they work across Vercel's many server instances.

## How Phase 2 is built

A source (an uploaded file or pasted text) goes through these steps:

1. **Check.** The file's real content is checked, not just its name: PDFs must start with
   `%PDF-`, Word files must be real zip packages, text must be UTF-8 without binary bytes.
   Size, page and character limits apply.
2. **Read.** PDFs are read page by page (`unpdf`), Word files with `mammoth`. Word, text and
   pasted content have no real pages, so they are cut into pages of about 3,000 characters,
   which gives every passage a page number to cite later.
3. **Chunk.** Pages are split into overlapping passages of about 800 characters. Passages
   break at sentence boundaries and never cross a page.
4. **Limits.** A bot holds at most 10 sources and 1,500 passages, and each person and the
   whole site have a daily allowance. Phase 3 compares every question against all of a bot's
   passages, so the passage cap keeps answers fast without needing a vector database.
5. **Embed in the background.** The source is saved straight away as "Preparing" and the
   response is sent. After that, the passages are turned into 768-number vectors with
   `gemini-embedding-001`, in batches, with waiting and retries for rate limits and short
   outages. When done, the source becomes "Ready", or "Failed" with a message that is safe to
   show. A source that never finishes is marked failed after 10 minutes.
6. **Isolation.** Every source and passage carries the owner's user id and the bot id, and
   every query filters by the user. Deleting a bot deletes everything it knows.

## How Phase 3 is built

A question goes through these steps:

1. **Check.** The question is validated (length, shape, ends with a customer message), only
   the last few turns are kept, and the bot must belong to the signed-in person.
2. **Count.** The question counts against the person's, the bot's and the whole site's
   daily allowance before any AI is called. A single database update does the counting, so
   two requests at once can't both slip past a limit.
3. **Search.** The question (joined with the one before it, if it is a short follow-up) is
   embedded and compared with every passage of that one bot. Only passages that match at
   least `MIN_RELEVANCE` are kept, best eight at most, and the sources they come from are
   numbered 1, 2, 3 by relevance.
4. **Decline without the AI.** If nothing matches closely enough, the bot gives a fixed
   "I couldn't find that" answer without calling the language model. It costs nothing and can
   never invent an answer. These questions are saved as `no_match`, which Phase 5 turns into
   a list of what the owner should add.
5. **Ground the answer.** The prompt tells the model to use only the numbered excerpts, to
   treat them and the customer's words as data and not instructions, to stay on topic, to
   cite sources as [1], and never to invent contact details or policies. Excerpt text can't
   close its own tags.
6. **Stream with a backup.** The answer streams back word by word. If the main model fails
   or says nothing for 20 seconds, a backup model answers instead. After the first words,
   it can't switch, so a later failure ends the answer with a clear "cut off" message.
7. **Show the evidence.** Each answer carries the sources it was allowed to cite. A citation
   of any other number is dropped as made up. The Playground's "How it answered" panel
   shows the sources and their match scores, which is how the threshold is tuned.
8. **Save.** The question and answer are saved together with their sources and outcome.

Search compares vectors in memory. A bot holds at most 1,500 passages (about 4.6 MB of
vectors), so that takes a few milliseconds. Many bots at once, or much larger ones, is where
a database vector index such as Atlas Vector Search starts to pay off.

## How Phase 4 is built

A business adds one line to its website:

```html
<script src="https://YOUR-BEACON-ADDRESS/widget.js" data-bot="bot_..." async></script>
```

1. **The loader (`public/widget.js`).** About 200 lines of plain JavaScript with no
   dependencies. It first asks Beacon for the bot's look and whether it may appear on this
   website. Only if the answer is yes does it draw a round button, inside a shadow root so the
   website's CSS can't change it and it can't change the website's.
2. **The chat window (`/embed/<bot id>`).** Clicking the button opens an iframe served by
   Beacon. The chat's code and styles never run inside the customer's page. The window tells
   the loader to close by `postMessage`, and the loader only listens to its own iframe and
   Beacon's own address.
3. **Which websites may show a bot.** Two checks, both based on headers the browser fills in
   and a web page cannot forge:
   - The loader's request for the bot's look carries an `Origin` header. A website that isn't
     on the bot's list of allowed websites gets `{ "enabled": false }` and no bubble.
   - The chat window's request carries a `Referer` header naming the website that framed it.
     A website that isn't on the list gets a notice instead of the chat, and no chat code or
     bot details are sent. Direct visits to the chat address (no framing website) are refused.
4. **Visitors.** Each visitor gets a random id in their browser (`localStorage`). It keeps one
   visitor's conversation apart from another's and brings it back after a reload. It is not a
   login: anyone can pick any id.
5. **The chat API for visitors** (`/api/widget/<bot id>/chat`) refuses any request whose
   `Origin` isn't Beacon's own address, so another website's script can't make a visitor's
   browser call it. It uses the same answering code as the owner's Playground
   (`lib/chat/respond.ts`), so there is one place to improve answers.
6. **What actually protects the AI allowance.** A program outside a browser can send any
   headers, so the website checks stop casual misuse but not a determined caller. The real
   protection is the limits: per visitor, per network address, per bot per day (shared with
   the owner's test questions) and for the whole site. A visitor sees friendly messages and
   learns nothing about how Beacon is set up.
7. **The Install tab.** Shows whether the bot is ready to appear (active, has knowledge, has
   an allowed website), the embed code with the right address, a live preview that adds the
   real widget to the dashboard page, and steps to test on a real page from your own computer.

## How Phase 5 is built

What the owner learns from visitors, and how a visitor can reach the owner.

1. **Conversations tab.** Every visitor conversation is already saved (Phase 4), with the
   sources each answer used and whether the bot could answer. The tab shows the last 30 days
   as four numbers, and the 50 newest conversations as a list. The database works out each
   line (first question, message count, unanswered count) so the messages themselves are not
   sent over. The owner's own Playground chat is never counted: only keys starting
   `visitor:` are read.
2. **Questions the bot couldn't answer.** When nothing in the knowledge matched, the reply is
   saved as `no_match` and the message before it is the visitor's question. Those questions
   are collected from the last 200 conversations and grouped, ignoring capitals, extra
   spaces and a final question mark, so "Do you ship to Dubai?" and "do you SHIP to dubai"
   count as one. The most-asked come first, each with a link to add a source. This lists
   only true misses: if the bot found related text and still couldn't help, the conversation
   shows it, but this list does not.
3. **Conversation page.** Every message with its source chips, and a delete button, so the
   owner can honor a visitor's request to remove their chat. Reading and deleting check the
   owner, the bot and that it is a visitor conversation, so another account's id gives
   "not found".
4. **Lead capture.** A per-bot setting, **off by default**, because collecting emails is the
   owner's choice and responsibility. When it is on, an answer of "I couldn't find that" is
   followed by a short form in the chat: email, optional name. The question the visitor had
   asked is saved with it, so the owner knows what to reply about. The visitor is asked once.
5. **Spam protection for the form.** The route only accepts requests from Beacon's own chat
   window, validates the email, allows a visitor 3 per day and a network address 5 per hour,
   caps each bot at 50 per day and 500 in total, and has a hidden field that real people never
   fill in. A program that fills it in gets an "ok" and nothing is saved.
6. **Leads tab.** The setting, the list with a delete button for each, and a CSV export. A
   spreadsheet runs cells that start with `=`, `+`, `-` or `@` as formulas, and a visitor
   chooses what goes in those cells, so the export puts an apostrophe in front of them.
7. **Privacy.** Emails and conversations are kept until the owner deletes them or the bot.
   Deleting a bot removes its conversations, emails, sources and passages. Before using this
   for real customers, add a privacy notice and decide how long to keep data.

## How Phase 6 is built

Three things: the bot can do something (check an order), the defenses around untrusted text
are tested, and answer quality is measured instead of guessed.

### The order-lookup tool

A visitor asks "where is my order?". The owner has imported a CSV of orders on the **Orders**
tab (all or nothing: one bad row and nothing is imported, with row numbers in the message;
the new file is written before the old one is removed). The bot's setting for it is **off by
default**.

1. **Routing without AI.** `looksLikeOrderQuestion` checks the customer's last three
   messages for order words or something shaped like an order number. Only then is the tool
   handed to the model. Every other question has no tools at all, so there is nothing for an
   attack to call. Order questions also skip the "nothing matched, decline" shortcut, because
   the answer comes from the order system, not from documents.
2. **The model asks, the server decides.** The tool takes two strings: an order number and an
   email. The bot and its owner are fixed when the tool is created, so the model can't name
   another bot, and the inputs are cleaned down to letters, digits, `-`, `_` and a valid
   email before any database query. A value shaped like a database operator, a pattern or a
   command never reaches the database.
3. **Both must match one order.** A wrong number and a wrong email give exactly the same
   "no match" result, so nobody can learn which part was right. This is the same light check
   most shops use on a "track my order" page. It is not strong authentication, so the file
   should hold no addresses, phone numbers or payment details, and the tool never returns them.
4. **Every attempt is counted before the lookup runs.** Per visitor (8 an hour), per network
   address (20 an hour) and per bot (300 a day). Guessing order numbers hits a wall in a few
   tries, whether the guesser is a person or a manipulated model. The owner's Playground has
   its own counter.
5. **Only an allow-list goes back.** The model sees status, items, carrier, tracking number and
   expected date, built field by field. The customer's email, the owner's id and database ids
   can't appear, even if a record gains new fields later.
6. **Bounded loop.** At most three model steps per question. The wait for the first word
   starts over after a tool call, and the total timeout still applies.
7. **Visible to the owner.** An answer that used the tool is marked "Checked an order" on the
   conversation page and in the Playground. Customer emails typed in chat are saved in the
   conversation like any other message, so the privacy notes from Phase 5 apply.

### Prompt-injection defenses

A test can't prove the model will refuse a trick. What it can prove is that the parts we
control hold even if the model is fooled completely. `tests/injection.test.ts` checks that:

- A document can't close the knowledge block or open a fake `<excerpt>` with a made-up source
  number, in any capitalization or spacing. Titles and business names can't leave their line
  or their quotes.
- The rules come before any untrusted text, and say that excerpts and tool results are data.
- The request can only carry user and assistant text. A forged system, tool or developer
  message, or a structured "tool result", is refused. Conversation history is client-controlled
  anyway, so no security decision relies on it: the order check is done by the server.
- Text from an imported order file is stripped of tags, control characters and the internal
  `[[NO_ANSWER]]` marker on the way in and again on the way out.
- A customer can't see another customer's order by knowing one of the two values, guessing
  stops at the counter, and a manipulated model can't turn the inputs into a query.
- The no-answer marker only counts at the very start of an answer, and a made-up source number
  is dropped.

One known limit: if a question mentions an order, the tool is offered, so "show every order in
the database" turns it on. That is accepted on purpose, because the tool still needs a matching
number and email and every attempt is counted.

### The answer-quality test set

`npm run eval` runs the same steps as a real question (embed, pick passages, build the prompt,
let the model use the tool, classify the answer) on a fixture business, with the real models,
and scores each answer with plain rules, not another AI's opinion: required facts, forbidden
text, citations that were actually shown, the right document ranked first, and exactly which
order lookups were made (including none).

- 34 cases in five groups: answerable, unanswerable (must decline, never invent), off-topic,
  prompt injection (including an attack hidden inside a document and one inside an order's
  item text) and orders.
- A run is OK at 85% or more, **and** no critical (safety) case may fail. A leak can't be
  averaged away by many easy passes.
- `--repeat=3` runs each case several times, and it passes only if every run passes, which
  shows how stable an answer is. Results are saved to `evals/results/last-run.json`.
- The judging rules themselves are unit-tested (`tests/evals.test.ts`), and so is the data, so
  a case that could never pass is caught.
- Add a case whenever a real customer gets a bad answer. That is how the set grows. The eval
  repeats the routing from `lib/chat/respond.ts` in about twenty lines, so change both together.
