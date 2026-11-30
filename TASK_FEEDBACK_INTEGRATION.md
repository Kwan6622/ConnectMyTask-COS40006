# Integrated task feedback setup

Branch: integration/task-feedback-improvements. Base: origin/sub_testing at 2b919a6 (unchanged at fetch).
Original commits retained through merges: a1aaf89 (earnings), 935e97a (profiles), a775d35 (PIN), b8c480a (reviews). No textual conflicts.
Quang's authentication, GPS, profiles/certificates, task progression and escrow remain the foundation. Integration adapts the mocked HTTP workflow harness to issue and verify an actual server-generated PIN before completion; it does not bypass the PIN service.

## Validation
38 focused backend tests PASS (earnings, profiles, PIN, ratings, escrow, fee); four R8 HTTP workflow tests PASS with in-memory persistence/Stripe. Web build PASS; Mobile TypeScript and lint on all integrated Mobile files PASS. Prisma validation PASS using placeholder URLs without connecting. Diff checks PASS.
No live database concurrency, Stripe checkout/webhook, browser or physical-iPhone E2E claimed.

## Database readiness: approval required
Repository contains 25 migrations: 24 inherited from Quang plus 20261129120000_task_completion_pin. PIN adds TASK_COMPLETION_PINS with task primary/foreign key, encrypted value, attempt bounds, expiry/verification/consumption timestamps. Earnings/profile/reviews require no additional schema changes.
Neither quang_testing nor connectmytask_test was accessed; actual migration histories/drift remain UNVERIFIED. Shared test DB was previously reported at 16 migrations, which is not current verification. Before deployment, independently identify the chosen TEST branch/database and compare its migration history/schema with all 25 migrations in an approved isolated clone. Review data impact: inherited migrations drop estimatedCompletionDate, reshape location tables and backfill user/provider locations. Do not blindly deploy, reset, seed, mark migrations applied, or switch credentials between databases. Resolve prerequisites first; obtain approval before shared migration operations.

## Private configuration
Backend reads root .env then database/.env; existing process environment takes precedence. Use approved TEST pooled DATABASE_URL and direct DATABASE_URL_UNPOOLED for the SAME database. Never copy another worktree's credentials blindly.
Generate one random 32-byte (64 hex character) TASK_PIN_SECRET using a trusted password manager; distribute through the team's secure secret channel and set it privately in each backend's local .env. Do not print, commit or send it to Web/Mobile. All backends sharing a database must use the same key. Prefer this dedicated key over JWT_SECRET fallback; rotation invalidates active codes, so coordinate after active handovers expire. No key was generated or configured here.
Configure existing JWT, geocoding and Stripe TEST/webhook settings privately using .env.example. Use a Stripe listener for local webhook testing; never live credentials.

## Run (after database approval/readiness and private ENV setup)
From /Users/dbaoo/Documents/ProjectB/connectmytask-feedback-integration:

```sh
npm ci
npm --prefix frontend-web ci
npm --prefix frontend-mobile ci
npx prisma generate
npm run dev
```
Separate Web terminal:
```sh
cd /Users/dbaoo/Documents/ProjectB/connectmytask-feedback-integration/frontend-web
VITE_API_URL=http://localhost:4000/api VITE_WS_URL=ws://localhost:4000 npm run dev -- --port 5173
```
Separate Mobile terminal (replace MAC_LAN_IP with the Mac's reachable address; same Wi-Fi):
```sh
cd /Users/dbaoo/Documents/ProjectB/connectmytask-feedback-integration/frontend-mobile
EXPO_PUBLIC_API_URL=http://MAC_LAN_IP:4000/api npx expo start --go --lan
```
Backend http://localhost:4000; Web http://localhost:5173. Prisma generate only generates the client, not migrations. No servers started by this integration task.

## Manual acceptance
Requester/provider public profiles must show persisted reviews and public qualifications only. Fund an assigned task using Stripe TEST; provider obtains valid GPS, starts work, then requester issues PIN and provider verifies it. Provider completes; requester independently confirms; exactly one DEMO release and net earnings appear. Submit/dismiss/reopen review, refresh on another device and inspect aggregates. Check failed/expired PIN, concurrent duplicates, disputes/refunds and authorization without bypassing gates. No real payout is expected.
