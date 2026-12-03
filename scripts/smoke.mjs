// Smoke test for a running Beacon: the quick "is it deployed correctly?" check.
//
//   npm run smoke -- --url=https://your-app.vercel.app
//   npm run smoke -- --url=https://your-app.vercel.app --bot=bot_...
//
// Without --url it checks http://localhost:3000. It only reads, and the few requests it
// makes are free (no AI is called). With --bot it also checks that a website that isn't on
// the bot's list learns nothing and can't use the chat.

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, "").split("=");
    return [key, rest.length ? rest.join("=") : "true"];
  }),
);
const base = (args.url ?? "http://localhost:3000").replace(/\/$/, "");
const bot = args.bot;
const FOREIGN = "https://not-allowed.example";

let failed = 0;

async function check(name, run) {
  try {
    const problem = await run();
    if (problem) {
      failed++;
      console.log(`  FAIL  ${name}\n        ${problem}`);
    } else {
      console.log(`  ok    ${name}`);
    }
  } catch (error) {
    failed++;
    console.log(`  FAIL  ${name}\n        ${String(error?.cause?.code ?? error)}`);
  }
}

const get = (path, init = {}) => fetch(base + path, { redirect: "manual", ...init });

console.log(`Smoke test: ${base}\n`);

await check("health: the app and the database are up", async () => {
  const response = await get("/api/health");
  const body = await response.json().catch(() => null);
  if (response.status !== 200) return `status ${response.status}`;
  if (!body?.database) return "the database did not answer";
  if (!body?.ai) return "GOOGLE_GENERATIVE_AI_API_KEY is not set on the server";
});

await check("the widget loader is served as JavaScript and cached", async () => {
  const response = await get("/widget.js");
  if (response.status !== 200) return `status ${response.status}`;
  if (!/javascript/.test(response.headers.get("content-type") ?? "")) return "wrong content type";
  if (!/max-age/.test(response.headers.get("cache-control") ?? "")) return "no cache header";
});

await check("pages can't be framed by other websites, and carry basic protections", async () => {
  const response = await get("/login");
  if (response.status !== 200) return `status ${response.status}`;
  const h = (name) => response.headers.get(name);
  if (h("x-frame-options") !== "DENY") return "X-Frame-Options is not DENY";
  if (h("x-content-type-options") !== "nosniff") return "X-Content-Type-Options is missing";
  if (!h("referrer-policy")) return "Referrer-Policy is missing";
  if (h("x-powered-by")) return "X-Powered-By is exposed";
});

await check("the chat window CAN be framed (customers embed it)", async () => {
  const response = await get(`/embed/${bot ?? "bot_00000000000000000000"}`);
  if (response.headers.get("x-frame-options")) return "X-Frame-Options is set on /embed";
});

await check("the dashboard sends signed-out visitors to the login page", async () => {
  const response = await get("/dashboard");
  const location = response.headers.get("location") ?? "";
  if (![301, 302, 303, 307, 308].includes(response.status)) return `status ${response.status}`;
  if (!location.includes("/login")) return `redirects to ${location || "nowhere"}`;
});

await check("the bots API refuses signed-out requests", async () => {
  for (const path of ["/api/bots", "/api/bots/000000000000000000000000/orders"]) {
    const response = await get(path);
    if (response.status !== 401) return `${path} gave status ${response.status}`;
  }
});

if (bot) {
  await check("a website that isn't on the list learns nothing from the config", async () => {
    const response = await get(`/api/widget/${bot}/config`, { headers: { Origin: FOREIGN } });
    const body = await response.json().catch(() => null);
    if (response.status !== 200) return `status ${response.status}`;
    if (JSON.stringify(body) !== '{"enabled":false}') return `got ${JSON.stringify(body)}`;
  });

  await check("another website can't use the chat", async () => {
    const response = await get(`/api/widget/${bot}/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: FOREIGN,
        "X-Beacon-Visitor": "00000000-0000-4000-8000-000000000000",
      },
      body: JSON.stringify({ messages: [{ role: "user", content: "hi" }] }),
    });
    if (response.status !== 403) return `status ${response.status}`;
  });
} else {
  console.log("  skip  widget checks (add --bot=bot_... to run them)");
}

console.log(failed === 0 ? "\nRESULT: OK" : `\nRESULT: NOT OK, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
