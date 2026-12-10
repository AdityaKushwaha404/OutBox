import { config } from "./config.js";
import { db } from "./db.js";
const base =
  config.ELASTICSEARCH_URL.replace(/\/$/, "") +
  "/" +
  config.ELASTICSEARCH_INDEX;
async function es(path: string, method: string, body?: unknown) {
  return fetch(base + path, {
    method,
    headers: { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(8000),
  });
}
let ready: Promise<void> | undefined;
function ensureIndex() {
  ready ??= (async () => {
    const result = await es("", "PUT", {
      settings: { auto_expand_replicas: "0-1" },
      mappings: {
        properties: {
          id: { type: "keyword" },
          owner: { type: "keyword" },
          status: { type: "keyword" },
          recipient: { type: "text", analyzer: "standard" },
          subject: { type: "text" },
          body: { type: "text" },
          sort_time: { type: "date" },
        },
      },
    });
    if (
      !result.ok &&
      (await result.json()).error?.type !== "resource_already_exists_exception"
    )
      throw Error("Search index could not be created");
  })().catch((err) => {
    ready = undefined;
    throw err;
  });
  return ready;
}
export async function indexEmail(id: string) {
  const {
    rows: [e],
  } = await db.query("SELECT * FROM emails WHERE id=$1", [id]);
  if (!e) return;
  await ensureIndex();
  const res = await es(
    "/_doc/" + id + "?version_type=external_gte&version=" + e.version,
    "PUT",
    {
      id,
      owner: e.user_id,
      status: e.status,
      recipient: e.recipient,
      subject: e.subject,
      body: e.body,
      sort_time: e.finished_at ?? e.due_at,
    },
  );
  if (!res.ok && res.status !== 409) {
    if (res.status === 404) ready = undefined;
    throw Error("Email indexing unavailable");
  }
}
export async function searchEmails(
  owner: string,
  statuses: string[],
  query: string,
  page: number,
  size: number,
) {
  await ensureIndex();
  const res = await es("/_search", "POST", {
    from: (page - 1) * size,
    size,
    track_total_hits: true,
    _source: false,
    query: {
      bool: {
        filter: [{ term: { owner } }, { terms: { status: statuses } }],
        must: [
          {
            multi_match: {
              query,
              fields: ["recipient^2", "subject^2", "body"],
              type: "bool_prefix",
              operator: "and",
            },
          },
        ],
      },
    },
    sort: [
      { sort_time: statuses.includes("sent") ? "desc" : "asc" },
      { id: "asc" },
    ],
  });
  if (!res.ok) throw Error("Search unavailable");
  const result = await res.json();
  return {
    ids: result.hits.hits.map((h: { _id: string }) => h._id) as string[],
    total: Number(result.hits.total.value),
  };
}
