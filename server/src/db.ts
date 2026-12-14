import pg from "pg";
import { readFile } from "node:fs/promises";
import { config } from "./config.js";
export const db = new pg.Pool({
  connectionString: config.DATABASE_URL,
  max: 24,
});
db.on("error", (err) =>
  console.error("Idle database connection closed", err.message),
);
export type Conn = Pick<pg.PoolClient, "query">;
export async function transaction<T>(
  action: (client: pg.PoolClient) => Promise<T>,
) {
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    const result = await action(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
}
export async function migrate() {
  const schema = await readFile(
    new URL("./schema.sql", import.meta.url),
    "utf8",
  );
  await transaction(async (client) => {
    await client.query("SELECT pg_advisory_xact_lock(8045129)");
    await client.query(schema);
  });
}
export async function task(
  client: Conn,
  kind: "enqueue" | "alert" | "remove_job" | "unindex",
  id: string,
) {
  await client.query(
    `INSERT INTO tasks(kind,ref) VALUES($1,$2)
    ON CONFLICT(kind,ref) DO UPDATE SET available_at=now(),revision=tasks.revision+1,attempts=0`,
    [kind, id],
  );
}
