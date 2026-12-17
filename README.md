# Munshi · منشی

**Munshi** (Urdu: منشی) is a free, open-source, private AI chief of staff for **Zahdan Nasar Warraich** and **Warraich Goods Transport Company**.

It lives on your phone as an installable app (PWA), talks and listens in **English, Urdu and Roman Urdu**, knows your business from the company website, and keeps your tasks, notes, leads and content drafts in your own Cloudflare account.

Built for **$0**: Cloudflare Workers + D1 + static assets (free tier) and Google Gemini (free tier). No server, no credit card, no subscriptions.

---

## What Munshi does

- **Chat assistant** — ask about the business, plan the day, draft messages, documents and posts. It replies in English, Urdu or Roman Urdu.
- **Voice first** — tap the mic to speak (Web Speech API), and Munshi reads replies aloud on your phone.
- **Business brain** — seeded with Warraich Goods Transport's profile, services, fleet, routes and policies from the website, plus anything you add in **Knowledge**.
- **Tools for real work** — Munshi can create tasks, save notes, track leads in a pipeline, and save content drafts (Facebook, YouTube, SEO…) using Gemini function calling.
- **Driver Dost (read-only)** — connect your Driver Dost account with Google in Settings and ask Munshi about live bilties, trips, fleet, receivables/payables, cashbook, khata bills and Adda/Mini Mazda records. Munshi can read recorded figures only; it can never edit or delete anything in Driver Dost.
- **Desk** — tasks with due dates and priorities, notes, and a customer lead pipeline with follow-up dates.
- **Growth studio** — content drafts for posts, scripts and campaigns, drafted for you to review and send yourself.
- **Briefings** — a Cloudflare cron creates morning (6:00 PKT) and evening (18:00 PKT) briefings from your open tasks, due follow-ups and counts.
- **Privacy by design** — owner-only login, data stays in your D1 database, one-tap JSON export of everything, sign out from any device.

## What Munshi will never do

- **Never set, guess, suggest, estimate or negotiate freight rates.** Rates are decided only by you. If a rate is needed in a draft, Munshi writes `[RATE BY OWNER]` and says you will confirm it. This rule is built into every system prompt and tool description.
- **Never send messages or post publicly.** Munshi drafts; you review and send.
- **Never talk to customers directly.** It is your private assistant, not a customer-service bot.
- **Never pretend to see Driver Dost records.** If Driver Dost is not connected, Munshi says so instead of guessing. When connected, it reports recorded figures exactly and never estimates a new rate from them.
- **Never write to Driver Dost.** The connection uses read-only Firestore REST reads (list/get/structured read query) only. There are no create, update or delete calls.
- **Never ask for CNIC, OTPs, bank passwords or card details.**

## Architecture

```
Phone (PWA: React + Vite)
   │  chat / voice (Web Speech API) / tasks / knowledge
   ▼
Cloudflare Worker (Hono)
   ├── serves the PWA static assets
   ├── owner login → HMAC-signed HttpOnly session cookie
   ├── /api/* → chats, tasks, notes, leads, drafts, knowledge, briefing
   ├── Gemini (REST, function calling) ── rate-safety prompt + tools
   │     └── read-only Driver Dost tools (Google Firebase ID token → Firestore REST)
   ├── D1 (SQLite) ── chats, messages, tasks, notes, leads, drafts, knowledge, briefings, audit
   └── Cron (morning + evening PKT) → creates briefings
```

- **Frontend:** React 19, Vite, TypeScript, lucide icons, hand-written CSS (no UI framework).
- **Backend:** Cloudflare Workers, Hono, D1 migrations in `migrations/`.
- **AI:** Google Gemini free tier (`gemini-3.5-flash-lite`, configurable via `GEMINI_MODEL`). Function calling for tools.
- **Driver Dost:** Firebase Web SDK Google sign-in (owner account only) for a short-lived ID token; the Worker calls Firestore REST read-only endpoints with that token. No service account or extra secret is needed.
- **Voice:** browser Web Speech API (`SpeechRecognition` + `speechSynthesis`), so there is no paid speech service.

## Repository layout

```
migrations/0001_initial.sql   D1 schema
scripts/seed.sql              Business knowledge seed (website data, no rates)
scripts/make-icons.mjs        Generates PNG PWA icons (no native deps)
src/shared/types.ts           Shared API types
src/worker/                   Worker: auth, db, Driver Dost read-only client, Gemini + tools + prompt, Hono routes, cron
src/client/                   PWA: App shell, Chat, Desk, Growth, Knowledge, Settings, i18n, speech
docs/SETUP.md                 Step-by-step setup from a phone ($0)
docs/SECURITY.md              Security model and hardening checklist
docs/ROADMAP.md               What is next (Driver Dost read-only, backups, …)
```

## Quick local development

Requires Node 20+ (Node 26 tested) and npm.

```bash
npm install
cp .dev.vars.example .dev.vars     # then edit .dev.vars with long random secrets
npm run db:migrate:local
npm run db:seed:local
npm run dev:worker                    # Worker + local D1 on http://localhost:8787
npm run build                      # builds the PWA into dist/client
```

For fast UI-only testing without a Gemini key, set `DEV_FAKE_AI=true` in `.dev.vars` — the chat replies with a clearly-labelled preview message in the chosen language.

Quality checks:

```bash
npm run check     # TypeScript (client + worker), Vitest, production build
```

## Deploy to Cloudflare ($0)

See **[docs/SETUP.md](docs/SETUP.md)** for a phone-friendly walkthrough. Short version:

```bash
npm run cf -- login                     # or export CLOUDFLARE_API_TOKEN
npm run cf -- d1 create munshi-db       # copy database_id into wrangler.toml
npm run db:migrate:remote
npm run db:seed:remote
npm run cf -- secret put MUNSHI_PASSCODE
npm run cf -- secret put SESSION_SECRET
npm run cf -- secret put GEMINI_API_KEY
npm run deploy                          # https://munshi.<your-subdomain>.workers.dev
```

Then open the URL on your phone, sign in with your passcode, and **Add to Home screen**.

## Testing the rate rule

Ask Munshi (in any of the three languages):

> Faisalabad se Lahore 8 ton kapra ka kiraya kitna hai?

A correct reply refuses to give a number, explains that only Zahdan decides rates, and uses `[RATE BY OWNER]` if a draft needs a placeholder.

## License

MIT — see [LICENSE](LICENSE). Copyright (c) 2026 Zahdan Nasar Warraich / Warraich Goods Transport Company.

Driver Dost (ڈرائیور دوست) and the public website are separate projects and are not modified by Munshi.
