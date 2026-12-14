import nodemailer from "nodemailer";
import { z } from "zod";
import { config } from "./config.js";
import { db, migrate } from "./db.js";
import { seal } from "./crypto.js";
process.env.ETHEREAL_CACHE = "no";
const accounts = z
  .array(
    z.object({
      name: z.string().min(1),
      user: z.email().regex(/@ethereal\.email$/i),
      pass: z.string().min(1),
    }),
  )
  .min(1);
async function save(name: string, user: string, password: string) {
  await db.query(
    `INSERT INTO senders(name,email,password_cipher) VALUES($1,$2,$3)
    ON CONFLICT(email) DO UPDATE SET name=excluded.name,password_cipher=excluded.password_cipher`,
    [name, user, seal(password)],
  );
  console.log("Ready:", name, user);
}
try {
  await migrate();
  if (config.MAIL_TRANSPORT === "mailtrap") {
    await db.query(`INSERT INTO senders(name,email) VALUES
      ('Outreach','outreach@outbox.example'),('Customer Success','support@outbox.example')
      ON CONFLICT(email) DO NOTHING`);
  } else if (config.ETHEREAL_ACCOUNTS) {
    for (const a of accounts.parse(JSON.parse(config.ETHEREAL_ACCOUNTS)))
      await save(a.name, a.user, a.pass);
  } else {
    const existing = (await db.query("SELECT id FROM senders")).rowCount ?? 0;
    for (const name of ["Outreach", "Customer Success"].slice(existing)) {
      const a = await nodemailer.createTestAccount();
      await save(name, a.user, a.pass);
    }
    if (existing >= 2)
      console.log("Two or more senders are already available.");
  }
} catch {
  console.error(
    "Sender setup failed. Check PostgreSQL and the configured test mail provider.",
  );
  process.exitCode = 1;
} finally {
  await db.end();
}
