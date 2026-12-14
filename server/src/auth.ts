import { Router, type RequestHandler, type Request } from "express";
import { randomBytes } from "node:crypto";
import { OAuth2Client } from "google-auth-library";
import { config, origin, admins } from "./config.js";
import { db } from "./db.js";
import { seal } from "./crypto.js";
import { HttpError } from "./emails.js";
declare module "express-session" {
  interface SessionData {
    userId?: string;
    oauth?: { provider: string; state: string; started: number };
  }
}
export const auth = Router();
export const signedIn: RequestHandler = (req, res, next) => {
  if (req.session.userId) next();
  else res.status(401).json({ error: "Sign in to continue." });
};
const google = new OAuth2Client(
  config.GOOGLE_CLIENT_ID,
  config.GOOGLE_CLIENT_SECRET,
  origin + "/api/auth/google/callback",
);
const slackRedirect =
  config.SLACK_REDIRECT_URI || origin + "/api/auth/slack/callback";
function start(req: Request, provider: string) {
  const state = randomBytes(32).toString("hex");
  req.session.oauth = { provider, state, started: Date.now() };
  return state;
}
function code(req: Request, provider: string) {
  const attempt = req.session.oauth;
  delete req.session.oauth;
  if (
    attempt?.provider !== provider ||
    attempt.state !== req.query.state ||
    Date.now() - attempt.started > 600000 ||
    typeof req.query.code !== "string"
  )
    throw new HttpError(400, "Authorization expired or was declined.");
  return req.query.code;
}
auth.get("/google", (req, res) => {
  if (!config.GOOGLE_CLIENT_ID || !config.GOOGLE_CLIENT_SECRET)
    return res.redirect(origin + "/?auth=google-setup");
  res.redirect(
    google.generateAuthUrl({
      scope: ["openid", "email", "profile"],
      state: start(req, "google"),
      prompt: "select_account",
    }),
  );
});
auth.get("/google/callback", async (req, res) => {
  try {
    const { tokens } = await google.getToken(code(req, "google"));
    if (!tokens.id_token) throw Error("Missing ID token");
    const ticket = await google.verifyIdToken({
      idToken: tokens.id_token,
      audience: config.GOOGLE_CLIENT_ID,
    });
    const user = ticket.getPayload();
    if (!user?.sub || !user.email || !user.email_verified)
      throw Error("Missing verified email");
    const {
      rows: [row],
    } = await db.query(
      `INSERT INTO users(google_sub,email,name,avatar) VALUES($1,$2,$3,$4)
      ON CONFLICT(google_sub) DO UPDATE SET email=excluded.email,name=excluded.name,avatar=excluded.avatar RETURNING id`,
      [user.sub, user.email, user.name || user.email, user.picture],
    );
    await new Promise<void>((resolve, reject) =>
      req.session.regenerate((err) => (err ? reject(err) : resolve())),
    );
    req.session.userId = row.id;
    await new Promise<void>((resolve, reject) =>
      req.session.save((err) => (err ? reject(err) : resolve())),
    );
    res.redirect(origin);
  } catch {
    res.redirect(origin + "/?auth=google-error");
  }
});
auth.post("/logout", (req, res, next) =>
  req.session.destroy((err) => {
    if (err) return next(err);
    res.clearCookie("outbox.sid", { path: "/" }).sendStatus(204);
  }),
);
auth.get("/slack", signedIn, (req, res) => {
  if (!config.SLACK_CLIENT_ID || !config.SLACK_CLIENT_SECRET)
    return res.redirect(origin + "/?auth=slack-setup");
  res.redirect(
    "https://slack.com/oauth/v2/authorize?" +
      new URLSearchParams({
        client_id: config.SLACK_CLIENT_ID,
        scope: "incoming-webhook",
        redirect_uri: slackRedirect,
        state: start(req, "slack"),
      }),
  );
});
// A public HTTPS relay can receive Slack's redirect while the browser session stays on localhost.
auth.get("/slack/relay", (req, res) => {
  const params = new URLSearchParams();
  for (const key of ["code", "state", "error"]) {
    const value = req.query[key];
    if (typeof value === "string") params.set(key, value);
  }
  res
    .set("Referrer-Policy", "no-referrer")
    .redirect(origin + "/api/auth/slack/callback?" + params);
});
auth.get("/slack/callback", signedIn, async (req, res) => {
  try {
    const response = await fetch("https://slack.com/api/oauth.v2.access", {
      method: "POST",
      signal: AbortSignal.timeout(15000),
      body: new URLSearchParams({
        client_id: config.SLACK_CLIENT_ID,
        client_secret: config.SLACK_CLIENT_SECRET,
        code: code(req, "slack"),
        redirect_uri: slackRedirect,
      }),
    });
    const data = await response.json();
    if (
      !data.ok ||
      !data.incoming_webhook?.url ||
      new URL(data.incoming_webhook.url).origin !== "https://hooks.slack.com"
    )
      throw Error("Invalid Slack response");
    await db.query(
      "UPDATE users SET slack_hook=$2,slack_channel=$3,slack_team=$4,slack_install=gen_random_uuid() WHERE id=$1",
      [
        req.session.userId,
        seal(data.incoming_webhook.url),
        data.incoming_webhook.channel,
        data.team?.name,
      ],
    );
    res.redirect(origin + "/?auth=slack-connected");
  } catch {
    res.redirect(origin + "/?auth=slack-error");
  }
});
auth.delete("/slack", signedIn, async (req, res) => {
  await db.query(
    "UPDATE users SET slack_hook=NULL,slack_channel=NULL,slack_team=NULL,slack_install=NULL WHERE id=$1",
    [req.session.userId],
  );
  res.sendStatus(204);
});
export const sessionInfo: RequestHandler = async (req, res) => {
  if (!req.session.userId) {
    res.json({ user: null });
    return;
  }
  const {
    rows: [user],
  } = await db.query(
    "SELECT name,email,avatar,slack_channel,slack_team FROM users WHERE id=$1",
    [req.session.userId],
  );
  if (!user) {
    res.json({ user: null });
    return;
  }
  const { rows: senders } = await db.query(
    `SELECT s.id,s.name,s.email,w.used,w.cap,w.hour_start + interval '1 hour' AS resets_at
       FROM senders s LEFT JOIN sender_windows w
         ON w.sender_id=s.id AND w.user_id=$1 AND w.hour_start + interval '1 hour' > now()
       ORDER BY s.name,s.email`,
    [req.session.userId],
  );
  res.json({
    user,
    senders,
    queueAdmin: admins.has(user.email.toLowerCase()),
    minDelay: config.MIN_DELAY_SECONDS,
    maxHourly: config.MAX_EMAILS_PER_HOUR,
  });
};
