# Phase 5 checklist

Do these in order. Tell me which step fails and what you see, and I'll fix it.

You need a bot that already works on your `test.html` page from Phase 4 (see the Install tab), with `localhost` in Allowed websites and at least one Ready source (the shipping policy text from Phase 3 is perfect).

## Set up

1. No new packages. Restart `npm run dev`.
2. Open the bot. The tabs are now Settings, Knowledge, Playground, Install, **Conversations** and **Leads**, and none says "Soon".

## Test: conversations

1. **Make some traffic.** On `http://localhost:5000/test.html` (private window, so it is a fresh visitor), ask:
   - "How long does delivery to Lahore take?" (it can answer this)
   - "Do you sell gift cards?" (it should not know)
   - "Do you sell gift cards?" a second time, typed as "do you sell GIFT cards"
   - "What's the capital of France?"
2. **The Conversations tab.** It shows a "Last 30 days" row: 1 conversation, some questions answered, some "Couldn't answer", and 0 emails left.
3. **Questions the bot couldn't answer.** "Do you sell gift cards?" is listed once with "Asked 2 times" and the time of the last one, even though you typed it with different capitals. Note: a question only appears here when nothing in your knowledge matched at all. If the bot found related text and still said it couldn't help, the conversation shows it but this list doesn't.
4. **The conversation list.** One line for your private-window visitor: the first question, "Visitor 3f2b8c1e" (the first characters of an id), the message count, the time in your own time zone, and a red "N unanswered" tag.
5. **Open it.** You see every message, answers with source chips and a "Sources:" line, and "Couldn't answer" tags on the ones it didn't know.
6. **Your Playground chat is not here.** Ask something in the Playground. It does not appear in the Conversations tab or change the numbers.
7. **Delete a conversation.** Press Delete conversation and confirm. You return to the list and it is gone, and the numbers drop. Reload the test page's chat: it is empty (the visitor's history was deleted too).
8. **Another account.** Sign in as a different account and open the address of one of your conversations (`/dashboard/bots/<id>/conversations/<conversation id>`). You must see "This page doesn't exist".

## Test: leads

9. **Off by default.** Open the Leads tab. The box "Ask visitors for their email…" is unchecked. On the test page, start over, ask "Do you sell gift cards?": the bot says it couldn't find it, and **no email form appears**.
10. **Turn it on.** Check the box. Reload the test page and ask "Do you sell gift cards?" again. Under the answer a card says "Want a person to follow up?" with email and optional name fields.
11. **A bad email.** Type `not-an-email` and press Send: the browser or the card refuses it. Type a real-looking one, such as `ana@example.com`, a name, and press Send. You see "Thank you. The team will get your message…".
12. **It is remembered.** Ask another unknown question. The email card does not appear again (this visitor already left one).
13. **The Leads tab.** The email appears with the name, "Asked: Do you sell gift cards?" and the time. The "Emails left" number on Conversations now says 1.
14. **Export.** Press Export as CSV. A file named `beacon-leads-<bot name>.csv` downloads and opens in Excel or Google Sheets with Date, Email, Name and Question columns.
15. **Spreadsheet formulas are neutralized (optional).** Leave a lead whose name is `=1+1`. In the exported file it shows as text starting with an apostrophe, not the number 2.
16. **Delete a lead.** Press the bin and confirm. It disappears and stays gone after a refresh.
17. **The spam trap (optional).** In the chat window's browser console (choose the iframe), run:
    `fetch("/api/widget/<your bot ID>/lead", {method:"POST", headers:{"Content-Type":"application/json","X-Beacon-Visitor":crypto.randomUUID()}, body:JSON.stringify({email:"bot@example.com", website:"http://spam"})}).then(r=>r.json()).then(console.log)`
    It prints `{ok: true}`, but the Leads tab shows nothing new.
18. **The limit (optional).** From the same visitor, send 4 emails in one day (clear the `beacon_lead_<bot id>` item in the iframe's local storage between attempts). The 4th says "You've sent a few messages already. Please try again later."
19. **Turn it off again.** Uncheck the box and reload the test page. The email card is gone, but emails you already collected stay in the Leads tab.
20. **Delete a bot.** Delete a bot that has conversations and leads. In Atlas, its records are gone from `chats` and `leads` (and `sources` and `chunks`).

## Code checks

1. `npm test` passes. It now also checks finding and grouping unanswered questions, email checking and the CSV file.
2. `npm run lint` shows no errors.
3. `npm run build` finishes without errors.

When all of this works, say "Phase 5 done" and I'll build Phase 6: the order-lookup tool (tool calling), prompt-injection tests and a small answer-quality test set.
