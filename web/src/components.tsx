import { useLayoutEffect, useRef, type ReactNode } from "react";
import {
  CalendarClock,
  Clock3,
  ArrowUpRight,
  Check,
  CircleAlert,
  LoaderCircle,
  Mail,
  MailOpen,
  Pencil,
  Trash2,
  Send,
  X,
} from "lucide-react";
import type { Email, Sender, View } from "./types";
import { Countdown, isDeferred, localTimestamp } from "./time";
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
  variant,
  children,
}: {
  title: string;
  close: () => void;
  variant?: "compose" | "architecture";
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      className={variant && variant + "-dialog"}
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
const statusIcons = {
  scheduled: CalendarClock,
  sending: Send,
  sent: Check,
  failed: CircleAlert,
};
export function EmailTable({
  items,
  senders,
  view,
  onAction,
}: {
  items: Email[];
  senders: Sender[];
  view: View;
  onAction: (kind: "edit" | "delete", email: Email) => void;
}) {
  return (
    <div className="table-scroll">
      <table
        role="table"
        aria-label={view === "sent" ? "Sent emails" : "Scheduled emails"}
      >
        <thead role="rowgroup">
          <tr role="row">
            <th role="columnheader" scope="col">
              Email
            </th>
            <th role="columnheader" scope="col">
              Sender
            </th>
            <th role="columnheader" scope="col">
              {view === "sent" ? "Finished at" : "Requested time"}
            </th>
            <th role="columnheader" scope="col">
              Status
            </th>
            <th role="columnheader" scope="col">
              Actions
            </th>
          </tr>
        </thead>
        <tbody role="rowgroup">
          {items.map((e) => {
            const deferred = isDeferred(e);
            const Icon = deferred ? Clock3 : statusIcons[e.status];
            const senderName =
              senders.find((sender) => sender.email === e.sender)?.name ??
              e.sender;
            const time =
              view === "sent" ? e.finished_at || e.due_at : e.scheduled_at;
            return (
              <tr key={e.id} role="row">
                <td role="cell" className="email-cell">
                  <div className="email-summary">
                    <span className="recipient-icon" aria-hidden="true">
                      {e.recipient.charAt(0).toUpperCase()}
                    </span>
                    <div>
                      <strong className="subject">{e.subject}</strong>
                      <span className="recipient-address">{e.recipient}</span>
                      {e.preview_url && (
                        <a
                          className="preview-link"
                          href={e.preview_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          {e.preview_url.startsWith("/api/") ? "Open message preview" : "Open Ethereal preview"} <ArrowUpRight size={13} />
                        </a>
                      )}
                    </div>
                  </div>
                </td>
                <td role="cell" className="sender-cell">
                  <span className="mobile-label">From </span>
                  <span title={e.sender}>{senderName}</span>
                </td>
                <td role="cell" className="time-cell">
                  <span className="mobile-label">
                    {view === "sent" ? "Finished at" : "Requested time"}
                  </span>
                  <time dateTime={time}>{localTimestamp(time)}</time>
                  {deferred && (
                    <div className="retry-time">
                      Next attempt{" "}
                      <time dateTime={e.due_at}>
                        {localTimestamp(e.due_at)}
                      </time>
                    </div>
                  )}
                  {view === "scheduled" && <Countdown email={e} />}
                </td>
                <td role="cell" className="status-cell">
                  <span
                    className={"pill " + (deferred ? "deferred" : e.status)}
                  >
                    <Icon size={13} /> {deferred ? "Deferred" : e.status}
                  </span>
                  {deferred && (
                    <small className="status-detail">
                      {e.detail ||
                        "Deferred by hourly limits or sender spacing"}
                    </small>
                  )}
                  {view === "sent" && e.detail && (
                    <small className="status-detail">{e.detail}</small>
                  )}
                </td>
                <td role="cell" className="row-actions-cell">
                  <div className="row-actions">
                    {e.status === "scheduled" && (
                      <button
                        type="button"
                        onClick={() => onAction("edit", e)}
                        aria-label={`Edit email to ${e.recipient}`}
                      >
                        <Pencil size={14} />
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={e.status === "sending"}
                      onClick={() => onAction("delete", e)}
                      className="delete-action"
                      title={
                        e.status === "sending"
                          ? "Delivery in progress"
                          : undefined
                      }
                      aria-label={`Delete email to ${e.recipient}`}
                    >
                      <Trash2 size={14} />
                      Delete
                    </button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
