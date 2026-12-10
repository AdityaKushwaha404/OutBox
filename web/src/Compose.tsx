import { useEffect, useRef, useState, type FormEvent } from "react";
import Papa from "papaparse";
import { FileUp, CalendarClock, Send } from "lucide-react";
import { api, type Workspace } from "./types";
import { Dialog } from "./components";
function localStart() {
  const d = new Date(Date.now() + 120000);
  d.setSeconds(0, 0);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}
function readLeads(text: string) {
  const parsed = Papa.parse<string[]>(text, { skipEmptyLines: "greedy" });
  const emails = new Set<string>();
  for (const row of parsed.data)
    for (const cell of row) {
      const found =
        cell.match(
          /[A-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)+/gi,
        ) || [];
      for (const email of found) emails.add(email.toLowerCase());
    }
  return [...emails];
}
export function Compose({
  workspace,
  close,
  onSaved,
}: {
  workspace: Workspace;
  close: () => void;
  onSaved: (count: number) => void;
}) {
  const [recipients, setRecipients] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const version = useRef(0);
  const request = useRef({ body: "", key: "" });
  const [start] = useState(localStart);
  useEffect(
    () => () => {
      version.current++;
    },
    [],
  );
  async function selectFile(file?: File) {
    const current = ++version.current;
    setError("");
    setRecipients([]);
    setFileName(file?.name || "");
    setReading(false);
    if (!file) return;
    if (file.size > 5_000_000) {
      setError("Choose a file smaller than 5 MB.");
      return;
    }
    setReading(true);
    try {
      const addresses = readLeads(await file.text());
      if (current !== version.current) return;
      if (!addresses.length || addresses.length > 10000)
        throw Error(
          "The file must contain between 1 and 10,000 distinct email addresses.",
        );
      setRecipients(addresses);
    } catch (err) {
      if (current === version.current) setError((err as Error).message);
    } finally {
      if (current === version.current) setReading(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || reading) return;
    if (!recipients.length) {
      setError("Upload a lead file before scheduling.");
      return;
    }
    const values = new FormData(event.currentTarget);
    const body = JSON.stringify({
      senderId: values.get("sender"),
      subject: values.get("subject"),
      body: values.get("body"),
      startTime: new Date(String(values.get("start"))).toISOString(),
      delaySeconds: Number(values.get("delay")),
      hourlyLimit: Number(values.get("limit")),
      recipients,
    });
    if (body !== request.current.body)
      request.current = { body, key: crypto.randomUUID() };
    setBusy(true);
    setError("");
    try {
      const saved = await api<{ count: number }>("/batches", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": request.current.key,
        },
        body,
      });
      onSaved(saved.count);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog
      title="Compose new email"
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <div className="form-body">
            <label>
              Sender
              <select
                name="sender"
                required
                defaultValue={workspace.senders[0]?.id || ""}
              >
                {!workspace.senders.length && (
                  <option value="">No sender accounts available</option>
                )}
                {workspace.senders.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} · {s.email}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Subject
              <input
                name="subject"
                required
                maxLength={250}
                placeholder="Email subject"
              />
            </label>
            <label>
              Message
              <textarea
                name="body"
                required
                rows={4}
                maxLength={20000}
                placeholder="Write your email…"
              />
            </label>
            <div>
              <div className="field-title">Recipients</div>
              <label className="upload">
                <FileUp size={22} />
                <span>
                  <strong>{fileName || "Choose a CSV or text file"}</strong>
                  <small>
                    {reading
                      ? "Reading file…"
                      : fileName
                        ? recipients.length + " unique email addresses detected"
                        : "CSV or TXT · Up to 10,000 recipients"}
                  </small>
                </span>
                <input
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  aria-label="Upload lead file"
                  onChange={(e) => void selectFile(e.target.files?.[0])}
                />
              </label>
            </div>
            <div className="form-section">
              <CalendarClock size={17} />
              <h3>Delivery schedule</h3>
            </div>
            <label>
              Start time{" "}
              <span className="muted">
                ({Intl.DateTimeFormat().resolvedOptions().timeZone})
              </span>
              <input
                type="datetime-local"
                step="1"
                name="start"
                required
                defaultValue={start}
              />
            </label>
            <div className="field-pair">
              <label>
                Delay between emails (sec)
                <input
                  type="number"
                  name="delay"
                  required
                  min={workspace.minDelay}
                  max={86400}
                  defaultValue={workspace.minDelay}
                />
              </label>
              <label>
                Emails per hour
                <input
                  name="limit"
                  type="number"
                  required
                  min={1}
                  max={workspace.maxHourly}
                  defaultValue={workspace.maxHourly}
                />
              </label>
            </div>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
          </div>
          <div className="dialog-foot">
            <button type="button" className="secondary" onClick={close}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={busy || reading || !workspace.senders.length}
            >
              <Send size={16} />
              {busy ? "Scheduling…" : "Schedule emails"}
            </button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}
