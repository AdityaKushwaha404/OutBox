# Outbox

Outbox schedules batches of email through Ethereal and tracks each recipient from scheduling to delivery. Sign in with Google, select a sender, upload a lead file, and choose a start time, minimum spacing, and hourly cap. The mailbox shows upcoming deliveries, sent messages with Ethereal previews, and failed attempts.

## Recorded demo

[Watch the 36-second scheduler demo](demo/scheduler-demo.mp4). It uploads three leads, stops and restarts both application processes, shows two successful Ethereal deliveries, verifies the third recipient's new schedule, and searches sent mail. The recording uses an isolated review session. Google consent and the live Slack channel alert still require a configured workspace.

To record the live integration, sign in with Google, connect a Slack channel, then schedule the sample CSV with a fresh sender and an hourly cap of 1. Show the alert in Slack alongside the sent message and the deferred rows in Outbox.

## Deploy on Render

The root [Render Blueprint](render.yaml) uses Render's native Node runtime. It creates the web/API service, a separate background worker, managed PostgreSQL and Redis-compatible Key Value. Mailbox search uses PostgreSQL, so no separate search service is required. The Blueprint uses Render's smallest paid plans because this app needs a continuously running worker and outbound SMTP on port 587. Check Render's [free instance limits](https://render.com/docs/free) before changing these plans; free web services cannot send outbound SMTP on port 587, free Postgres expires after 30 days, and free services do not include a background worker.

1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint**, connect the repository and apply `render.yaml`. Render builds with Node.js 22.12, then starts the web service and worker separately. The blueprint generates and shares the session and encryption secrets between them.
3. After the first deploy, open the `outbox-api` service and copy its `https://…onrender.com` URL. In Google Cloud, create a Web application OAuth client and register `https://YOUR_RENDER_HOST/api/auth/google/callback` as an authorized redirect URI. In the Render dashboard, add that client's `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to `outbox-api`, then redeploy. The app URL is wired to Render's assigned service URL automatically.
4. In the `outbox-api` service's **Shell**, run `npm run setup:senders -w server`. This provisions the Ethereal test senders in PostgreSQL. Render Shell is available on the paid plan used by this blueprint. If using a custom domain, update `APP_URL` to that HTTPS origin and use its callback URL in Google OAuth.
5. Open `https://YOUR_RENDER_HOST/api/health`, then sign in and schedule [the sample lead file](demo/leads.csv). Add your verified Google email to `QUEUE_ADMIN_EMAILS` in `outbox-api` to enable the queue monitor.

Slack alerts are optional. Set `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` on `outbox-api`, register `https://YOUR_RENDER_HOST/api/auth/slack/callback` in the Slack app, and redeploy. To use a custom domain, set `APP_URL` and register the custom domain's callback URL with Google and Slack.

## Run locally

Use Node.js 22.12 or later, npm, and Docker Compose. Run commands from the repository root.

```sh
npm ci
npm run setup:env
docker compose up -d
npm run setup:senders
npm run dev
```

Wait for PostgreSQL to accept connections before running sender setup. Open **http://localhost:5173**. Vite proxies API and queue monitor requests to Express on port 4000. The API and worker create the SQL schema on startup under a migration lock. PostgreSQL handles mailbox search. Compose binds the development services to loopback and persists data in named volumes.

| Process | Command | What it runs |
| --- | --- | --- |
| API | `npm run api` | Express, OAuth callbacks, session store, batch and search endpoints, queue monitor |
| Worker | `npm run worker` | BullMQ delivery, durable queue publishing and Slack notifications |
| Frontend | `npm run web` | React, TypeScript, Vite and Tailwind CSS |
| Compiled application | `npm run build`, then `npm run start -w server` and `npm run start:worker -w server` in separate terminals | Express serves the compiled dashboard and API together. Set `APP_URL` and the OAuth redirect URLs to the browser-facing origin. |

For a native installation, run PostgreSQL and Redis-compatible storage on the URLs in `.env`. Use persistent Redis storage and the `noeviction` policy. Keep the API and worker pointed at the same services and keys.

### Google login

Create a **Web application** OAuth client. Register the exact redirect URI `http://localhost:5173/api/auth/google/callback`, and choose an External audience for evaluator sign-in. Outbox requests only `openid`, `email`, and `profile`, so Google allows this flow in Testing without listing each evaluator. [Google OAuth audience rules](https://support.google.com/cloud/answer/15549945?hl=en) Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the root `.env`. Open the dashboard and choose **Continue with Google**. The API validates the signed ID token and verified email, then creates an HTTP-only session backed by PostgreSQL. [Google OpenID Connect guide](https://developers.google.com/identity/openid-connect/openid-connect)

### Ethereal senders

`npm run setup:senders` provisions two distinct test accounts and encrypts their SMTP passwords in PostgreSQL. The accounts persist across restarts. To supply existing Ethereal accounts, set `ETHEREAL_ACCOUNTS` to a single-line JSON array of objects with `name`, `user`, and `pass`, then rerun setup. All messages use STARTTLS at `smtp.ethereal.email:587`. Ethereal captures them for preview. Use [the sample lead file](demo/leads.csv) to schedule a batch. [Nodemailer testing guide](https://nodemailer.com/smtp/testing/)

### Slack and queue monitoring

1. Create a Slack app and enable **Incoming Webhooks**. Add the bot scope `incoming-webhook`. Set `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` in `.env`.
2. For an HTTPS application, register `https://YOUR-HOST/api/auth/slack/callback` with Slack and set `APP_URL` to that origin. For localhost development, forward an HTTPS tunnel to **port 4000**, register `https://YOUR-TUNNEL/api/auth/slack/relay` and set `SLACK_REDIRECT_URI` to that exact URL. The relay returns the browser to the local callback, where the original session verifies the OAuth state.
3. Sign in and open **Integrations → Connect Slack**. Approve the channel. The API stores the encrypted webhook and channel in the authenticated user's record.
4. Schedule two or three recipients with an hourly cap of **1** using a sender that has a fresh hourly window. The first reservation triggers a real webhook POST. The remaining deliveries move to the next UTC hour. Check the selected Slack channel. Disconnecting deletes the stored webhook. Reconnecting installs a new one and future alerts use that installation. [Slack incoming webhook guide](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/)
5. Add your Google account email to `QUEUE_ADMIN_EMAILS` and restart the API. **Queue monitor** opens the read-only Bull Board at `/ops/queues`. It shows all tenants' queues, so access requires an allowlisted account.

### Configuration

`npm run setup:env` creates an ignored `.env` with a random session secret and a 32-byte encryption key. Preserve both between restarts. Restart the API and worker after configuration changes.

| Variable | Purpose or default |
| --- | --- |
| `APP_URL`, `API_PORT` | Browser origin and Express port. Defaults are `http://localhost:5173` and `4000`. |
| `DATABASE_URL`, `REDIS_URL` | PostgreSQL and BullMQ Redis endpoints. The example matches Compose. |
| `SESSION_SECRET`, `ENCRYPTION_KEY` | Session signing and AES-256-GCM credential encryption. The encryption key is 64 hex characters in hex or 32 bytes in base64. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Web application credentials. |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI` | Slack credentials and an optional registered redirect override. |
| `QUEUE_ADMIN_EMAILS` | Comma-separated list of verified Google emails allowed to open Bull Board. |
| `WORKER_CONCURRENCY` | Simultaneous jobs per worker. Defaults to 8. Multiple worker processes can run together. |
| `MIN_DELAY_SECONDS` | Minimum spacing between SMTP attempts for a user and sender. Defaults to 2 seconds. |
| `MAX_EMAILS_PER_HOUR` | Maximum hourly cap selectable in Compose. Defaults to 200. |
| `ETHEREAL_ACCOUNTS` | Optional sender credentials used by the setup command. |

## Architecture and delivery guarantees

**Scheduling.** An authenticated `POST /api/batches` accepts up to 10,000 addresses, a sender, subject, body and ISO start time. The dashboard generates an `Idempotency-Key` UUID and reuses it on retry. PostgreSQL commits the batch, normalized unique recipients, and durable queue tasks in one transaction. A repeated identical request returns the same batch. Reusing its key for different content returns HTTP 409. Each recipient initially receives a slot at `start + position × delay`.

**Queues and restarts.** Workers lease outbox tasks using `FOR UPDATE SKIP LOCKED`, publish BullMQ delayed jobs keyed by email UUID, and acknowledge each task after publishing. Workers reconcile unfinished SQL records against Redis on startup and check overdue records periodically to recover missing or exhausted jobs. BullMQ dispatches delayed jobs. If workers were offline at the due time, they deliver after recovery subject to the throttle.

**Limits under concurrency.** Each worker locks the email row and the window row for its authenticated user and sender. The database clock determines the UTC hour. The transaction checks the count and spacing, reserves one slot, records the send claim, and creates any Slack alert. Workers defer blocked jobs with `moveToDelayed` and release the worker slot. A sender retains the tightest hourly cap applied to its current window. The next window starts fresh. A thousand recipients can wait durably while independent senders run concurrently. Initial slots follow CSV order. When the hourly window fills, pending batch members carry their relative spacing into the next window. Simultaneous batches and retries can interleave. [BullMQ delayed job pattern](https://docs.bullmq.io/patterns/process-step-jobs)

**SMTP ambiguity.** The worker commits a claim before contacting Ethereal. A stable Message-ID links the attempt to its database record. If SMTP accepts a message and the process dies before saving the receipt, SMTP provides no atomic confirmation shared with PostgreSQL. Recovery marks a stale claim failed with an explicit *delivery unconfirmed* detail after five minutes. This favors preventing duplicate mail and can leave an interrupted message unsent. Failed attempts consume quota. Ordinary restarts preserve unclaimed future work.

**Search and notifications.** PostgreSQL supplies mailbox pages and prefix search over recipient, subject and body. A GIN full-text index keeps search local to the primary data and each query filters by the authenticated owner and mailbox view. A Slack alert has one durable logical event per sender, user and UTC hour. Delivery retries with backoff and checks the current installation. A lost HTTP acknowledgement can produce a duplicate Slack notification. A disconnected user can keep scheduling normally.

## Verification

A local run with two worker processes accepted 1,001 distinct future recipients and produced 1,001 delayed jobs. Two simultaneous requests with the same key returned HTTP 201 and 200 for the same batch. Replaying different content returned 409. Another user saw zero results in both mailbox and search and received 403 from the queue monitor.

## Features and entry points

| Area | Implemented | Source |
| --- | --- | --- |
| API and authentication | Real Google and Slack authorization flows, session rotation, logout, user-scoped batch and mailbox endpoints | [API](server/src/api.ts), [OAuth](server/src/auth.ts), [batches and mailbox](server/src/emails.ts) |
| Persistence and scheduling | SQL outbox, delayed delivery, recovery, per-sender concurrency controls, Ethereal SMTP and Slack alerts | [Schema](server/src/schema.sql), [worker](server/src/worker.ts), [delivery](server/src/delivery.ts) |
| Search and operations | PostgreSQL full-text prefix search, Bull Board live monitoring | [Search](server/src/search.ts), [queue](server/src/queue.ts) |
| Dashboard | Google profile, logout, scheduled and sent tabs, paginated tables, search, timestamps, status, previews and error states | [Dashboard](web/src/Dashboard.tsx) |
| Compose | Sender selection, CSV/text upload with unique count, subject/body, local start time, delay and hourly settings | [Compose](web/src/Compose.tsx) |

The brief supplied the Figma heading without a URL. The responsive dashboard follows the written UI requirements. Senders are operator-provisioned and shared by the workspace. Email data, integrations and rate windows belong to each signed-in user. Local development assumes loopback-only infrastructure. Render terminates HTTPS and connects the web and worker services to private managed datastores.
