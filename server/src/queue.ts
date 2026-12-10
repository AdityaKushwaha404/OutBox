import { Queue } from "bullmq";
import { config } from "./config.js";
const url = new URL(config.REDIS_URL);
export const connection = {
  host: url.hostname,
  port: Number(url.port || 6379),
  username: decodeURIComponent(url.username) || undefined,
  password: decodeURIComponent(url.password) || undefined,
  db: Number(url.pathname.slice(1) || 0),
  ...(url.protocol === "rediss:" ? { tls: {} } : {}),
};
export const queueName = "outbox-delivery";
export const queue = new Queue<{ id: string }>(queueName, {
  connection,
  defaultJobOptions: {
    attempts: 12,
    backoff: { type: "exponential", delay: 1000 },
    removeOnComplete: { count: 2000 },
    removeOnFail: { count: 2000 },
  },
});
queue.on("error", (err) =>
  console.error("Delivery queue unavailable", err.message),
);
