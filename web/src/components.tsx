import { useEffect, useRef, type ReactNode } from "react";
import {
  CalendarClock,
  Check,
  CircleAlert,
  LoaderCircle,
  Mail,
  MailOpen,
  Send,
  X,
} from "lucide-react";
import type { Email, View } from "./types";
export function Brand() {
  return (
    <div className="brand">
      <span className="brand-mark">
        <Mail size={22} strokeWidth={2.4} />
      </span>
      Outbox<span className="brand-dot">.</span>
    </div>
  );
}
export function Notice({
  text,
  dismiss,
}: {
  text: string;
  dismiss: () => void;
}) {
  return (
    <div className="notice" role="status">
      <span>{text}</span>
      <button aria-label="Dismiss message" onClick={dismiss}>
        <X size={16} />
      </button>
    </div>
  );
}
export function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      aria-label={title}
    >
      <div className="dialog-head">
        <h2>{title}</h2>
        <button
          className="icon-button"
          aria-label="Close dialog"
          onClick={close}
        >
          <X size={20} />
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function State({
  kind,
  label,
  children,
}: {
  kind: "loading" | "empty" | "error";
  label: string;
  children?: ReactNode;
}) {
  const Icon =
    kind === "loading"
      ? LoaderCircle
      : kind === "error"
        ? CircleAlert
        : MailOpen;
  return (
    <div className={"state " + kind} role="status">
      <span className="state-icon">
        <Icon size={26} />
      </span>
      <h3>{label}</h3>
      {children}
    </div>
  );
}
const dateFormat = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
  hour: "numeric",
  minute: "2-digit",
  second: "2-digit",
});
const statusIcons = {
  scheduled: CalendarClock,
  sending: Send,
  sent: Check,
  failed: CircleAlert,
};
export function EmailTable({ items, view }: { items: Email[]; view: View }) {
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Recipient</th>
            <th>Subject</th>
            <th>{view === "sent" ? "Finished at" : "Scheduled for"}</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {items.map((e) => {
            const Icon = statusIcons[e.status];
            const time = e.finished_at || e.due_at;
            return (
              <tr key={e.id}>
                <td>
                  <strong>{e.recipient}</strong>
                  <small>From {e.sender}</small>
                </td>
                <td>
                  {e.subject}
                  {e.preview_url && (
                    <small>
                      <a href={e.preview_url} target="_blank" rel="noreferrer">
                        Open Ethereal preview ↗
                      </a>
                    </small>
                  )}
                  {e.detail && <small>{e.detail}</small>}
                </td>
                <td>
                  <time dateTime={time}>
                    {dateFormat.format(new Date(time))}
                  </time>
                </td>
                <td>
                  <span className={"pill " + e.status}>
                    <Icon size={13} />
                    {e.status}
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
