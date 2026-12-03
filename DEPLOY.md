# Deploying Beacon to Vercel

About 20 minutes the first time. Do the steps in order.

## Before you start

- [ ] `npm test`, `npm run lint` and `npm run build` all pass on your computer.
- [ ] `git status` does **not** list `.env.local` (it is ignored). Never commit it.
- [ ] You have: a GitHub account, a Vercel account, the MongoDB Atlas cluster, and the Google AI
      Studio key.

## 1. Put the code on GitHub

```
git add -A
git commit -m "Beacon: phases 1 to 7"
git branch -M main
git remote add origin https://github.com/YOUR-NAME/beacon.git
git push -u origin main
```

(If the remote already exists, only `git push`.) A public repo is fine: nothing secret is in it.

## 2. Create the Vercel project

1. In Vercel: **Add New > Project**, pick the repo. The framework is detected as Next.js.
2. Before pressing Deploy, open **Environment Variables** and add these (Production):

| Name | Value |
| --- | --- |
| `MONGODB_URI` | the Atlas connection string |
| `MONGODB_DB` | `beacon` |
| `BETTER_AUTH_SECRET` | a **new** value for production: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `BETTER_AUTH_URL` | your final address, like `https://beacon-yourname.vercel.app` (see step 3) |
| `GOOGLE_GENERATIVE_AI_API_KEY` | the AI Studio key |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | only if you want Google sign-in |

3. Deploy. The first build will work, but sign-in won't until step 3 is done.

## 3. Set the real address

The address Vercel gives you (Project > Domains) is what `BETTER_AUTH_URL` must be, with
`https://` and no trailing slash. If you chose a different name than the one you guessed in
step 2, change the variable and **redeploy** (Deployments > the latest > Redeploy). Variables
only apply to new deployments.

## 4. Let Vercel reach MongoDB

Atlas > **Network Access** > Add IP address > **Allow access from anywhere** (`0.0.0.0/0`).
Vercel's addresses change, so a fixed list doesn't work on the free setup. This is why the
database password must be long and random, and why the user should only have access to the
`beacon` database (Atlas > Database Access > edit the user > restrict to that database).

## 5. Google sign-in (skip if you only use email)

In Google Cloud Console > Credentials > your OAuth client, add:

- Authorized JavaScript origin: `https://YOUR-ADDRESS`
- Authorized redirect URI: `https://YOUR-ADDRESS/api/auth/callback/google`

Keep the localhost entries, so local development keeps working.

## 6. Settings worth checking

- **Function region** (Project > Settings > Functions): pick the region closest to your Atlas
  cluster. A database in another continent adds tens of milliseconds to every query.
- **Function duration:** the chat routes allow up to 120 seconds (`maxDuration = 120`). If your
  plan caps it lower, Vercel will say so at build or run time. Lower the number in
  `app/api/widget/[publicId]/chat/route.ts` and `app/api/bots/[id]/chat/route.ts` to what the plan
  allows. The answer itself has its own, shorter timeout (`CHAT_TOTAL_TIMEOUT_MS`).
- **Preview deployments** use different addresses, so sign-in will fail on them. Test on the
  production address.

## 7. Check the deployment

```
npm run smoke -- --url=https://YOUR-ADDRESS
```

All lines should say `ok`. Then create an account on the site, make a bot, add a source on the
Knowledge tab, and add your own address (without `https://`) to the bot's allowed websites.
Run the smoke test again with `--bot=bot_...` (the public id on the Install tab) to check that
another website is refused.

Then try the real thing:

- [ ] Open `https://YOUR-ADDRESS/demo.html?bot=bot_...`. The bubble appears and answers.
- [ ] Ask a question the documents answer (with a source), one they don't, and an order question
      if you imported orders.
- [ ] Open the Conversations tab. The chat is there.

## 8. Be kind to your free tiers

A gentle load test of the cheap routes is fine:

```
npm run load -- --url=https://YOUR-ADDRESS --mode=health --requests=100 --concurrency=10
```

Do **not** load test `--mode=chat` against production with large numbers: it spends AI quota
and your own limits will (correctly) answer 429. Do that on your computer with a small number.

## If something goes wrong

| Symptom | Likely cause |
| --- | --- |
| Can't sign in, or redirected to localhost | `BETTER_AUTH_URL` is wrong or you didn't redeploy after changing it |
| Google sign-in error `redirect_uri_mismatch` | the redirect URI in step 5 doesn't match exactly |
| `/api/health` says `database: false` | Atlas Network Access (step 4) or a wrong `MONGODB_URI` |
| `/api/health` says `ai: false` | `GOOGLE_GENERATIVE_AI_API_KEY` is missing in Production |
| Chat answers "isn't available right now" | the AI key is missing, or the bot has no Ready source |
| The bubble doesn't appear on a page | that page's host isn't in the bot's allowed websites |

To undo a bad release: Vercel > Deployments > an earlier good one > **Instant Rollback**.
If a key was ever pasted somewhere public, rotate it (new key, update Vercel, redeploy).
