# Munshi roadmap

## v0.1.0 — Foundation (this release)

- [x] Cloudflare Worker + D1 + React PWA scaffold, MIT license, $0 stack
- [x] Owner passcode login with signed HttpOnly session cookie
- [x] Gemini chat with function calling and rate-safety prompt
- [x] Seeded business knowledge from the Warraich Goods Transport website
- [x] Voice input and spoken replies (Web Speech API, `ur-PK` / `en-US`)
- [x] English, Urdu and Roman Urdu UI and assistant replies
- [x] Desk: tasks, notes, leads pipeline with follow-ups
- [x] Growth studio: content drafts with copy/status workflow
- [x] Knowledge manager (search, add, delete)
- [x] Morning/evening cron briefings (06:00 and 18:00 PKT) shown in-app
- [x] JSON export, audit log, tests, CI, setup and security docs

## v0.2 — Stronger access & resilience

- [ ] Optional GitHub OAuth login (`zahdan-443`) alongside the passcode, or Cloudflare Access guide
- [ ] Login rate limiting / lockout
- [ ] Groq free-tier fallback when Gemini is rate-limited or down
- [ ] Automated daily D1 export to a private GitHub repo or Cloudflare R2 via GitHub Actions
- [ ] Web Push notifications for briefings and due task reminders (needs VAPID keys)
- [ ] Recurring tasks and reminder times surfaced in push notifications

## v0.3 — Driver Dost read-only connection

Goal: answer questions about live operations and money **without ever writing to Driver Dost**.

- [x] Google sign-in inside Munshi Settings (Firebase Web SDK) to obtain a short-lived Firebase ID token; owner account only
- [x] Read-only Firestore REST reads under `branches/{branchId}/...` and `users/{uid}/...` using the existing Driver Dost security rules
- [x] AI tools (read-only): bilties, trips, fleet, Adda/Mini Mazda, ledger receivables/payables, cashbook, khata bills; plus record search
- [x] Clear "disconnected / connected read-only" status; no write tools or write parameters
- [x] Tests confirming zero write calls and that Driver Dost tools expose no rate/price parameters
- [ ] Audit log of Driver Dost reads
- [ ] Only after that: optional write-back with explicit per-action confirmation

## v0.4 — Documents & growth helpers

- [ ] Customer reply drafts saved from chat with one tap
- [ ] Quotation template with mandatory `[RATE BY OWNER]` placeholder and copy/share sheet (no automatic sending)
- [ ] Bilty/document drafting helpers and public bilty verification link using the existing website
- [ ] Weekly business review generated from tasks, leads and (when connected) Driver Dost summaries
- [ ] Note search with D1 FTS5

## Ideas parked for later

- Urdu voice quality tuning with recorded prompts
- Home-screen shortcuts ("New task", "Ask Munshi")
- Multi-language knowledge entries
- Public open-source template release for other small transport businesses (with all Warraich data removed)
