import { db } from "./db.js";

export async function searchEmails(
  owner: string,
  statuses: string[],
  query: string,
  page: number,
  size: number,
) {
  const terms = query.match(/[\p{L}\p{N}_]+/gu) ?? [];
  if (!terms.length) return { ids: [] as string[], total: 0 };

  const prefixQuery = terms.map((term) => `${term}:*`).join(" & ");
  const ordering = statuses.includes("sent")
    ? "e.finished_at DESC, e.id ASC"
    : "e.due_at ASC, e.id ASC";
  const filters = `e.user_id=$1
    AND e.status=ANY($2::text[])
    AND to_tsvector('simple', e.recipient || ' ' || e.subject || ' ' || e.body)
      @@ to_tsquery('simple', $3)`;

  const [list, count] = await Promise.all([
    db.query(
      `SELECT e.id FROM emails e WHERE ${filters}
      ORDER BY ${ordering} LIMIT $4 OFFSET $5`,
      [owner, statuses, prefixQuery, size, (page - 1) * size],
    ),
    db.query(
      `SELECT count(*) FROM emails e WHERE ${filters}`,
      [owner, statuses, prefixQuery],
    ),
  ]);

  return {
    ids: list.rows.map((row: { id: string }) => row.id),
    total: Number(count.rows[0].count),
  };
}
