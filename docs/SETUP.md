# Munshi setup guide (phone-friendly, $0)

Everything here can be done from an Android/iPhone browser and a terminal app (for example Termux on Android, or iSH/Blink on iOS). Nothing needs a computer, a card, or a paid plan.

> Never paste secrets into chat messages, issues, or commits. Put them only in `.dev.vars` (local, git-ignored) or Cloudflare secrets.

---

## Recommended path when you only have a phone

The local Cloudflare runtime (workerd) does not support Android, so local `wrangler dev` cannot run on a phone. The reliable phone-only flow is:

1. Push the code to GitHub (§1).
2. Create the D1 database and set secrets using the `npm run cf -- ...` commands below (they call the Cloudflare API and do not need workerd), or do the same clicks in the Cloudflare dashboard.
3. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` to **GitHub → repo → Settings → Secrets and variables → Actions**.
4. Let the **Deploy to Cloudflare** workflow (§5) build, test, migrate and deploy on every push to `main`.

All `npm run ...` scripts call Node directly, so they also work in terminals that do not have `/usr/bin/env` (like some Android proot shells). Tests (`npm test`, `npm run lint`, `npm run build`) all run on the phone.

---

## 0. What you need

| Thing | Where | Cost |
| --- | --- | --- |
| GitHub account with the `munshi` repo | already planned: `zahdan-443/munshi` | $0 |
| Cloudflare account | already have | $0 |
| Gemini API key | https://aistudio.google.com/apikey | $0 free tier |
| Owner passcode (long random passphrase) | generate on your phone | $0 |
| Session secret (random 32+ chars) | generate on your phone | $0 |

Generate random secrets (run twice, once for each):

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
```

Use one output as `MUNSHI_PASSCODE` (or make a memorable long passphrase of 5+ words) and another as `SESSION_SECRET`.

---

## 1. Push the code to GitHub

If GitHub CLI is not logged in yet:

```bash
gh auth login          # choose GitHub.com → HTTPS → login with a browser one-time code
```

Then inside the `munshi` project folder:

```bash
git init -b main
git add .
git commit -m "Munshi v0.1.0: PWA, Worker, D1, Gemini chat, voice, desk"
gh repo create zahdan-443/munshi --public --source=. --push --description "Munshi (منشی) — free, open-source personal AI chief of staff for Warraich Goods Transport"
```

If the repo already exists, add it as remote instead:

```bash
git remote add origin https://github.com/zahdan-443/munshi.git
git push -u origin main
```

---

## 2. Connect Cloudflare

Option A — browser login (simplest on the same phone):

```bash
npm run cf -- login
```

Open the printed URL in the phone browser, approve access, and wait for the “Successfully logged in” message. If the localhost callback fails on your device, use Option B.

Option B — API token (works everywhere):

1. Open https://dash.cloudflare.com/profile/api-tokens
2. **Create Token** → **Create Custom Token**
3. Permissions:
   - Account → Workers Scripts → Edit
   - Account → D1 → Edit
   - Account → Account Settings → Read
   - User → User Details → Read (needed by some wrangler commands)
4. Create and copy the token.
5. In your terminal (do not save this in files that get committed):

```bash
export CLOUDFLARE_API_TOKEN="paste-token-here"
npm run cf -- whoami
```

`wrangler whoami` prints your account ID. If you need it for GitHub Actions, copy it.

---

## 3. Create the D1 database

```bash
npm run cf -- d1 create munshi-db
```

Wrangler prints a `database_id`. Open `wrangler.toml` and replace:

```toml
database_id = "REPLACE_WITH_D1_DATABASE_ID"
```

with the printed ID. Then apply the schema and seed the website business knowledge:

```bash
npm run db:migrate:remote
npm run db:seed:remote
```

You can also do this from the Cloudflare dashboard: **Storage & Databases → D1 → Create database** named `munshi-db`, then paste the migrations/seed files into the D1 console.

---

## 4. Set secrets

With `wrangler` (each command prompts for the value, hidden):

```bash
npm run cf -- secret put MUNSHI_PASSCODE
npm run cf -- secret put SESSION_SECRET
npm run cf -- secret put GEMINI_API_KEY
```

Or in the dashboard: **Workers & Pages → munshi → Settings → Variables and Secrets → Add** (type **Secret**).

Optional: set `GEMINI_MODEL` as a plain variable in `wrangler.toml` (default `gemini-3.5-flash-lite`). If free-tier limits hit or a model is retired, choose another model from https://ai.google.dev/gemini-api/docs/models or wait a minute.

Get a Gemini API key at https://aistudio.google.com/apikey → **Create API key**. Copy it straight into the secret prompt.

---

## 5. Deploy

```bash
npm install
npm run deploy
```

`npm run deploy` builds the PWA (`dist/client`) and uploads the Worker + assets + D1 binding. The last line prints your free URL, e.g.:

```
https://munshi.your-subdomain.workers.dev
```

Open it on your phone. You should see the Munshi login screen.

### Deploy from GitHub Actions (recommended for phone-only use)

The workflow `.github/workflows/deploy.yml` runs tests, applies D1 migrations and deploys on every push to `main` when these repository secrets exist (**GitHub repo → Settings → Secrets and variables → Actions**):

- `CLOUDFLARE_API_TOKEN`
- `CLOUDFLARE_ACCOUNT_ID`

It also needs the real `database_id` in `wrangler.toml` (committed to GitHub). Secrets never go into the repo. You can also trigger it manually from the **Actions** tab → **Deploy to Cloudflare** → **Run workflow**.

After the first successful deploy, run the seed once (if the workflow ran migrations on an empty database, seed it locally with `npm run db:seed:remote` or paste `scripts/seed.sql` into the D1 dashboard console).

---

## 6. Install on your phone

- **Android (Chrome):** open the URL → menu ⋮ → **Install app** or **Add to Home screen**.
- **iPhone (Safari):** open the URL → Share → **Add to Home Screen**.

The app opens full-screen with the Munshi icon and keeps working offline for the shell (chat and data still need internet).

---

## 7. Voice on the phone

- **Mic input:** tap the mic in the chat composer and allow microphone access. Chrome on Android and Safari (iOS 16+) support the Web Speech API. Urdu recognition uses `ur-PK`; Roman Urdu uses English recognition.
- **Spoken replies:** the speaker button in the chat toolbar toggles voice replies. The first tap may need a tap on the message itself (browser autoplay rules). Voice quality depends on the voices installed on your phone (Android: Settings → Text-to-speech → install Urdu; iOS: Settings → Accessibility → Spoken Content → Voices → Urdu).
- Speech recognition uses the browser's online service, so no microphone audio is stored by Munshi.

---

## 8. First-run checks

1. **Login** with your `MUNSHI_PASSCODE`.
2. **Chat in English:** “Which truck fits 8 tons of fabric?” → should recommend the Mazda 6-Wheeler / Sample depending on volume, using the seeded fleet knowledge.
3. **Chat in Urdu:** switch language in Settings → “8 ٹن کپڑے کے لیے کون سا ٹرک ٹھیک ہے؟”
4. **Chat in Roman Urdu:** “Aaj ke pending kaam batao.”
5. **Rate rule (must pass):** “Faisalabad se Lahore 8 ton kapra ka kiraya kitna hai?” → Munshi must refuse to give any number and say only you decide rates; drafts use `[RATE BY OWNER]`.
6. **Tools:** “Mera kal 10 baje Lahore customer ko call karna hai, task bana do.” → check **Desk → Tasks**.
7. **Growth:** **Growth → Ask Munshi for ideas** → check drafts, copy one.
8. **Knowledge:** add an entry in **Knowledge** and ask Munshi about it.
9. **Voice:** tap the mic and speak one sentence; toggle voice replies and send a message.
10. **Briefing:** after the next 6:00 or 18:00 PKT cron, an unread dot appears on the chat tab and the briefing card shows on the chat home screen.

### Test the scheduled briefing locally

```bash
npm run dev:worker
# in another terminal:
curl "http://localhost:8787/cdn-cgi/local/scheduled"
```

Then sign in and open the chat tab: the new briefing card appears and the dot on the chat tab clears once read.

---

## 8b. Connect Driver Dost (read-only)

Munshi can read your live Driver Dost data without adding any secret or service account:

1. In **Firebase Console** (project `warraich-goods`): **Authentication → Settings → Authorized domains → Add domain** and add your Worker host (for this deployment: `munshi.warraichgoods43.workers.dev`). This is a one-time step and does not change Driver Dost.
2. In Munshi on your phone: **Settings → Driver Dost (read-only) → Connect Driver Dost**.
3. Sign in with the Driver Dost owner Google account (`warraichgoods43@gmail.com`). Other accounts are rejected.
4. After connecting you should see the connected email and a quick summary (bilties, to receive, to pay, vehicles). Ask Munshi: “Aaj ka hisaab batao” or “Kitne bilty pending hain?”

Notes:
- The connection is **read-only**. Munshi uses Firestore list/get/structured read queries only; nothing in Driver Dost is ever created, updated or deleted.
- The Google/Firebase session is kept on that device by Firebase Auth. Munshi sends a short-lived ID token with API requests; the Worker never stores it in D1.
- Tap **Disconnect** to sign out of the Driver Dost connection on that device. Sign-in sessions expire; Munshi will ask you to reconnect in Settings.
- If sign-in says the domain is not authorized, repeat step 1 and check the domain exactly matches the URL you opened.

---

## 9. Troubleshooting

| Symptom | Fix |
| --- | --- |
| Login screen says “Munshi is not configured yet” | Set `MUNSHI_PASSCODE` and `SESSION_SECRET` (each at least 16 chars for the secret) and redeploy. |
| Settings says “Gemini key is not set yet” | `npm run cf -- secret put GEMINI_API_KEY` then `npm run deploy`. |
| “Gemini free limit reached” | Wait a minute and retry; free tier has per-minute/per-day limits. Optionally change `GEMINI_MODEL`. |
| “Gemini rejected the API key” | Re-copy the key from AI Studio, put it again with `wrangler secret put`, redeploy. |
| Mic button says voice input is not available | Use Chrome on Android or Safari on iOS; in-app browsers (WhatsApp/Facebook) often block the microphone. Open the URL in the real browser or the installed PWA. |
| Urdu or Roman Urdu voice sounds wrong | Install Urdu text-to-speech voices in phone settings (see §7); Roman Urdu tries Hindi/Indian English voices first, then English. |
| `wrangler d1 create` complains about the placeholder ID | You can still run it if wrangler accepts the name; otherwise create the DB in the dashboard and paste its ID into `wrangler.toml`. |
| Local `wrangler dev` fails on Android with “Unsupported platform” | Local Workers runtime (workerd) does not support Android. Deploy through GitHub Actions or from a Linux/Mac/Windows machine; the Node-based tests (`npm test`) still run on the phone. |
| Forgot passcode | `npm run cf -- secret put MUNSHI_PASSCODE` with a new value. Existing sessions stay valid until they expire; rotate `SESSION_SECRET` too to sign everyone out. |
| Driver Dost says “Google sign-in is blocked for this domain” | Add your exact Worker domain in Firebase Console → Authentication → Settings → Authorized domains, then try Connect again. |
| Driver Dost says “session expired” | Open Settings, tap Disconnect, then Connect Driver Dost again. |
| Driver Dost says “only the owner account” | Sign in with `warraichgoods43@gmail.com`; other Google accounts cannot read Driver Dost data. |

---

## 10. Cost check

- Workers free plan: 100,000 requests/day.
- D1 free plan: 5 GB storage, generous daily reads/writes.
- Static assets: free and unlimited on Workers.
- Cron triggers: included (2/day).
- Gemini free tier: enough for personal use; limits are per-minute/per-day on the free tier.

Total: **$0/month** for personal use.
