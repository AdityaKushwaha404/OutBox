import { DelayedError, type Job } from "bullmq";
import nodemailer from "nodemailer";
import { db, task, transaction } from "./db.js";
import { config } from "./config.js";
import { unseal } from "./crypto.js";

type Decision =
  | { kind: "done" }
  | { kind: "wait"; at: number }
  | {
      kind: "send";
      name: string;
      sender: string;
      cipher: string | null;
      recipient: string;
      subject: string;
      body: string;
    };
const hour = 3600000;
const uncertainAfter = 5 * 60000;

// Lock the email, then its sender window. All workers follow this lock order.
async function claim(id: string, jobId: string | undefined): Promise<Decision> {
  return transaction(async (c) => {
    const {
      rows: [e],
    } = await c.query(
      `SELECT e.*,s.name,s.email AS sender,s.password_cipher
      FROM emails e JOIN senders s ON s.id=e.sender_id WHERE e.id=$1 FOR UPDATE OF e`,
      [id],
    );
    if (
      !e ||
      (e.delivery_job_id ?? e.id) !== jobId ||
      ["sent", "failed"].includes(e.status)
    )
      return { kind: "done" };
    if (e.status === "sending") {
      const expires = e.claimed_at.getTime() + uncertainAfter;
      if (expires > Date.now()) return { kind: "wait", at: expires };
      await c.query(
        `UPDATE emails SET status='failed',finished_at=now(),version=version+1,
        detail='Delivery unconfirmed after interruption. Check the test mailbox.' WHERE id=$1`,
        [id],
      );
      return { kind: "done" };
    }
    await c.query(
      `INSERT INTO sender_windows(user_id,sender_id,cap) VALUES($1,$2,$3)
      ON CONFLICT DO NOTHING`,
      [e.user_id, e.sender_id, e.hourly_limit],
    );
    const {
      rows: [w],
    } = await c.query(
      "SELECT * FROM sender_windows WHERE user_id=$1 AND sender_id=$2 FOR UPDATE",
      [e.user_id, e.sender_id],
    );
    const {
      rows: [clock],
    } = await c.query("SELECT clock_timestamp() AS now");
    const now = clock.now.getTime();
    const start = Math.floor(now / hour) * hour;
    const sameHour = w.hour_start?.getTime() === start;
    const used = sameHour ? w.used : 0;
    const cap = Math.min(
      config.MAX_EMAILS_PER_HOUR,
      e.hourly_limit,
      sameHour ? w.cap : Infinity,
    );
    const delayMs = Math.max(config.MIN_DELAY_SECONDS, e.delay_seconds) * 1000;
    let windowSlot = 0;
    if (used >= cap) {
      // Carry the relative CSV slots into the next window so a large batch does
      // not release all its remaining jobs at the same millisecond.
      const {
        rows: [first],
      } = await c.query(
        "SELECT scheduled_at FROM emails WHERE batch_id=$1 AND status='scheduled' ORDER BY scheduled_at LIMIT 1",
        [e.batch_id],
      );
      windowSlot =
        start + hour + e.scheduled_at.getTime() - first.scheduled_at.getTime();
    }
    const available = Math.max(
      e.due_at.getTime(),
      w.next_send?.getTime() ?? 0,
      w.last_send ? w.last_send.getTime() + delayMs : 0,
      windowSlot,
    );
    // A tighter batch limit may meet a counter that already reached its threshold.
    if (used >= cap || (available <= now && used + 1 === cap)) {
      const {
        rows: [alert],
      } = await c.query(
        `INSERT INTO alerts(user_id,sender_id,hour_start,cap,install)
        SELECT id,$2,$3,$4,slack_install FROM users WHERE id=$1 AND slack_install IS NOT NULL
        ON CONFLICT DO NOTHING RETURNING id`,
        [e.user_id, e.sender_id, new Date(start), cap],
      );
      if (alert) await task(c, "alert", alert.id);
    }
    if (available > now) {
      if (sameHour && cap < w.cap)
        await c.query(
          "UPDATE sender_windows SET cap=$3 WHERE user_id=$1 AND sender_id=$2",
          [e.user_id, e.sender_id, cap],
        );
      if (available !== e.due_at.getTime()) {
        const reason = used >= cap ? "Hourly limit reached" : "Sender spacing";
        await c.query(
          "UPDATE emails SET due_at=$2,detail=$3,version=version+1 WHERE id=$1",
          [id, new Date(available), reason],
        );
      }
      return { kind: "wait", at: available };
    }
    await c.query(
      `UPDATE sender_windows SET hour_start=$3,used=$4,cap=$5,next_send=$6,last_send=$7
      WHERE user_id=$1 AND sender_id=$2`,
      [
        e.user_id,
        e.sender_id,
        new Date(start),
        used + 1,
        cap,
        new Date(now + delayMs),
        new Date(now),
      ],
    );
    await c.query(
      "UPDATE emails SET status='sending',claimed_at=now(),detail=NULL,version=version+1 WHERE id=$1",
      [id],
    );
    return {
      kind: "send",
      name: e.name,
      sender: e.sender,
      cipher: e.password_cipher,
      recipient: e.recipient,
      subject: e.subject,
      body: e.body,
    };
  });
}
async function finish(
  id: string,
  status: "sent" | "failed",
  detail: string | null,
  preview: string | null,
) {
  await db.query(
    `UPDATE emails SET status=$2,finished_at=now(),detail=$3,preview_url=$4,version=version+1
    WHERE id=$1 AND status='sending'`,
    [id, status, detail, preview],
  );
}
export async function deliver(job: Job<{ id: string }>, token?: string) {
  const id = job.data.id;
  const result = await claim(id, job.id);
  if (result.kind === "done") return;
  if (result.kind === "wait") {
    await job.moveToDelayed(result.at, token);
    throw new DelayedError();
  }
  let preview: string | null = null;
  const mailtrap = config.MAIL_TRANSPORT === "mailtrap";
  try {
    if (!mailtrap && !result.cipher) throw new Error("Missing Ethereal sender credentials");
    const mailer = nodemailer.createTransport({
      host: mailtrap ? "sandbox.smtp.mailtrap.io" : "smtp.ethereal.email",
      port: mailtrap ? 2525 : 587,
      secure: false,
      requireTLS: true,
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000,
      auth: mailtrap
        ? { user: config.MAILTRAP_SMTP_USER, pass: config.MAILTRAP_SMTP_PASSWORD }
        : { user: result.sender, pass: unseal(result.cipher!) },
    });
    const receipt = await mailer.sendMail({
      from: { name: result.name, address: result.sender },
      to: result.recipient,
      subject: result.subject,
      text: result.body,
      messageId: "<" + id + "@outbox.local>",
    });
    preview = mailtrap ? `/api/emails/${id}/preview` : nodemailer.getTestMessageUrl(receipt) || null;
  } catch (error) {
    const smtp = error as { code?: string; responseCode?: number };
    const code = smtp.responseCode || smtp.code || "unknown";
    await finish(
      id,
      "failed",
      "SMTP delivery unconfirmed (" + code + ").",
      null,
    );
    return;
  }
  // A DB error here is retried by BullMQ. The committed send claim prevents a second SMTP call.
  await finish(id, "sent", mailtrap ? "Accepted by Mailtrap Sandbox" : null, preview);
}

export async function notifySlack(id: string) {
  const {
    rows: [a],
  } = await db.query(
    `SELECT a.cap,a.hour_start,s.email,u.slack_hook FROM alerts a
    JOIN senders s ON s.id=a.sender_id JOIN users u ON u.id=a.user_id AND u.slack_install=a.install WHERE a.id=$1`,
    [id],
  );
  if (!a?.slack_hook) return;
  const next = new Intl.DateTimeFormat("en-US", {
    timeZone: "UTC",
    timeZoneName: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).format(a.hour_start.getTime() + hour);
  const response = await fetch(unseal(a.slack_hook), {
    method: "POST",
    signal: AbortSignal.timeout(8000),
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      text:
        "Outbox: " +
        a.email +
        " reached its limit of " +
        a.cap +
        " email attempts this hour. Queued emails resume at " +
        next +
        ".",
    }),
  });
  await response.body?.cancel();
  if (!response.ok) throw Error("Slack webhook returned " + response.status);
}
