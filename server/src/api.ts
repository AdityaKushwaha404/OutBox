import express from "express";
import helmet from "helmet";
import session from "express-session";
import pgSession from "connect-pg-simple";
import { createBullBoard } from "@bull-board/api";
import { BullMQAdapter } from "@bull-board/api/bullMQAdapter";
import { ExpressAdapter } from "@bull-board/express";
import { ZodError } from "zod";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import { config, admins, origin, secureCookies } from "./config.js";
import { db, migrate } from "./db.js";
import { queue } from "./queue.js";
import { signedIn, sessionInfo, auth } from "./auth.js";
import { emails, HttpError } from "./emails.js";
import { runSearchIndexer } from "./search.js";

await migrate();
const app = express();
if (secureCookies) app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(
  helmet({
    contentSecurityPolicy: {
      directives: {
        "img-src": ["'self'", "data:", "https://*.googleusercontent.com"],
        "upgrade-insecure-requests": secureCookies ? [] : null,
      },
    },
    strictTransportSecurity: secureCookies ? undefined : false,
  }),
);
app.use(
  session({
    name: "outbox.sid",
    secret: config.SESSION_SECRET,
    resave: false,
    saveUninitialized: false,
    store: new (pgSession(session))({ pool: db, tableName: "sessions" }),
    cookie: {
      httpOnly: true,
      sameSite: "lax",
      secure: secureCookies,
      maxAge: 7 * 24 * 3600000,
    },
  }),
);
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    req.headers.origin &&
    req.headers.origin !== origin
  )
    return res
      .status(403)
      .json({ error: "Request origin does not match the application." });
  next();
});
app.get("/api/health", async (_req, res) => {
  await db.query("SELECT 1");
  res.json({ status: "ok" });
});
app.get("/api/session", sessionInfo);
app.use("/api/auth", auth);
app.use("/api", signedIn, emails);
const board = new ExpressAdapter();
board.setBasePath("/ops/queues");
createBullBoard({
  queues: [new BullMQAdapter(queue, { readOnlyMode: true })],
  serverAdapter: board,
});
app.use(
  "/ops/queues",
  signedIn,
  async (req, res, next) => {
    const {
      rows: [user],
    } = await db.query("SELECT email FROM users WHERE id=$1", [
      req.session.userId,
    ]);
    if (user && admins.has(user.email.toLowerCase())) return next();
    res.status(403).send("Queue administrator access required.");
  },
  board.getRouter(),
);
app.use("/api", (_req, res) =>
  res.status(404).json({ error: "Unknown API route." }),
);
const webDir = fileURLToPath(new URL("../../web/dist/", import.meta.url));
if (existsSync(resolve(webDir, "index.html"))) {
  app.use(express.static(webDir));
  app.get("/{*path}", (_req, res) =>
    res.sendFile(resolve(webDir, "index.html")),
  );
}
const errors: express.ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof ZodError) {
    const issue = err.issues[0];
    res
      .status(400)
      .json({
        error: [issue.path.join("."), issue.message]
          .filter(Boolean)
          .join(" — "),
      });
    return;
  }
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  if (err.type === "entity.parse.failed" || err.type === "entity.too.large") {
    const message =
      err.status === 413 ? "The request body is too large." : "Invalid request body.";
    res.status(err.status).json({ error: message });
    return;
  }
  console.error("Request failed", err.name, err.code ?? "");
  res
    .status(500)
    .json({ error: "The request could not be completed. Please try again." });
};
app.use(errors);
const server = app.listen(config.API_PORT, config.API_HOST, () =>
  console.log("Outbox API listening on port", config.API_PORT),
);
const searchController = new AbortController();
const searchIndexer = runSearchIndexer(searchController.signal);
function close() {
  searchController.abort();
  server.close(async () => {
    await searchIndexer;
    await queue.close();
    await db.end();
    process.exit(0);
  });
}
process.once("SIGINT", close);
process.once("SIGTERM", close);
