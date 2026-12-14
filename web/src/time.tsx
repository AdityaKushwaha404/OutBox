import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { Clock3 } from "lucide-react";
import type { Email } from "./types";

export const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const dateFormat = new Intl.DateTimeFormat(undefined, { dateStyle: "medium" });
const weekdayFormat = new Intl.DateTimeFormat(undefined, {
  weekday: "long",
  month: "long",
  day: "numeric",
});
const clockFormat = new Intl.DateTimeFormat("en-US", {
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
  hourCycle: "h12",
});

export function isDeferred(email: Email) {
  return (
    email.status === "scheduled" &&
    Date.parse(email.due_at) > Date.parse(email.scheduled_at)
  );
}

export function localTimestamp(value: string | Date) {
  const date = new Date(value);
  return `${dateFormat.format(date)} · ${clockFormat.format(date)}`;
}

const Clock = createContext(0);
export function ClockProvider({ children }: { children: ReactNode }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const timer = window.setInterval(tick, 1000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);
  return <Clock.Provider value={now}>{children}</Clock.Provider>;
}

export function MailboxClock() {
  const now = useContext(Clock);
  return (
    <div className="mailbox-clock">
      <span className="workspace-date">{weekdayFormat.format(now)}</span>
      <span className="local-clock">
        <Clock3 size={14} aria-hidden="true" />
        <time
          aria-label="Current local time"
          dateTime={new Date(now).toISOString()}
        >
          {clockFormat.format(now)}
        </time>
        <span>{zone.replaceAll("_", " ")}</span>
      </span>
    </div>
  );
}

function remainingTime(seconds: number) {
  if (seconds <= 0) return "Due now · awaiting worker";
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (days || hours) parts.push(`${hours}h`);
  if (days || hours || minutes) parts.push(`${minutes}m`);
  parts.push(`${seconds % 60}s`);
  return `In ${parts.join(" ")}`;
}

export function Countdown({ email }: { email: Email }) {
  const now = useContext(Clock);
  const due = Date.parse(email.due_at);
  if (email.status === "sending")
    return <span className="countdown">Sending now</span>;
  return (
    <span
      className="countdown"
      role="timer"
      aria-label="Time until next attempt"
    >
      {remainingTime(Math.ceil((due - now) / 1000))}
    </span>
  );
}
