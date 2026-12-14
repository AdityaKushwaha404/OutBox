# Outbox

Outbox schedules batches of email through Ethereal and tracks each recipient from scheduling to delivery. Sign in with Google, select a sender, upload a lead file, and choose a start time, minimum spacing, and hourly cap. The mailbox shows upcoming deliveries, sent messages with Ethereal previews, and failed attempts.

## Demo

[Watch or download the narrated demo (4 min 55 sec)](demo/outbox-demo-narrated.mp4?raw=true) · [Subtitles](demo/outbox-demo-narrated.srt) · [Sample recipients](demo/leads.csv)

| Time | What to look for |
| --- | --- |
| 0:00 | Start Outbox, sign in with Google, and compose a batch for Ananya, Arjun, and Meera. |
| 0:59 | Compare the three scheduled times, see the deliveries move to Sent, and open an Ethereal receipt. |
| 1:44 | Schedule another batch, stop the API and worker, and restart them. The original send times reappear. Ananya’s email is then moved forward so its delivery can be seen on camera. |
| 3:14 | Set a five-second gap and one attempt per hour. Search the batch, then compare the two deferred times after the first email uses the slot. |
| 4:03 | Inspect an earlier Slack alert in the connected channel, then follow a delivery through the architecture diagram. |

## Run locally

Use Node.js 22.12 or later, npm, and Docker Compose. From the repository root, install dependencies, generate the local configuration, and start PostgreSQL, Redis, and Elasticsearch.

```sh
npm ci
npm run setup:env
docker compose up -d --wait
```

Add your Google OAuth client ID and secret to the generated `.env` using the [Google login setup](#google-login). Then provision the test senders and start the API, worker, and frontend together.

```sh
npm run setup:senders
npm run dev
```

Open **http://localhost:5173**. Vite proxies API and queue monitor requests to Express on port 4000. The API and worker create the SQL schema on startup under a migration lock. The API connects to Elasticsearch on port 9200 by default. Compose binds the development services to loopback and persists data in named volumes.

To reproduce the restart, schedule a batch a few minutes ahead and note its first send time. Press **Control-C** in the terminal running `npm run dev`, leave the Compose services running, and run `npm run dev` again. Refresh the mailbox. Let an email reach its original due time, then open its receipt in **Sent emails**.

| Process | Command | What it runs |
| --- | --- | --- |
| API | `npm run api` | Express, OAuth callbacks, session store, batch and search endpoints, queue monitor |
| Worker | `npm run worker` | BullMQ delivery, durable queue publishing and Slack notifications |
| Frontend | `npm run web` | React, TypeScript, Vite and Tailwind CSS |
| Compiled application | `npm run build`, then `npm run start -w server` and `npm run start:worker -w server` in separate terminals | Express serves the compiled dashboard and API together. Set `APP_URL` and the OAuth redirect URLs to the browser-facing origin. |

For a native installation, run PostgreSQL, Redis-compatible storage, and Elasticsearch on the URLs in `.env`. Use persistent Redis storage and the `noeviction` policy. Keep the API and worker pointed at the same PostgreSQL, Redis, and application keys.

### Google login

Create a **Web application** OAuth client and register the exact redirect URI `http://localhost:5173/api/auth/google/callback`. Configure the audience for the accounts that will sign in. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the root `.env`. Choose **Continue with Google** in Outbox. The API validates the signed ID token and verified email, then creates an HTTP-only session backed by PostgreSQL. [Google OpenID Connect guide](https://developers.google.com/identity/openid-connect/openid-connect)

### Ethereal senders

`npm run setup:senders` provisions two distinct test accounts and encrypts their SMTP passwords in PostgreSQL. The accounts persist across restarts. To supply existing Ethereal accounts, set `ETHEREAL_ACCOUNTS` to a single-line JSON array of objects with `name`, `user`, and `pass`, then rerun setup. All messages use STARTTLS at `smtp.ethereal.email:587`. Ethereal captures them for preview. Use [the sample lead file](demo/leads.csv) to schedule a batch. [Nodemailer testing guide](https://nodemailer.com/smtp/testing/)

### Slack and queue monitoring

1. Create a Slack app and enable **Incoming Webhooks**. Add the bot scope `incoming-webhook`. Set `SLACK_CLIENT_ID` and `SLACK_CLIENT_SECRET` in `.env`.
2. For an HTTPS application, register `https://YOUR-HOST/api/auth/slack/callback` with Slack and set `APP_URL` to that origin. For localhost development, forward an HTTPS tunnel to **port 4000**, register `https://YOUR-TUNNEL/api/auth/slack/relay` and set `SLACK_REDIRECT_URI` to that exact URL. The relay returns the browser to the local callback, where the original session verifies the OAuth state.
3. Sign in and open **Integrations → Connect Slack**. Approve the channel. The API stores the encrypted webhook and channel in the authenticated user's record.
4. To verify a live alert, open the connected Slack channel alongside the mailbox. Choose a sender with a fresh hourly window, upload the three sample recipients, and set **Delay between emails** to **5 seconds** and **Emails per hour** to **1**. When the worker reserves the first slot, Outbox posts the sender and next window time to the channel. With a successful SMTP attempt, the mailbox shows one sent and two deferred. Their next attempts start at the next UTC hour, five seconds apart. [Slack incoming webhook guide](https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/)
5. Add your Google account email to `QUEUE_ADMIN_EMAILS` and restart the API. **Queue monitor** opens the read-only Bull Board at `/ops/queues`. It shows all tenants' queues, so access requires an allowlisted account.

### Configuration

`npm run setup:env` creates an ignored `.env` with a random session secret and a 32-byte encryption key. Preserve both between restarts. Restart the API and worker after configuration changes.

| Variable | Purpose or default |
| --- | --- |
| `APP_URL`, `API_PORT` | Browser origin and Express port. Defaults are `http://localhost:5173` and `4000`. |
| `DATABASE_URL`, `REDIS_URL` | PostgreSQL and BullMQ Redis endpoints. The example matches Compose. |
| `ELASTICSEARCH_URL`, `ELASTICSEARCH_INDEX`, `ELASTICSEARCH_API_KEY` | Search endpoint, dedicated index alias, and encoded API key for authenticated clusters. Use a separate alias for each database that shares a cluster. |
| `SESSION_SECRET`, `ENCRYPTION_KEY` | Session signing and AES-256-GCM credential encryption. The encryption key is 64 hex characters or a base64-encoded 32-byte key. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google Web application credentials. |
| `SLACK_CLIENT_ID`, `SLACK_CLIENT_SECRET`, `SLACK_REDIRECT_URI` | Slack credentials and an optional registered redirect override. |
| `QUEUE_ADMIN_EMAILS` | Comma-separated list of verified Google emails allowed to open Bull Board. |
| `WORKER_CONCURRENCY` | Simultaneous jobs per worker. Defaults to 8. Multiple worker processes can run together. |
| `MIN_DELAY_SECONDS` | Minimum spacing between SMTP attempts for a user and sender. Defaults to 2 seconds. |
| `MAX_EMAILS_PER_HOUR` | Maximum hourly cap selectable in Compose. Defaults to 200. |
| `ETHEREAL_ACCOUNTS` | Optional sender credentials used by the setup command. |

## Architecture

**Scheduling.** An authenticated `POST /api/batches` accepts up to 10,000 addresses, a sender, subject, body and ISO start time. The dashboard generates an `Idempotency-Key` UUID and reuses it on retry. PostgreSQL commits the batch, normalized unique recipients, and durable queue tasks in one transaction. A repeated identical request returns the same batch. Reusing its key for different content returns HTTP 409. Each recipient keeps a requested time of `start + position × delay`. If the sender has already used its allowance for the requested hour, the API assigns the first delivery slot at the next UTC hour and spaces the remaining slots from there. The mailbox shows both the requested time and the next delivery slot as soon as the batch is saved.

**Queues and restarts.** Workers lease outbox tasks using `FOR UPDATE SKIP LOCKED`, publish delayed BullMQ jobs, and acknowledge each task after publishing. Changing an email’s schedule gives it a new job ID. Before sending, the worker locks the email row and checks that the job still owns that delivery. Workers reconcile unfinished SQL records against Redis on startup and check overdue records periodically. If workers were offline at the due time, they deliver after recovery subject to the throttle.

**Limits under concurrency.** Each worker locks the email row and the window row for its authenticated user and sender. The database clock determines the UTC hour. The transaction checks the count and spacing, reserves one slot, records the send claim, and creates any Slack alert. Workers defer blocked jobs with `moveToDelayed` and release the worker slot. A sender retains the tightest hourly cap applied to its current window. The next window starts fresh. A thousand recipients can wait durably while independent senders run concurrently. Initial slots follow CSV order. When the hourly window fills, pending batch members carry their relative spacing into the next window. Simultaneous batches and retries can interleave. [BullMQ delayed job pattern](https://docs.bullmq.io/patterns/process-step-jobs)

**SMTP ambiguity.** The worker commits a claim before contacting Ethereal. A stable Message-ID links the attempt to its database record. If SMTP accepts a message and the process dies before saving the receipt, SMTP provides no atomic confirmation shared with PostgreSQL. Recovery marks a stale claim failed with an explicit *delivery unconfirmed* detail after five minutes. This favors preventing duplicate mail and can leave an interrupted message unsent. Failed attempts consume quota. Ordinary restarts preserve unclaimed future work.

**Search.** Elasticsearch indexes recipient, subject, and body for prefix search. The API bulk-indexes new and changed email rows using their PostgreSQL versions to prevent stale writes. It retries after outages and backfills existing mail when it connects to a new index. Search results can lag briefly behind the mailbox list. Elasticsearch filters by the signed-in owner and mailbox status. PostgreSQL rechecks both filters before returning the current rows.

**Notifications.** A Slack alert has one durable logical event per sender, user and UTC hour. Delivery retries with backoff and checks the current installation. A lost HTTP acknowledgement can produce a duplicate Slack notification. A disconnected user can keep scheduling normally.

## Verification

A clean dependency install and production build passed. Two local workers published 1,001 delayed jobs from concurrent submissions using the same idempotency key. Elasticsearch returned all 1,001 scheduled emails to the owner and none to a second account. A 10,000-recipient batch also passed API validation.

After restarting the API and workers, Ethereal accepted the first message from a separate batch. The two remaining messages moved into the next UTC hour, and the rate-limit webhook reached a local test receiver once. To repeat the end-to-end check with a connected Slack channel, follow [Slack and queue monitoring](#slack-and-queue-monitoring).

## Features and entry points

| Area | Implemented | Source |
| --- | --- | --- |
| API and authentication | Real Google and Slack authorization flows, session rotation, logout, user-scoped batch and mailbox endpoints | [API](server/src/api.ts), [OAuth](server/src/auth.ts), [batches and mailbox](server/src/emails.ts) |
| Persistence and scheduling | SQL outbox, delayed delivery, recovery, per-sender concurrency controls, Ethereal SMTP and Slack alerts | [Schema](server/src/schema.sql), [worker](server/src/worker.ts), [delivery](server/src/delivery.ts) |
| Search and operations | Elasticsearch prefix search, Bull Board live monitoring | [Search](server/src/search.ts), [queue](server/src/queue.ts) |
| Dashboard | Google profile, logout, scheduled and sent tabs, paginated tables, search, timestamps, status and previews. Edit or cancel an individual scheduled email, or remove a completed delivery from history. | [Dashboard](web/src/Dashboard.tsx) |
| Compose | Sender selection, CSV/text upload with unique count, subject/body, local start time, delay and hourly settings | [Compose](web/src/Compose.tsx) |

## Assumptions and trade-offs

The brief supplied the Figma heading without a URL. The responsive dashboard follows the written UI requirements. Senders are operator-provisioned and shared by the workspace. Email data, integrations and rate windows belong to each signed-in user. Local development assumes loopback-only infrastructure.

The demo uses Ethereal to capture test messages and keeps PostgreSQL and Redis running during the API and worker restart. If SMTP acceptance is uncertain after an interruption, the worker marks the attempt unconfirmed after five minutes. This can leave a message unsent, but avoids an automatic duplicate.

## Deploy on Render

The root [Render Blueprint](render.yaml) provisions a free Node web service, PostgreSQL, and Redis-compatible Key Value. It demonstrates Google login, the dashboard, and scheduling records. The web service does not run a delivery worker, so scheduled emails remain pending and delivery-triggered Slack alerts do not run. Use the local setup for the complete delivery demonstration.

1. Push this repository to GitHub.
2. In Render, choose **New → Blueprint**, connect the repository and apply `render.yaml`. The blueprint generates the session and encryption secrets. It initializes the test sender accounts at startup over HTTPS, so no Render Shell is required. If automatic sender setup fails, supply existing Ethereal accounts via `ETHEREAL_ACCOUNTS` in the web service environment and redeploy.
3. After the first deploy, copy the `outbox-api` service's HTTPS URL. In Google Cloud, create a Web application OAuth client and register `https://YOUR_RENDER_HOST/api/auth/google/callback` as an authorized redirect URI. Add `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` to the `outbox-api` environment and redeploy.
4. Open `https://YOUR_RENDER_HOST/api/health`, then sign in and schedule [the sample lead file](demo/leads.csv). The schedule is saved in PostgreSQL. You can add `QUEUE_ADMIN_EMAILS` to enable the queue monitor, which will remain empty without the worker.

To enable mailbox search on Render, add `ELASTICSEARCH_URL` for a hosted HTTPS Elasticsearch endpoint and `ELASTICSEARCH_API_KEY` for its encoded API key to the web service environment. Give the key `manage`, `read`, and `write` privileges on the dedicated search alias and its backing index, `outbox-mailbox-v1` and `outbox-mailbox-v1-docs` by default. Redeploy and allow the API to backfill the index. The basic mailbox lists work while Elasticsearch is unconfigured or unavailable.

See [Render free tier limits](https://render.com/docs/free): the web service sleeps when idle, PostgreSQL expires after 30 days, and Key Value is not persistent. Free web services cannot send SMTP on port 587 and free background workers are unavailable. The local worker and SMTP implementation remain available for the full assignment demo.

## Assignment submission

The assignment asks for a private repository shared with both `Mitrajit` and `Yadav036`. Submit the repository URL and a reviewer-accessible link to the final demo through the form in the brief. [Assignment brief](guideline/Software_Development_Intern_Assignment.pdf) · [Submission form](https://forms.clickup.com/9005062261/f/8cbwp3n-8876/6NNNJ92DV93PQTAYST)
