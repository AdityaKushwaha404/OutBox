const service = process.argv[2];
const apiKey = process.env.CRONJOB_API_KEY;
if (!service || !apiKey) {
  console.error("Set CRONJOB_API_KEY and run npm run setup:render-cron -- https://YOUR-SERVICE.onrender.com");
  process.exit(1);
}

const origin = new URL(service);
if (origin.protocol !== "https:" || origin.username || origin.password) {
  throw new Error("Provide the public HTTPS URL of the deployed service.");
}
const url = new URL("/api/health", origin).href;
const title = "Outbox health check";

async function jobs(path, method = "GET", job) {
  const response = await fetch("https://api.cron-job.org/jobs" + path, {
    method,
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: job && JSON.stringify({ job }),
    signal: AbortSignal.timeout(15000),
    redirect: "error",
  });
  if (!response.ok) throw new Error(`cron-job.org returned HTTP ${response.status} for ${method}.`);
  return response.json();
}

const health = await fetch(url, { signal: AbortSignal.timeout(90000) });
if (!health.ok || (await health.json()).status !== "ok") {
  throw new Error("The deployed Outbox health check must pass before scheduling it.");
}
const listed = await jobs("");
if (listed.someFailed) throw new Error("Could not retrieve the full job list. Retry setup.");
const existing = listed.jobs.find((job) => job.title === title && job.url === url);
const job = {
  title, url, enabled: true, saveResponses: false, requestMethod: 0,
  schedule: {
    timezone: "UTC", minutes: [0, 10, 20, 30, 40, 50],
    hours: [-1], mdays: [-1], months: [-1], wdays: [-1], expiresAt: 0,
  },
};
if (existing) await jobs("/" + existing.jobId, "PATCH", job);
else await jobs("", "PUT", job);
console.log(`Scheduled GET ${url} every 10 minutes on cron-job.org.`);
