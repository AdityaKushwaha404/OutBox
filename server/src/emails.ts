import { Router } from "express";
import { z } from "zod";
import { createHash } from "node:crypto";
import { db, transaction } from "./db.js";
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
emails.post("/batches", async (req, res) => {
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
        "SELECT id,size,fingerprint FROM batches WHERE user_id=$1 AND request_key=$2",
        [owner, key],
      );
      if (old.fingerprint !== fingerprint)
        throw new HttpError(
          409,
          "That request key was already used for a different batch.",
        );
      return { id: old.id, count: old.size, created: false };
    }
    if (Date.parse(input.startTime) < Date.now() - 60000)
      throw new HttpError(400, "Choose a start time in the future.");
    if (
      !(await c.query("SELECT id FROM senders WHERE id=$1", [input.senderId]))
        .rowCount
    )
      throw new HttpError(400, "Select an available sender.");
    await c.query(
      `WITH inserted AS (
      INSERT INTO emails(batch_id,user_id,sender_id,recipient,subject,body,scheduled_at,due_at,delay_seconds,hourly_limit)
      SELECT $1,$2,$3,address,$4,$5,slot,slot,$7,$8
      FROM unnest($9::text[]) WITH ORDINALITY AS r(address,n),
      LATERAL (SELECT $6::timestamptz + (n-1)*$7::integer*interval '1 second' AS slot) s RETURNING id
    ) INSERT INTO tasks(kind,ref) SELECT k,id FROM inserted CROSS JOIN (VALUES ('enqueue'),('index')) kinds(k)`,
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
      ],
    );
    return { id: batch.id, count: batch.size, created: true };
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
    "e.id,e.recipient,e.subject,e.status,e.scheduled_at,e.due_at,e.finished_at,e.detail,e.preview_url,s.email AS sender";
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
