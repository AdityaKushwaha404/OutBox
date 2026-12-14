import { useEffect, useRef, useState, type FormEvent } from "react";
import Papa from "papaparse";
import sampleLeads from "../../demo/leads.csv?raw";
import { FileCheck2, FileUp, CalendarClock, Send } from "lucide-react";
import { api, type EmailDraft, type Workspace } from "./types";
import { Dialog } from "./components";
import { localTimestamp } from "./time";
import { localDateTime, StartTimeFields } from "./StartTimeFields";

const minutePresets = [1, 2, 5, 10, 15, 30, 45];
const hourPresets = [1, 2, 4];

function localStart(minutes: number) {
  return localDateTime(new Date(Date.now() + minutes * 60_000));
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
  editing,
  useSample,
  workspace,
  close,
  onSaved,
}: {
  editing?: EmailDraft;
  useSample: boolean;
  workspace: Workspace;
  close: () => void;
  onSaved: (count: number, startTime: Date, firstDueAt?: string | null) => void;
}) {
  const [recipients, setRecipients] = useState<string[]>(() =>
    useSample ? readLeads(sampleLeads) : [],
  );
  const [fileName, setFileName] = useState(
    useSample ? "Sample recipients · leads.csv" : "",
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const version = useRef(0);
  const request = useRef({ body: "", key: "" });
  const initialStart = editing
    ? localDateTime(new Date(editing.scheduled_at))
    : null;
  const [start, setStart] = useState(() => initialStart ?? localStart(2));
  const [startPreset, setStartPreset] = useState(editing ? "" : "2");
  const [senderId, setSenderId] = useState(
    editing?.sender_id ?? workspace.senders[0]?.id ?? "",
  );
  const [hourlyLimit, setHourlyLimit] = useState(
    String(editing?.hourly_limit ?? workspace.maxHourly),
  );
  const windows =
    Number(hourlyLimit) > 0
      ? Math.ceil(recipients.length / Number(hourlyLimit))
      : 0;
  const startTime = new Date(start);
  const sender = workspace.senders.find((item) => item.id === senderId);
  const reset = sender?.resets_at ? new Date(sender.resets_at) : null;
  const currentCap = Math.min(
    Number(hourlyLimit),
    sender?.cap ?? workspace.maxHourly,
    workspace.maxHourly,
  );
  const available = Math.max(0, currentCap - (sender?.used ?? 0));
  const showQuota =
    reset &&
    startTime < reset &&
    reset.getTime() > Date.now() &&
    currentCap > 0 &&
    (available === 0 || recipients.length > available);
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
    if (!editing && !recipients.length) {
      setError("Upload a lead file before scheduling.");
      return;
    }
    const values = new FormData(event.currentTarget);
    if (
      !Number.isFinite(startTime.getTime()) ||
      localDateTime(startTime) !== start
    ) {
      setError("Choose a valid date and time in your local time zone.");
      return;
    }
    const fields = {
      senderId: values.get("sender"),
      subject: values.get("subject"),
      body: values.get("body"),
      startTime:
        editing && start === initialStart
          ? editing.scheduled_at
          : startTime.toISOString(),
      delaySeconds: Number(values.get("delay")),
      hourlyLimit: Number(values.get("limit")),
    };
    setBusy(true);
    setError("");
    try {
      if (editing) {
        await api(`/emails/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...fields,
            recipient: values.get("recipient"),
            version: editing.version,
          }),
        });
        onSaved(1, startTime);
        return;
      }
      const body = JSON.stringify({ ...fields, recipients });
      if (body !== request.current.body)
        request.current = { body, key: crypto.randomUUID() };
      const saved = await api<{ count: number; firstDueAt: string | null }>(
        "/batches",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Idempotency-Key": request.current.key,
          },
          body,
        },
      );
      onSaved(saved.count, startTime, saved.firstDueAt);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  return (
    <Dialog
      title={editing ? "Edit scheduled email" : "Compose new email"}
      variant="compose"
      close={() => {
        if (!busy) close();
      }}
    >
      <form onSubmit={submit}>
        <fieldset disabled={busy}>
          <div className="form-body compose-layout">
            <div className="compose-fields">
              {editing && (
                <label>
                  Recipient
                  <input
                    name="recipient"
                    type="email"
                    defaultValue={editing.recipient}
                    required
                    maxLength={254}
                  />
                </label>
              )}
              <label>
                Sender
                <select
                  name="sender"
                  required
                  value={senderId}
                  onChange={(event) => setSenderId(event.target.value)}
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
                  defaultValue={editing?.subject}
                  required
                  maxLength={250}
                  placeholder="Email subject"
                />
              </label>
              <label>
                Message
                <textarea
                  name="body"
                  defaultValue={editing?.body}
                  required
                  rows={4}
                  maxLength={20000}
                  placeholder="Write your email…"
                />
              </label>
              {!editing && (
                <div>
                  <div className="field-heading">
                    <div className="field-title">Recipients</div>
                    {fileName && (
                      <button
                        type="button"
                        className="text-action"
                        onClick={() => void selectFile()}
                      >
                        Remove file
                      </button>
                    )}
                  </div>
                  <label
                    className={"upload" + (dragging ? " dragging" : "")}
                    onDragOver={(event) => {
                      event.preventDefault();
                      if (!busy) setDragging(true);
                    }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={(event) => {
                      event.preventDefault();
                      setDragging(false);
                      if (!busy) void selectFile(event.dataTransfer.files[0]);
                    }}
                  >
                    <span className="upload-icon">
                      {recipients.length ? (
                        <FileCheck2 size={21} />
                      ) : (
                        <FileUp size={21} />
                      )}
                    </span>
                    <span>
                      <strong>
                        {fileName || "Choose a file or drop it here"}
                      </strong>
                      <small aria-live="polite">
                        {reading
                          ? "Reading file…"
                          : recipients.length
                            ? recipients.length +
                              " unique email addresses detected"
                            : "CSV or TXT · Up to 10,000 recipients"}
                      </small>
                    </span>
                    <input
                      type="file"
                      accept=".csv,.txt,text/csv,text/plain"
                      aria-label="Upload lead file"
                      onChange={(event) => {
                        void selectFile(event.currentTarget.files?.[0]);
                        event.currentTarget.value = "";
                      }}
                    />
                  </label>
                  {!!recipients.length && (
                    <details className="recipient-preview">
                      <summary>Preview recipients</summary>
                      <ul>
                        {recipients.slice(0, 5).map((email) => (
                          <li key={email}>{email}</li>
                        ))}
                      </ul>
                      {recipients.length > 5 && (
                        <small>
                          +{(recipients.length - 5).toLocaleString()} more
                        </small>
                      )}
                    </details>
                  )}
                </div>
              )}
            </div>
            <div className="schedule-settings">
              <div className="form-section">
                <CalendarClock size={17} />
                <h3>Delivery schedule</h3>
              </div>
              <label>
                Start sending in
                <select
                  value={startPreset}
                  onChange={(event) => {
                    const preset = event.target.value;
                    setStartPreset(preset);
                    if (preset && preset !== "other")
                      setStart(localStart(Number(preset)));
                  }}
                >
                  <option value="0.5">In 30 seconds</option>
                  <optgroup label="Minutes">
                    {minutePresets.map((minutes) => (
                      <option key={minutes} value={minutes}>
                        In {minutes} {minutes === 1 ? "minute" : "minutes"}
                      </option>
                    ))}
                  </optgroup>
                  <optgroup label="Hours and days">
                    {hourPresets.map((hours) => (
                      <option key={hours} value={hours * 60}>
                        In {hours} {hours === 1 ? "hour" : "hours"}
                      </option>
                    ))}
                    <option value="1440">In 1 day</option>
                  </optgroup>
                  <option value="other">Other number of minutes…</option>
                  <option value="">Choose a date and time</option>
                </select>
              </label>
              {startPreset === "other" && (
                <label>
                  Minutes from now
                  <input
                    type="number"
                    min="1"
                    step="1"
                    required
                    placeholder="e.g. 7"
                    onChange={({ currentTarget: field }) => {
                      field.setCustomValidity("");
                      if (!field.validity.valid) return;
                      const date = new Date(
                        Date.now() + field.valueAsNumber * 60_000,
                      );
                      if (
                        !Number.isFinite(date.getTime()) ||
                        date.getFullYear() > 9999
                      ) {
                        field.setCustomValidity("Choose a shorter delay.");
                        return;
                      }
                      setStart(localDateTime(date));
                    }}
                  />
                </label>
              )}
              <StartTimeFields
                value={start}
                onChange={(value) => {
                  setStart(value);
                  setStartPreset("");
                }}
              />
              <div className="field-pair">
                <label>
                  Delay between emails (sec)
                  <input
                    type="number"
                    name="delay"
                    required
                    min={Math.min(
                      workspace.minDelay,
                      editing?.delay_seconds ?? workspace.minDelay,
                    )}
                    max={86400}
                    defaultValue={editing?.delay_seconds ?? workspace.minDelay}
                  />
                </label>
                <label>
                  Emails per hour
                  <input
                    name="limit"
                    type="number"
                    required
                    min={1}
                    max={Math.max(
                      workspace.maxHourly,
                      editing?.hourly_limit ?? workspace.maxHourly,
                    )}
                    value={hourlyLimit}
                    onChange={(event) => setHourlyLimit(event.target.value)}
                  />
                </label>
              </div>
              <p className="field-hint">
                {windows > 1
                  ? `At this cap, your ${recipients.length.toLocaleString()} recipients need at least ${windows.toLocaleString()} hourly windows.`
                  : "At the hourly limit, the remaining emails move to the next available window."}
              </p>
              {showQuota && (
                <p className="quota-note" role="status">
                  {available === 0
                    ? `${sender?.name} has reached its limit of ${currentCap} ${currentCap === 1 ? "attempt" : "attempts"} for this hour. `
                    : `${sender?.name} has ${available} ${available === 1 ? "slot" : "slots"} left this hour. `}
                  The next window opens at {localTimestamp(reset)}.{" "}
                  {Number(hourlyLimit) > currentCap &&
                    `The limit of ${Number(hourlyLimit)} you selected can apply from that window. `}
                  Choose another sender to try earlier.
                </p>
              )}
            </div>
            {error && (
              <p role="alert" className="form-error">
                {error}
              </p>
            )}
          </div>
          <div className="dialog-foot">
            <span className="compose-count">
              {editing
                ? "Applies to this email only"
                : `${recipients.length.toLocaleString()} ${recipients.length === 1 ? "recipient" : "recipients"}`}
            </span>
            <button type="button" className="secondary" onClick={close}>
              Cancel
            </button>
            <button
              className="primary"
              disabled={busy || reading || !workspace.senders.length}
            >
              <Send size={16} />
              {editing
                ? busy
                  ? "Saving…"
                  : "Save changes"
                : busy
                  ? "Scheduling…"
                  : "Schedule emails"}
            </button>
          </div>
        </fieldset>
      </form>
    </Dialog>
  );
}
