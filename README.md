# Outbox

Outbox schedules batches of email through Ethereal and tracks each recipient from scheduling to delivery. Sign in with Google, select a sender, upload a lead file, and choose a start time, minimum spacing, and hourly cap. The mailbox shows upcoming deliveries, sent messages with Ethereal previews, and failed attempts.

## Demo

[Watch or download the narrated demo (4 min 55 sec)](demo/outbox-demo-narrated.mp4?raw=true) · [Sample recipients](demo/leads.csv)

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

[![Outbox architecture, from composing a batch to capturing a delivery receipt](web/public/outbox-architecture.svg)](web/public/outbox-architecture.svg)

The dashboard also includes an animated walkthrough under **Project architecture**.

| Question | How Outbox handles it |
| --- | --- |
| What happens when I schedule a batch? | Express accepts up to 10,000 addresses. One PostgreSQL transaction saves the batch, deduplicated recipients, and queue tasks. Retrying with the same idempotency key and payload returns the original batch. Each requested time is the start time plus the recipient’s position multiplied by the delay. |
| What survives a restart? | Workers publish durable SQL tasks to BullMQ using stable job IDs. On startup they reconcile unfinished emails against Redis and restore missing jobs. An edited schedule receives a new job ID so a stale job cannot claim it. |
| Can two workers send at once? | Independent senders can run concurrently. For a given user and sender, each worker locks the email and sender-window rows in PostgreSQL before reserving an attempt. The default is eight concurrent jobs per worker and at least two seconds between attempts. |
| What happens at the hourly cap? | The worker moves blocked jobs to the next eligible window and preserves relative spacing within the batch. Windows use UTC. The tightest cap applied during the current window remains in effect until it resets. |
| How do search and alerts stay current? | The API indexes versioned changes in Elasticsearch and checks ownership when returning matches. At the hourly limit, a durable task delivers a webhook to the connected Slack channel. |

## Verification

A clean dependency install and production build passed. Two local workers published 1,001 delayed jobs from concurrent submissions using the same idempotency key. Elasticsearch returned all 1,001 scheduled emails to the owner and none to a second account. A 10,000-recipient batch also passed API validation.

After restarting the API and workers, Ethereal accepted the first message from a separate batch. The two remaining messages moved into the next UTC hour, and the rate-limit webhook reached a local test receiver once. To repeat the end-to-end check with a connected Slack channel, follow [Slack and queue monitoring](#slack-and-queue-monitoring).

## Feature map

| Area | Implemented | Source |
| --- | --- | --- |
| Backend · API and authentication | Real Google and Slack authorization flows, session rotation, logout, user-scoped batch and mailbox endpoints | [API](server/src/api.ts), [OAuth](server/src/auth.ts), [batches and mailbox](server/src/emails.ts) |
| Backend · Persistence and scheduling | SQL outbox, delayed delivery, recovery, per-sender concurrency controls, Ethereal SMTP and Slack alerts | [Schema](server/src/schema.sql), [worker](server/src/worker.ts), [delivery](server/src/delivery.ts) |
| Backend · Search and operations | Elasticsearch prefix search, Bull Board live monitoring | [Search](server/src/search.ts), [queue](server/src/queue.ts) |
| Frontend · Dashboard | Google profile, logout, scheduled and sent tabs, paginated tables, search, timestamps, status and previews. Edit or cancel an individual scheduled email, or remove a completed delivery from history. | [Dashboard](web/src/Dashboard.tsx) |
| Frontend · Compose | Sender selection, CSV/text upload with unique count, subject/body, local start time, delay and hourly settings | [Compose](web/src/Compose.tsx) |

## Assumptions and trade-offs

The brief supplied the Figma heading without a URL. The responsive dashboard follows the written UI requirements. Senders are operator-provisioned and shared by the workspace. Email data, integrations and rate windows belong to each signed-in user. Local development assumes loopback-only infrastructure.

The demo uses Ethereal to capture test messages and keeps PostgreSQL and Redis running during the API and worker restart. If SMTP acceptance is uncertain after an interruption, the worker marks the attempt unconfirmed after five minutes. This can leave a message unsent, but avoids an automatic duplicate. Failed attempts consume quota. Concurrent batches can interleave, search can lag briefly after edits, and a lost webhook acknowledgement can produce a duplicate Slack alert.

<details>
<summary>Optional Render deployment (API and dashboard)</summary>

The root [Render Blueprint](render.yaml) runs the dashboard, API, and delivery worker together on one free web service. It provisions free PostgreSQL and Key Value services, and configures Mailtrap Sandbox so you can demonstrate scheduling and captured message previews without attempting to deliver real email. Mailbox search uses PostgreSQL when Elasticsearch is not configured. Slack alerts and hosted Elasticsearch are optional and are not needed for the free demo.

1. Push the repository to GitHub. In Render, choose **New → Blueprint**, connect the repository, and apply `render.yaml`.
2. In the Blueprint prompts or the `outbox-api` service environment, provide:

   | Key | Value |
   | --- | --- |
   | `GOOGLE_CLIENT_ID` | OAuth 2.0 Client ID for a Google **Web application** |
   | `GOOGLE_CLIENT_SECRET` | Client secret for that Google OAuth client |
   | `MAILTRAP_SMTP_USER` | Username from your Mailtrap Email Sandbox SMTP settings |
   | `MAILTRAP_SMTP_PASSWORD` | Password from those Mailtrap SMTP settings |

   Render generates `SESSION_SECRET` and `ENCRYPTION_KEY`, and supplies the database URL, Redis URL, public service URL, and port. The Blueprint sets `MAIL_TRANSPORT=mailtrap` and starts the API and worker together. Do not use real recipient data: Mailtrap Sandbox captures messages instead of delivering them.
3. After the first deployment, copy the service's public HTTPS URL. In Google Cloud, configure the OAuth consent screen for **External** users and add the invigilator's Google account under **Test users**. Create a Web application OAuth client and add this exact authorized redirect URI: `https://YOUR_RENDER_HOST/api/auth/google/callback`. Replace `YOUR_RENDER_HOST` with the Render hostname, then add the client ID and secret to Render if you have not already and redeploy.
4. Visit `https://YOUR_RENDER_HOST/api/health`; it should return `{"status":"ok"}`. Open the site, sign in with an allowed test account, and schedule [the sample lead file](demo/leads.csv). Sent messages are captured in the Mailtrap Sandbox; the app's message preview is also available in the mailbox.
5. To reduce cold starts, create an account at [cron-job.org](https://cron-job.org/), generate an API key in its settings, and run this from your computer (replace the hostname; do not commit or share the API key):

   ```sh
   export CRONJOB_API_KEY=your-cron-job-org-api-key
   npm run setup:render-cron -- https://YOUR_RENDER_HOST
   ```

   This creates or updates a free cron job that requests `/api/health` every 10 minutes. It must be run once after the service is deployed. The cron service is independent of your computer, but does not guarantee zero cold starts or uninterrupted uptime.

The free Render web service sleeps after 15 minutes without inbound traffic; free web instances also share a monthly 750-hour allowance. Free PostgreSQL has a 1 GB limit and expires after 30 days. Free Key Value is in-memory and loses its data on restart, so this setup is for a short demonstration, not production. The worker rebuilds scheduled queue jobs from PostgreSQL after Redis restarts. Free Render web services block outbound SMTP on ports 25, 465, and 587; this deployment uses Mailtrap Sandbox on port 2525 and does not send actual email. See [Render free-tier limits](https://render.com/docs/free), [cron-job.org's API documentation](https://docs.cron-job.org/rest-api.html), and [Google's OAuth setup](https://developers.google.com/identity/openid-connect/openid-connect).

</details>

## Assignment submission

The supplied submission checklist names `Mitrajit` as the reviewer. The Google Form now directs applicants to ClickUp for submission. Include the private repository URL and a link to the narrated demo. [Original form](https://forms.gle/2qmgDJxV3HZmf9Pt8) · [Active submission form](https://forms.clickup.com/9005062261/f/8cbwp3n-8876/6NNNJ92DV93PQTAYST)
