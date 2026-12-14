import dotenv from "dotenv";
import { fileURLToPath } from "node:url";
import { z } from "zod";

dotenv.config({
  path: fileURLToPath(new URL("../../.env", import.meta.url)),
  quiet: true,
});
const positive = (fallback: number) =>
  z.coerce.number().int().positive().default(fallback);
export const config = z
  .object({
    APP_URL: z.string().url().default(process.env.RENDER_EXTERNAL_URL || "http://localhost:5173"),
    API_HOST: z.string().min(1).default("127.0.0.1"),
    API_PORT: positive(4000),
    DATABASE_URL: z.string().url(),
    REDIS_URL: z.string().url(),
    ELASTICSEARCH_URL: z
      .union([z.literal(""), z.url({ protocol: /^https?$/ })])
      .default(process.env.RENDER === "true" ? "" : "http://127.0.0.1:9200"),
    ELASTICSEARCH_API_KEY: z.string().default(""),
    ELASTICSEARCH_INDEX: z
      .string()
      .regex(/^[a-z0-9][a-z0-9_-]{0,199}$/)
      .default("outbox-mailbox-v1"),
    SESSION_SECRET: z.string().min(32),
    ENCRYPTION_KEY: z
      .string()
      .regex(/^(?:[a-f0-9]{64}|[A-Za-z0-9+/]{43}=)$/i),
    GOOGLE_CLIENT_ID: z.string().default(""),
    GOOGLE_CLIENT_SECRET: z.string().default(""),
    SLACK_CLIENT_ID: z.string().default(""),
    SLACK_CLIENT_SECRET: z.string().default(""),
    SLACK_REDIRECT_URI: z.string().optional(),
    QUEUE_ADMIN_EMAILS: z.string().default(""),
    WORKER_CONCURRENCY: positive(8),
    MIN_DELAY_SECONDS: positive(2),
    MAX_EMAILS_PER_HOUR: positive(200),
    ETHEREAL_ACCOUNTS: z.string().optional(),
    MAIL_TRANSPORT: z.enum(["ethereal", "mailtrap"]).default("ethereal"),
    MAILTRAP_SMTP_USER: z.string().optional(),
    MAILTRAP_SMTP_PASSWORD: z.string().optional(),
  })
  .refine(
    (env) => env.MAIL_TRANSPORT !== "mailtrap" ||
      Boolean(env.MAILTRAP_SMTP_USER && env.MAILTRAP_SMTP_PASSWORD),
    { message: "Mailtrap Sandbox requires MAILTRAP_SMTP_USER and MAILTRAP_SMTP_PASSWORD" },
  )
  .parse({ ...process.env, API_PORT: process.env.PORT || process.env.API_PORT });
export const origin = new URL(config.APP_URL).origin;
export const secureCookies = origin.startsWith("https://");
export const admins = new Set(
  config.QUEUE_ADMIN_EMAILS.toLowerCase()
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean),
);
