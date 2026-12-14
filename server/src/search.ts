import { setTimeout as sleep } from "node:timers/promises";
import { config } from "./config.js";
import { db, transaction } from "./db.js";

const index = config.ELASTICSEARCH_INDEX;
const backingIndex = `${index}-docs`;
const endpoint = config.ELASTICSEARCH_URL.replace(/\/$/, "");

async function elastic(
  path: string,
  payload?: object | string,
  method?: string,
) {
  if (!endpoint) throw new Error("Elasticsearch is not configured");
  const headers = new Headers();
  if (payload !== undefined)
    headers.set(
      "Content-Type",
      typeof payload === "string" ? "application/x-ndjson" : "application/json",
    );
  if (config.ELASTICSEARCH_API_KEY)
    headers.set("Authorization", `ApiKey ${config.ELASTICSEARCH_API_KEY}`);
  return fetch(`${endpoint}/${path}`, {
    method: method ?? (payload === undefined ? "GET" : "POST"),
    headers,
    body:
      typeof payload === "string" || payload === undefined
        ? payload
        : JSON.stringify(payload),
    redirect: "error",
    signal: AbortSignal.timeout(5000),
  });
}

async function prepareIndex() {
  let metadata = await elastic(index);
  if (metadata.status === 404) {
    await metadata.body?.cancel();
    const created = await elastic(
      backingIndex,
      {
        aliases: { [index]: {} },
        settings: {
          auto_expand_replicas: "0-1",
          analysis: {
            tokenizer: {
              mailbox_words: { type: "pattern", pattern: "[^\\p{L}\\p{N}]+" },
            },
            filter: { mailbox_word_length: { type: "truncate", length: 256 } },
            analyzer: {
              mailbox: {
                tokenizer: "mailbox_words",
                filter: ["lowercase", "mailbox_word_length"],
              },
            },
          },
        },
        mappings: {
          properties: {
            id: { type: "keyword" },
            owner: { type: "keyword" },
            status: { type: "keyword" },
            sort_time: { type: "date" },
            recipient: { type: "text", copy_to: "mailbox_text" },
            subject: { type: "text", copy_to: "mailbox_text" },
            body: { type: "text", copy_to: "mailbox_text" },
            mailbox_text: { type: "text", analyzer: "mailbox" },
          },
        },
      },
      "PUT",
    );
    if (!created.ok) {
      const result = await created.json();
      if (result.error?.type !== "resource_already_exists_exception")
        throw new Error(
          `Elasticsearch index creation returned HTTP ${created.status}`,
        );
    } else await created.body?.cancel();
    metadata = await elastic(index);
  }
  if (!metadata.ok) {
    await metadata.body?.cancel();
    throw new Error(
      `Elasticsearch index lookup returned HTTP ${metadata.status}`,
    );
  }
  const indices = await metadata.json();
  if (indices[index])
    throw new Error(
      `Elasticsearch name ${index} belongs to an existing index. Set ELASTICSEARCH_INDEX to an unused alias.`,
    );
  const uuid: string | undefined = indices[backingIndex]?.settings?.index?.uuid;
  if (!uuid) throw new Error("Elasticsearch index UUID is missing");

  await transaction(async (client) => {
    const changed = await client.query(
      `INSERT INTO search_index_state(singleton,index_uuid) VALUES(true,$1)
       ON CONFLICT(singleton) DO UPDATE SET index_uuid=EXCLUDED.index_uuid
       WHERE search_index_state.index_uuid <> EXCLUDED.index_uuid`,
      [uuid],
    );
    if (changed.rowCount)
      await client.query(
        "UPDATE emails SET search_indexed_version=0 WHERE search_indexed_version<>0",
      );
  });
  return uuid;
}

interface PendingEmail {
  id: string;
  user_id: string;
  status: string;
  recipient: string;
  subject: string;
  body: string;
  sort_time: Date;
  version: number;
}

async function indexPending(uuid: string) {
  const { rows } = await db.query<PendingEmail>(
    `SELECT id,user_id,status,recipient,subject,body,coalesce(finished_at,due_at) AS sort_time,version
     FROM emails WHERE search_indexed_version<>version ORDER BY id LIMIT 200`,
  );
  if (!rows.length) return false;
  const body =
    rows
      .flatMap(
        ({
          id,
          user_id,
          status,
          recipient,
          subject,
          body,
          sort_time,
          version,
        }) => [
          JSON.stringify({
            index: { _id: id, version, version_type: "external" },
          }),
          JSON.stringify({
            id,
            owner: user_id,
            status,
            recipient,
            subject,
            body,
            sort_time,
          }),
        ],
      )
      .join("\n") + "\n";
  const response = await elastic(
    `${index}/_bulk?refresh=wait_for&require_alias=true`,
    body,
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      `Elasticsearch bulk indexing returned HTTP ${response.status}`,
    );
  }
  const items: { index: { status: number; error?: { type: string } } }[] = (
    await response.json()
  ).items;
  const indexed = rows.filter((_, i) => {
    const result = items[i]?.index;
    return (
      result?.status === 200 ||
      result?.status === 201 ||
      (result?.status === 409 &&
        result.error?.type === "version_conflict_engine_exception")
    );
  });

  if (indexed.length) {
    await transaction(async (client) => {
      // A replacement index can reset the checkpoint while a bulk request is in flight.
      const state = await client.query(
        "SELECT index_uuid FROM search_index_state WHERE singleton FOR SHARE",
      );
      if (state.rows[0]?.index_uuid !== uuid) return;
      await client.query(
        `UPDATE emails e SET search_indexed_version=v.version
         FROM unnest($1::uuid[], $2::integer[]) AS v(id,version)
         WHERE e.id=v.id AND e.version=v.version AND e.search_indexed_version<>v.version`,
        [indexed.map((row) => row.id), indexed.map((row) => row.version)],
      );
    });
  }
  if (indexed.length !== rows.length)
    throw new Error("Elasticsearch rejected some email documents");
  return true;
}

async function removeDeleted() {
  const { rows } = await db.query<{ ref: string }>(
    "SELECT ref FROM tasks WHERE kind='unindex' ORDER BY available_at LIMIT 200",
  );
  if (!rows.length) return false;
  // Email UUIDs are never reused. Fence off older in-flight indexing requests.
  const body =
    rows
      .map(({ ref }) =>
        JSON.stringify({
          delete: {
            _id: ref,
            version: Number.MAX_SAFE_INTEGER,
            version_type: "external_gte",
          },
        }),
      )
      .join("\n") + "\n";
  const response = await elastic(
    `${index}/_bulk?refresh=wait_for&require_alias=true`,
    body,
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(
      `Elasticsearch bulk deletion returned HTTP ${response.status}`,
    );
  }
  const { items } = await response.json();
  const removed = rows.filter((_, i) => {
    const result = items[i]?.delete;
    return result?.result === "deleted" || result?.result === "not_found";
  });
  if (removed.length)
    await db.query(
      "DELETE FROM tasks WHERE kind='unindex' AND ref=ANY($1::uuid[])",
      [removed.map((row) => row.ref)],
    );
  if (removed.length !== rows.length)
    throw new Error("Elasticsearch rejected some email deletions");
  return true;
}

export async function runSearchIndexer(signal: AbortSignal) {
  if (!endpoint) return;
  let uuid: string | undefined;
  let checkedUntil = 0;
  let unavailable = false;
  while (!signal.aborted) {
    let delay = 250;
    try {
      if (!uuid || Date.now() >= checkedUntil) {
        uuid = await prepareIndex();
        checkedUntil = Date.now() + 30_000;
      }
      if (await removeDeleted()) delay = 0;
      if (await indexPending(uuid)) delay = 0;
      unavailable = false;
    } catch (err) {
      if (!signal.aborted && !unavailable)
        console.error(
          "Mailbox indexing will retry:",
          err instanceof Error ? err.message : "unknown error",
        );
      unavailable = true;
      uuid = undefined;
      delay = 2000;
    }
    if (delay) await sleep(delay, undefined, { signal }).catch(() => {});
  }
}

export async function searchEmails(
  owner: string,
  statuses: string[],
  query: string,
  page: number,
  size: number,
) {
  const terms = query.match(/[\p{L}\p{N}]+/gu) ?? [];
  if (!terms.length) return { ids: [] as string[], total: 0 };
  if (!endpoint) {
    // Use the same word-prefix intersection and mailbox ordering as the index.
    const direction = statuses.includes("sent") ? "DESC" : "ASC";
    const { rows: [result] } = await db.query<{ ids: string[]; total: number }>(
      `WITH matches AS (
         SELECT id,coalesce(finished_at,due_at) AS sort_time FROM emails
         WHERE user_id=$1 AND status=ANY($2::text[]) AND
           to_tsvector('simple', regexp_replace(recipient || ' ' || subject || ' ' || body,
             '[^[:alnum:]]+', ' ', 'g')) @@ to_tsquery('simple',$3)
       ) SELECT ARRAY(SELECT id FROM matches ORDER BY sort_time ${direction},id
                 LIMIT $4 OFFSET $5) AS ids, (SELECT count(*)::int FROM matches) AS total`,
      [owner, statuses, terms.map((term) => term + ":*").join(" & "), size, (page - 1) * size],
    );
    return result;
  }
  const response = await elastic(
    `${index}/_search?allow_partial_search_results=false`,
    {
      from: (page - 1) * size,
      size,
      track_total_hits: true,
      _source: false,
      query: {
        bool: {
          filter: [
            { term: { owner } },
            { terms: { status: statuses } },
            ...terms.map((term) => ({
              match_bool_prefix: { mailbox_text: term },
            })),
          ],
        },
      },
      sort: [
        { sort_time: statuses.includes("sent") ? "desc" : "asc" },
        { id: "asc" },
      ],
    },
  );
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`Elasticsearch search returned HTTP ${response.status}`);
  }
  const { hits } = (await response.json()) as {
    hits: { hits: { _id: string }[]; total: { value: number } };
  };
  return { ids: hits.hits.map((hit) => hit._id), total: hits.total.value };
}
