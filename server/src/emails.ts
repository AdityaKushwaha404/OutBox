import { Router, json } from "express";
import { z } from "zod";
import { createHash } from "node:crypto";
import { db, task, transaction, type Conn } from "./db.js";
import { config } from "./config.js";
import { searchEmails } from "./search.js";

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const recipient = z
  .email()
  .max(254)
  .transform((s) => s.toLowerCase());
const batchSchema = z.object({
  senderId: z.uuid(),
  recipients: z.array(recipient).min(1).max(10000),
  subject: z
    .string()
    .trim()
    .min(1)
    .max(250)
    .regex(/^[^\r\n]+$/),
  body: z.string().trim().min(1).max(20000),
  startTime: z.iso.datetime({ offset: true }),
  delaySeconds: z.number().int().min(config.MIN_DELAY_SECONDS).max(86400),
  hourlyLimit: z.number().int().min(1).max(config.MAX_EMAILS_PER_HOUR),
});
export const emails = Router();
const expectedVersion = z.object({ version: z.number().int().positive() });
const editSchema = batchSchema.omit({ recipients: true }).extend({
  recipient,
  delaySeconds: z.number().int().min(1).max(86400),
  hourlyLimit: z.number().int().positive().max(2147483647),
  ...expectedVersion.shape,
});

// An exhausted sender cannot release a slot before its current UTC window ends.
// Other batches can still consume capacity, so the worker rechecks on every claim.
async function exhaustedUntil(
  c: Conn,
  owner: string,
  senderId: string,
  startTime: string,
  hourlyLimit: number,
) {
  const {
    rows: [sender],
  } = await c.query<{ resets_at: Date | null }>(
    `SELECT w.hour_start + interval '1 hour' AS resets_at
     FROM senders s LEFT JOIN sender_windows w
       ON w.sender_id=s.id AND w.user_id=$1
       AND w.used >= least(w.cap, $4::integer)
       AND w.hour_start + interval '1 hour' > greatest(clock_timestamp(), $3::timestamptz)
     WHERE s.id=$2`,
    [
      owner,
      senderId,
      startTime,
      Math.min(hourlyLimit, config.MAX_EMAILS_PER_HOUR),
    ],
  );
  if (!sender) throw new HttpError(400, "Select an available sender.");
  return sender.resets_at;
}

async function lockEmail(c: Conn, id: string, owner: string, version: number) {
  const {
    rows: [email],
  } = await c.query(
    `SELECT status,version,scheduled_at,sender_id,delay_seconds,hourly_limit,
            coalesce(delivery_job_id,id) AS job_id
     FROM emails WHERE id=$1 AND user_id=$2 FOR UPDATE`,
    [id, owner],
  );
  if (!email)
    throw new HttpError(404, "This email is no longer in your mailbox.");
  if (email.status === "sending")
    throw new HttpError(409, "Delivery has already started.");
  if (email.version !== version)
    throw new HttpError(
      409,
      "This email changed. Close this dialog and reopen it for the latest version.",
    );
  return email;
}

emails.get("/emails/:id", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const {
    rows: [email],
  } = await db.query(
    `SELECT id,status,version,recipient,subject,body,sender_id,scheduled_at,delay_seconds,hourly_limit
     FROM emails WHERE id=$1 AND user_id=$2`,
    [id, req.session.userId],
  );
  if (!email)
    throw new HttpError(404, "This email is no longer in your mailbox.");
  res.json(email);
});

emails.get("/emails/:id/preview", async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const { rows: [email] } = await db.query(
    `SELECT s.email AS sender,e.recipient,e.subject,e.body FROM emails e
     JOIN senders s ON s.id=e.sender_id
     WHERE e.id=$1 AND e.user_id=$2 AND e.status='sent' AND e.preview_url=$3`,
    [id, req.session.userId, `/api/emails/${id}/preview`],
  );
  if (!email) throw new HttpError(404, "Preview unavailable.");
  res.type("text/plain").send(
    `From: ${email.sender}\nTo: ${email.recipient}\nSubject: ${email.subject}\n\n${email.body}`,
  );
});

emails.patch("/emails/:id", json({ limit: "256kb" }), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const input = editSchema.parse(req.body);
  try {
    await transaction(async (c) => {
      const email = await lockEmail(c, id, req.session.userId!, input.version);
      if (email.status !== "scheduled")
        throw new HttpError(409, "Only scheduled emails can be edited.");
      if (
        input.delaySeconds !== email.delay_seconds &&
        input.delaySeconds < config.MIN_DELAY_SECONDS
      )
        throw new HttpError(
          400,
          `Choose a delay of at least ${config.MIN_DELAY_SECONDS} seconds.`,
        );
      if (
        input.hourlyLimit !== email.hourly_limit &&
        input.hourlyLimit > config.MAX_EMAILS_PER_HOUR
      )
        throw new HttpError(
          400,
          `Choose an hourly limit of ${config.MAX_EMAILS_PER_HOUR} or less.`,
        );
      const timeChanged =
        email.scheduled_at.getTime() !== Date.parse(input.startTime);
      if (timeChanged && Date.parse(input.startTime) <= Date.now())
        throw new HttpError(
          400,
          "Choose a future time to reschedule this email.",
        );
      const scheduleChanged =
        timeChanged ||
        email.sender_id !== input.senderId ||
        email.delay_seconds !== input.delaySeconds ||
        email.hourly_limit !== input.hourlyLimit;
      const reset = scheduleChanged
        ? await exhaustedUntil(
            c,
            req.session.userId!,
            input.senderId,
            input.startTime,
            input.hourlyLimit,
          )
        : null;
      await c.query(
        `UPDATE emails SET recipient=$2,subject=$3,body=$4,sender_id=$5,scheduled_at=$6,
          delay_seconds=$7,hourly_limit=$8,version=version+1,
          due_at=CASE WHEN $9 THEN coalesce($10::timestamptz,$6) ELSE due_at END,
          detail=CASE WHEN $9 THEN CASE WHEN $10 IS NOT NULL THEN 'Hourly limit reached' END ELSE detail END,
          delivery_job_id=CASE WHEN $9 THEN gen_random_uuid() ELSE delivery_job_id END
         WHERE id=$1`,
        [
          id,
          input.recipient,
          input.subject,
          input.body,
          input.senderId,
          input.startTime,
          input.delaySeconds,
          input.hourlyLimit,
          scheduleChanged,
          reset,
        ],
      );
      if (scheduleChanged) {
        await task(c, "remove_job", email.job_id);
        await task(c, "enqueue", id);
      }
    });
  } catch (err) {
    if ((err as { code?: string }).code === "23505")
      throw new HttpError(
        409,
        "This recipient already has an email in this batch.",
      );
    throw err;
  }
  res.sendStatus(204);
});

emails.delete("/emails/:id", json(), async (req, res) => {
  const id = z.uuid().parse(req.params.id);
  const { version } = expectedVersion.parse(req.body);
  await transaction(async (c) => {
    const email = await lockEmail(c, id, req.session.userId!, version);
    await c.query("DELETE FROM emails WHERE id=$1", [id]);
    await c.query("DELETE FROM tasks WHERE kind='enqueue' AND ref=$1", [id]);
    await task(c, "remove_job", email.job_id);
    await task(c, "unindex", id);
  });
  res.sendStatus(204);
});
// Allow 10,000 addresses of up to 254 characters plus the message content.
emails.post("/batches", json({ limit: "3mb" }), async (req, res) => {
  const key = z.uuid().parse(req.get("Idempotency-Key"));
  const input = batchSchema.parse(req.body);
  const recipients = [...new Set(input.recipients)];
  const owner = req.session.userId!;
  const fingerprint = createHash("sha256")
    .update(JSON.stringify({ ...input, recipients }))
    .digest("hex");
  const result = await transaction(async (c) => {
    const {
      rows: [batch],
    } = await c.query(
      `INSERT INTO batches(user_id,request_key,fingerprint,size)
      VALUES ($1,$2,$3,$4) ON CONFLICT(user_id,request_key) DO NOTHING RETURNING id,size`,
      [owner, key, fingerprint, recipients.length],
    );
    if (!batch) {
      const {
        rows: [old],
      } = await c.query(
        `SELECT b.id,b.size,b.fingerprint,
           (SELECT e.due_at FROM emails e WHERE e.batch_id=b.id ORDER BY e.scheduled_at,e.id LIMIT 1) AS first_due_at
         FROM batches b WHERE b.user_id=$1 AND b.request_key=$2`,
        [owner, key],
      );
      if (old.fingerprint !== fingerprint)
        throw new HttpError(
          409,
          "That request key was already used for a different batch.",
        );
      return {
        id: old.id,
        count: old.size,
        created: false,
        firstDueAt: old.first_due_at,
      };
    }
    if (Date.parse(input.startTime) < Date.now() - 60000)
      throw new HttpError(400, "Choose a start time in the future.");
    const reset = await exhaustedUntil(
      c,
      owner,
      input.senderId,
      input.startTime,
      input.hourlyLimit,
    );
    await c.query(
      `WITH inserted AS (
      INSERT INTO emails(batch_id,user_id,sender_id,recipient,subject,body,scheduled_at,due_at,delay_seconds,hourly_limit,detail)
      SELECT $1,$2,$3,address,$4,$5,$6::timestamptz+spacing,coalesce($10::timestamptz,$6)+spacing,
             $7,$8,CASE WHEN $10 IS NOT NULL THEN 'Hourly limit reached' END
      FROM unnest($9::text[]) WITH ORDINALITY AS r(address,n),
      LATERAL (SELECT (n-1)*$7::integer*interval '1 second' AS spacing) s RETURNING id
    ) INSERT INTO tasks(kind,ref) SELECT 'enqueue',id FROM inserted`,
      [
        batch.id,
        owner,
        input.senderId,
        input.subject,
        input.body,
        input.startTime,
        input.delaySeconds,
        input.hourlyLimit,
        recipients,
        reset,
      ],
    );
    return {
      id: batch.id,
      count: batch.size,
      created: true,
      firstDueAt: reset ?? input.startTime,
    };
  });
  res.status(result.created ? 201 : 200).json(result);
});
emails.get("/emails", async (req, res) => {
  const { view, q, page } = z
    .object({
      view: z.enum(["scheduled", "sent"]).default("scheduled"),
      q: z.string().trim().max(200).default(""),
      page: z.coerce.number().int().min(1).max(1000000).default(1),
    })
    .parse(req.query);
  const statuses =
    view === "sent" ? ["sent", "failed"] : ["scheduled", "sending"];
  const owner = req.session.userId!;
  const size = 25;
  const columns =
    "e.id,e.version,e.recipient,e.subject,e.status,e.scheduled_at,e.due_at,e.finished_at,e.detail,e.preview_url,s.email AS sender";
  const from =
    " FROM emails e JOIN senders s ON s.id=e.sender_id WHERE e.user_id=$1 AND e.status=ANY($2::text[]) ";
  const order = view === "sent" ? "e.finished_at DESC,e.id" : "e.due_at,e.id";
  if (q) {
    if (page > 400)
      throw new HttpError(400, "Narrow your search to see more results.");
    const found = await searchEmails(owner, statuses, q, page, size).catch(
      () => {
        throw new HttpError(
          503,
          "Search is temporarily unavailable. Try again shortly.",
        );
      },
    );
    const { rows } = await db.query(
      "SELECT " +
        columns +
        from +
        " AND e.id=ANY($3::uuid[]) ORDER BY array_position($3::uuid[],e.id)",
      [owner, statuses, found.ids],
    );
    res.json({ items: rows, total: found.total, page, pageSize: size });
    return;
  }
  const [list, count] = await Promise.all([
    db.query(
      "SELECT " + columns + from + " ORDER BY " + order + " LIMIT $3 OFFSET $4",
      [owner, statuses, size, (page - 1) * size],
    ),
    db.query(
      "SELECT count(*) FROM emails WHERE user_id=$1 AND status=ANY($2::text[])",
      [owner, statuses],
    ),
  ]);
  res.json({
    items: list.rows,
    total: Number(count.rows[0].count),
    page,
    pageSize: size,
  });
});
