## ConnectMyTask Backend API

Node.js / Express backend for the **ConnectMyTask** capstone project. This service provides task management, bidding, reviews, AI-assisted recommendations, and provider GPS tracking.

## Run Full Project (Backend + Web + Optional Mobile)

### Quick Run Commands (Windows/macOS/Linux)

Use 2 terminals. For the shared Neon TEST database, follow [DATABASE_TEST_SETUP.md](DATABASE_TEST_SETUP.md#join-the-shared-test-environment) first. Its schema and demo accounts already exist.

Terminal 1 (root): backend + Prisma

```bash
cd <project-root>
npm install
npx prisma generate
npm run dev
```

Terminal 2 (`frontend-web`): web

```bash
cd <project-root>/frontend-web
npm install
npm run dev
```

URLs:

- Backend: `http://localhost:4000`
- Web: `http://localhost:5173`

Required env files:

- Root `.env`: `DATABASE_URL=...`, `PORT=4000`, `JWT_SECRET=...`
- `frontend-web/.env`: `VITE_API_URL=http://localhost:4000/api`, `VITE_WS_URL=ws://localhost:4000`

### Prerequisites

- Node.js `>=18`
- npm `>=9`
- A valid Postgres database URL (local Postgres or Neon). For team testing, use the shared Neon TEST branch described in `DATABASE_TEST_SETUP.md`.

### 1) Backend setup (root folder)

From project root:

```bash
npm install
```

Create `.env` from `.env.example`:

- macOS/Linux:

```bash
cp .env.example .env
```

- Windows PowerShell:

```powershell
Copy-Item .env.example .env
```

- Windows CMD:

```bat
copy .env.example .env
```

Update `.env`:

- `DATABASE_URL` (your Neon/local Postgres URL)
- `PORT=4000`
- `JWT_SECRET` (any secure random string)

Then prepare Prisma (shared TEST schema already exists):

```bash
npx prisma generate
```

Run backend:

```bash
npm run dev
```

Backend should run at `http://localhost:4000`.

### 2) Web setup (`frontend-web`)

Open a second terminal:

```bash
cd frontend-web
npm install
```

Create/update `frontend-web/.env`:

```env
VITE_API_URL=http://localhost:4000/api
VITE_WS_URL=ws://localhost:4000
```

Run web:

```bash
npm run dev
```

Web should run at `http://localhost:5173`.

### NPM steps required before running web

From project root (backend + Prisma):

```bash
npm install
npx prisma generate
```

Then from web folder:

```bash
cd frontend-web
npm install
npm run dev
```

If you skip root install/Prisma steps, login/tasks/payment APIs can fail even when web UI opens.

### Stripe sandbox test cards (Payment)

Use these in Stripe Checkout test mode:

- Success: `4242 4242 4242 4242`
- Requires 3DS authentication: `4000 0025 0000 3155`
- Declined (insufficient funds): `4000 0000 0000 9995`

### 3) Optional mobile setup (`frontend-mobile`)

Note: iOS Simulator requires a MacBook/macOS with Xcode installed.
If you are on Windows/Linux, use Android emulator or iPad/iPhone real device via Expo Go.

Open a third terminal:

```bash
cd frontend-mobile
npm install
```

Create/update `frontend-mobile/.env`:

```env
EXPO_PUBLIC_API_URL=http://YOUR_COMPUTER_LAN_IP:4000/api
```

For a physical iPhone/iPad or Android device, replace `YOUR_COMPUTER_LAN_IP` with your computer's local IPv4 address (for example, `192.168.1.20`). The device and computer must be on the same network. Do not use `localhost` on a physical device; it refers to the device itself.

For an Android emulator, use:

```env
EXPO_PUBLIC_API_URL=http://10.0.2.2:4000/api
```

Start the backend and verify `http://YOUR_COMPUTER_LAN_IP:4000/health` is reachable from the device's browser; it should return `{"status":"ok","service":"connectmytask-api"}`. If it is not reachable, check that the backend is running on port `4000` and that your computer's firewall allows connections to that port. The Expo tunnel used by `npm run ipad` only serves the app bundle; it does not tunnel API requests. Restart Expo after changing `.env`.

Run mobile:

```bash
# Android emulator (Windows/macOS/Linux)
npm run android

# Real iPad/iPhone via Expo Go tunnel (Windows/macOS/Linux)
npm run ipad

# iOS simulator (macOS only)
npm run ios
```

#### Test iOS foreground location sharing

On iOS, **Start sharing journey** sends GPS updates while ConnectMyTask is open. If the app is backgrounded or the screen is locked, iOS may pause updates; background sharing is not enabled for iOS. Expo Go can be used to test this foreground behavior. Allow location access while using the app and keep the app open during the test.

#### Test Android background location sharing

Background location sharing requires the **native Android app**; Expo Go and the web app do not support this foreground service. Use a physical Android device or emulator and set `EXPO_PUBLIC_API_URL` to an API address that device can reach before building (the computer's LAN IP for a physical device, or `http://10.0.2.2:4000/api` for an emulator). Rebuild and reinstall after changing the URL.

From `frontend-mobile`, run `npm run android:native` with the device connected and USB debugging enabled. Sign in as the assigned provider, open an active task with funded escrow, and tap **Start sharing journey**. Grant foreground location, then select **Allow all the time** in Android's app location settings and allow notifications. The app displays an ongoing location-sharing notification while sharing; it can be dismissed when sharing is stopped in the app. Press Home to test in the background—do not force-stop the app. The requester should see the latest location update on the task map.

The native service samples location every five seconds and uploads when at least 20 seconds have elapsed or the provider has moved 20 metres. Android and device power-management settings can affect background update timing. On Windows, if CMake/Ninja reports a filename/path longer than 260 characters, build from a shorter checkout path and rerun the native build.

From project root, you can also use:

```bash
npm run mobile:android
npm run mobile:ipad
npm run mobile:ios
```

### 4) Quick smoke test

1. Open web at `http://localhost:5173`.
2. Register a new account.
3. Login with that account.
4. Browse tasks and create a task.
5. Confirm new task appears in browse list.

If register/login fails on another machine, 90% of cases are:

- Wrong `DATABASE_URL` in root `.env`
- Forgot `npx prisma generate`
- Backend is connected to the wrong database or an unprepared schema (see `DATABASE_TEST_SETUP.md` for the shared TEST environment)
- Web `.env` still points to wrong API port
- Backend is not running on `4000`

### Automated tests

This workspace keeps its automated tests: `npm run test:unit` (module tests in `src/**/*.test.js`) and `npm run test:flows` (offline requester, provider, fraud and warning flows in `test_folder/`). The separate `ConnectMyTask-GPS-Demo-Test.zip` bundle from main also contains a GPS demo setup.

### Tech Stack

- **Runtime**: Node.js (CommonJS)
- **Framework**: Express.js
- **Database**: PostgreSQL + Prisma ORM
- **Real-time**: Socket.io
- **HTTP Client**: Axios (AI integration)
- **Validation**: Zod
- **Containerisation**: Docker

### Project Structure

- `src/server.js` – HTTP + Socket.io bootstrap
- `src/app.js` – Express app, middleware, and route mounting
- `src/config/env.js` – Environment variable handling
- `src/database/prisma.js` – Prisma client singleton
- `src/shared/` – Cross-cutting helpers (logging, errors, validation, socket)
- `src/modules/` – Modular monolith feature modules:
  - `users/`
  - `tasks/`
  - `bids/`
  - `reviews/`
  - `tracking/` (provider GPS sharing and task-site arrival verification)
  - `ai-integration/` (AI orchestration layer)

### Environment Variables

Copy `.env.example` to `.env` and adjust as needed:

- `NODE_ENV` – `development` | `production`
- `PORT` – HTTP port (default `4000`)
- `DATABASE_URL` – Postgres connection string (Prisma)
- `AI_SERVICE_URL` – Base URL of the AI service (local: `http://127.0.0.1:8000`)
- `AI_SERVICE_KEY` – shared secret sent as `X-AI-Key`; must equal `AI_SERVICE_KEY` in `ai-service/.env`
- `AI_SERVICE_TIMEOUT_MS` – AI call timeout (default `2500`); on failure the JS rule engine answers

### Database & Prisma

1. Ensure PostgreSQL is running and the database exists:

```bash
createdb connectmytask
```

2. Create tables (recommended for local development):

```bash
npx prisma db push
```

If you enable the login lockout feature, ensure migrations include new user fields:

```bash
npx prisma migrate dev --name add-login-lockout-fields
```

3. Generate Prisma client:

```bash
npx prisma generate
```

### Migrations & Seed

Run migrations:

```bash
npm run prisma:migrate
```

Seed database:

```bash
npm run prisma:seed
```

Seed output includes requester credentials and created task count.

Notes:

- If your DB user does not have permission on the `public` schema, set `DATABASE_URL` to use a dedicated schema (example: `...?schema=app`) and create it once:

```bash
echo "CREATE SCHEMA IF NOT EXISTS app;" | npx prisma db execute --stdin
```

### Running Locally

Install dependencies:

```bash
npm install
```

Run in development mode:

```bash
npm run dev
```

Run in production mode:

```bash
npm run start
```

The API will be available at `http://localhost:4000`.

### Core REST Endpoints

All routes are prefixed with `/api` unless noted.

- **Tasks**

  - `POST /api/tasks` – Create a task
  - `GET /api/tasks` – List tasks (optional `status`, `category` query)
  - `GET /api/tasks/:id` – Get task details
  - `PATCH /api/tasks/:id/status` – Update task status
- **Bids**

  - `POST /api/bids` – Create a bid
  - `GET /api/tasks/:id/bids` – List bids for a task
  - `POST /api/bids/:id/accept` – Accept a bid (assigns provider and rejects others)
- **Reviews**

  - `POST /api/reviews` – Create a review
  - `GET /api/providers/:id/reviews` – List reviews for a provider
- **Tracking (Provider GPS)**

  - `GET /api/tracking/tasks/:taskId/site-location` – Get requester-set coordinates for a task participant
  - `GET /api/tracking/tasks/:taskId/latest` – Get the latest in-memory provider location (expires after two minutes)
  - `GET /api/tracking/tasks/:taskId/route` – Get the driving route from the latest provider point to the saved task pin
  - `GET /api/tracking/tasks/:taskId/history` – Return an empty list; journey history is not stored
  - `GET /api/tracking/tasks/:taskId/verification` – Get arrival-verification status
  - `POST /api/tracking/tasks/:taskId/verify` – Verify the assigned provider is within 100 m of the task site after escrow funding
  - `POST /api/tracking/update`

Tracking rules:

- Only task participants can view tracking. The assigned provider can share GPS while the task is active and escrow is funded.
- The Android mobile app samples GPS every five seconds and uploads after at least 20 seconds or 20 metres of movement. Sharing accuracy must be 100 metres or better; Android power management may affect background update timing.
- Arrival verification requires GPS accuracy of 100 metres or better and a distance within 100 metres of the task site. It expires after one hour.
- The latest journey point stays in API memory for two minutes and is not saved as history. Verification evidence is stored separately.
- Android background sharing runs as a foreground location service with an ongoing notification. The provider must opt in and grant background location permission; stopping sharing removes the notification.
- Development mobile builds include labeled DEMO controls that start from the provider's current GPS fix and simulate 50 m moves; the API draws a driving route from the latest provider location to the saved requester pin using public OSRM. OSRM receives both coordinates, and its ETA does not include traffic. Production APIs reject DEMO updates.

Example update body:

```json
{
  "taskId": 1,
  "lat": 10.7769,
  "lng": 106.7009,
  "accuracy": 12,
  "timestamp": "2026-10-24T06:00:00.000Z"
}
```

Use a current UTC timestamp when sending an update; the backend rejects stale GPS samples.

The requester and assigned provider can view the task map on web or mobile. The task marker shows the saved task location, not the requester's live location.

- **AI Integration**

  - `POST /api/ai/recommend/:taskId`

Flow:

1. Fetch task from DB.
2. Call external AI service:

   - **URL**: `POST ${AI_SERVICE_URL}/v1/pricing/estimate` (header `X-AI-Key`; answers in VND)
   - **Payload**:

   ```json
   {
     "category": "Cleaning",
     "description": "Clean a 3 bedroom apartment",
     "location": "Melbourne CBD",
     "budget": 150
   }
   ```
3. Expect response:

   ```json
   {
     "suggestedPrice": 160,
     "recommendedProviders": [1, 2, 3],
     "confidenceScore": 0.92
   }
   ```
4. Store in `AI_INSIGHTS` table.
5. Return structured JSON to frontend with the same fields (`taskId`, `suggestedPrice`, `recommendedProviders`, `confidenceScore`).

### Task GPS Tracking

- The web and mobile task maps poll the authenticated `GET /api/tracking/tasks/:taskId/latest` endpoint for the latest provider point.
- On Android, the assigned provider can opt in to foreground-service location sharing, including while the app is in the background. Background sharing requires an Android native build and foreground plus background location permissions; it is not available in Expo Go.
- Provider location updates are sent to `/api/tracking/update` only while the assigned provider has opted in and the task is active with funded escrow.
- The requester-set task pin is loaded from the participant-only `GET /api/tracking/tasks/:taskId/site-location` endpoint.
- Tracking map updates use HTTP polling. Socket.io is initialized by the backend but is not used for tracking location updates.
- The API holds only the latest journey point in memory for up to two minutes; it does not store journey history in the database. The history endpoint returns an empty list. Persisted location-verification evidence is separate from journey tracking.

### Docker Usage

`docker-compose.yml` runs the backend API and the AI service together. The database stays external (Neon).

1. Put the backend settings in `.env` (copy `.env.example`): `DATABASE_URL`, `DATABASE_URL_UNPOOLED`, `JWT_SECRET`, `TASK_PIN_SECRET`, and a long random `AI_SERVICE_KEY`.
2. Start both services:

```bash
docker compose up --build -d
docker compose ps        # both services should show (healthy)
docker compose logs -f api
```

- The API listens on `http://localhost:4000`.
- The AI service has no published port: only the API reaches it, at `http://ai-service:8000` with `X-AI-Key`.
- Migrations are not run on start. Apply them yourself with `npm run prisma:migrate:deploy`.
- Stop with `docker compose down`.

You can then point:

- **Frontend (React)** at `http://localhost:4000/api/...`
- **AI Service (FastAPI)**: set by `AI_SERVICE_URL` (compose sets it to `http://ai-service:8000`)
- **Mobile app** at the backend API URL; the assigned provider's app sends authenticated GPS updates to `/api/tracking/update` while sharing is enabled.
