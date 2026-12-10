import { randomBytes } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
const template = await readFile(
  new URL("../.env.example", import.meta.url),
  "utf8",
);
const local = template
  .replace(
    "SESSION_SECRET=\n",
    "SESSION_SECRET=" + randomBytes(40).toString("hex") + "\n",
  )
  .replace(
    "ENCRYPTION_KEY=\n",
    "ENCRYPTION_KEY=" + randomBytes(32).toString("hex") + "\n",
  );
try {
  await writeFile(new URL("../.env", import.meta.url), local, {
    flag: "wx",
    mode: 0o600,
  });
  console.log("Created .env with fresh session and encryption keys.");
} catch (err) {
  if (err.code !== "EEXIST") throw err;
  console.log("Using the existing .env.");
}
