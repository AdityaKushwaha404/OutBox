import { Worker } from "bullmq";
import { setTimeout as sleep } from "node:timers/promises";
import { config } from "./config.js";
import { db, migrate } from "./db.js";
import { queue, queueName, connection } from "./queue.js";
import { deliver, notifySlack } from "./delivery.js";

await migrate();
let stopping = false;
const worker = new Worker(queueName, deliver, {
  connection,
  concurrency: config.WORKER_CONCURRENCY,
});
worker.on("error", (err) => console.error("Worker connection:", err.message));
worker.on("failed", (job, err) =>
  console.error("Job", job?.id, "could not complete:", err.name),
);

async function enqueue(id: string, due: Date) {
  const job = await queue.getJob(id);
  if (!job) {
    await queue.add(
      "deliver",
      { id },
      { jobId: id, delay: Math.max(0, due.getTime() - Date.now()) },
    );
    return;
  }
  const state = await job.getState();
  if (state === "failed" || state === "completed") await job.retry(state);
}
async function dispatch(kind: string, id: string) {
  // Clear indexing tasks left by deployments that used Elasticsearch.
  if (kind === "index") return;
  if (kind === "alert") return notifySlack(id);
  if (kind !== "enqueue") throw Error("Unknown outbox task");
  const {
    rows: [e],
  } = await db.query(
    "SELECT due_at FROM emails WHERE id=$1 AND status IN ('scheduled','sending')",
    [id],
  );
  if (e) await enqueue(id, e.due_at);
}
async function runOutbox() {
  while (!stopping) {
    try {
      const { rows } = await db.query(`WITH picked AS (
        SELECT kind,ref FROM tasks WHERE available_at<=now() ORDER BY
          CASE WHEN kind='alert' THEN 0 ELSE 1 END,available_at,kind,ref
          LIMIT 32 FOR UPDATE SKIP LOCKED)
        UPDATE tasks t SET available_at=now()+interval '45 seconds',revision=revision+1
        FROM picked p WHERE (t.kind,t.ref)=(p.kind,p.ref) RETURNING t.*`);
      await Promise.all(
        rows.map(async (row) => {
          try {
            await dispatch(row.kind, row.ref);
            await db.query(
              "DELETE FROM tasks WHERE kind=$1 AND ref=$2 AND revision=$3",
              [row.kind, row.ref, row.revision],
            );
          } catch (err) {
            if (row.attempts === 0 || row.attempts % 10 === 0)
              console.error("Retrying", row.kind, row.ref, (err as Error).name);
            await db.query(
              `UPDATE tasks SET attempts=attempts+1,available_at=now()+$4*interval '1 second'
            WHERE kind=$1 AND ref=$2 AND revision=$3`,
              [
                row.kind,
                row.ref,
                row.revision,
                Math.min(60, 2 ** Math.min(row.attempts, 6)),
              ],
            );
          }
        }),
      );
      if (!rows.length) await sleep(200);
    } catch {
      if (!stopping) {
        console.error("Outbox temporarily unavailable");
        await sleep(1000);
      }
    }
  }
}
// Reconcile SQL with Redis on boot, and periodically repair overdue jobs after Redis data loss.
async function recover() {
  let first = true;
  while (!stopping) {
    try {
      let cursor = "00000000-0000-0000-0000-000000000000";
      while (!stopping) {
        const { rows } = await db.query(
          `SELECT id,due_at FROM emails WHERE id>$1 AND status IN ('scheduled','sending')
          AND ($2::boolean OR due_at < now()-interval '10 seconds') ORDER BY id LIMIT 200`,
          [cursor, first],
        );
        if (!rows.length) break;
        for (let i = 0; i < rows.length; i += 16)
          await Promise.all(
            rows.slice(i, i + 16).map((e) => enqueue(e.id, e.due_at)),
          );
        cursor = rows[rows.length - 1].id;
      }
      first = false;
    } catch {
      if (!stopping) console.error("Queue reconciliation will retry");
    }
    for (let i = 0; i < 60 && !stopping; i++) await sleep(1000);
  }
}
console.log("Delivery worker ready. Concurrency", config.WORKER_CONCURRENCY);
process.once("SIGINT", () => {
  stopping = true;
});
process.once("SIGTERM", () => {
  stopping = true;
});
await Promise.all([runOutbox(), recover()]);
await worker.close();
await queue.close();
await db.end();
