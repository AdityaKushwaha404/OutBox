import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  Hash,
  Inbox,
  Layers2,
  LogOut,
  Plus,
  RefreshCw,
  FileSpreadsheet,
  Mail,
  Workflow,
  Search,
  Send,
  Timer,
  X,
} from "lucide-react";
import { Brand, Dialog, EmailTable, Notice, State } from "./components";
import { Compose } from "./Compose";
import { Architecture } from "./Architecture";
import { EmailActionDialog, type EmailAction } from "./EmailActionDialog";
import { Countdown, MailboxClock, isDeferred, localTimestamp } from "./time";
import "./mailbox.css";
import {
  api,
  type Email,
  type EmailPage,
  type Workspace,
  type View,
} from "./types";

export function Dashboard({
  workspace,
  onLogout,
  onUpdate,
  message,
  setMessage,
}: {
  workspace: Workspace;
  onLogout: () => void;
  onUpdate: () => Promise<void>;
  message: string;
  setMessage: (s: string) => void;
}) {
  const [view, setView] = useState<View>("scheduled");
  const [input, setInput] = useState("");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [compose, setCompose] = useState<"blank" | "sample" | null>(null);
  const [emailAction, setEmailAction] = useState<EmailAction | null>(null);
  const [nextEmail, setNextEmail] = useState<Email | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const [integrations, setIntegrations] = useState(false);
  const [architecture, setArchitecture] = useState(false);
  const [result, setResult] = useState<EmailPage | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [totals, setTotals] = useState<Partial<Record<View, number>>>({});
  const [integrationError, setIntegrationError] = useState("");
  const actions = useRef<HTMLButtonElement>(null);
  const user = workspace.user;
  useEffect(() => {
    // Refresh this user's sender quotas when opening a draft.
    if (compose || emailAction?.kind === "edit")
      void onUpdate().catch(() => {});
  }, [compose, emailAction, onUpdate]);
  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if (
        event.key !== "/" ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        (event.target instanceof HTMLElement &&
          event.target.closest(
            "input,textarea,select,dialog,[contenteditable=true]",
          ))
      )
        return;
      event.preventDefault();
      searchInput.current?.focus();
    }
    if (!compose && !integrations && !architecture && !emailAction)
      window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, [compose, integrations, architecture, emailAction]);
  useEffect(() => {
    const nextQuery = input.trim();
    if (nextQuery === query) return;
    const id = setTimeout(() => {
      setQuery(nextQuery);
      setPage(1);
    }, 250);
    return () => clearTimeout(id);
  }, [input, query]);
  useEffect(() => {
    const controller = new AbortController();
    const updateTotals = () => {
      if (document.hidden) return;
      for (const mailbox of ["scheduled", "sent"] as const)
        void api<EmailPage>(`/emails?view=${mailbox}`, {
          signal: controller.signal,
        })
          .then(({ total, items }) => {
            if (controller.signal.aborted) return;
            setTotals((previous) => ({ ...previous, [mailbox]: total }));
            if (mailbox === "scheduled") setNextEmail(items[0] ?? null);
          })
          .catch(() => {});
    };
    updateTotals();
    const timer = setInterval(updateTotals, 15_000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [revision]);
  useEffect(() => {
    const ctrl = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    let inFlight = false;
    setError("");
    setResult(null);
    async function load() {
      clearTimeout(timer);
      if (inFlight || document.hidden || ctrl.signal.aborted) return;
      inFlight = true;
      try {
        const params = new URLSearchParams({
          view,
          q: query,
          page: String(page),
        });
        const next = await api<EmailPage>("/emails?" + params, {
          cache: "no-store",
          signal: AbortSignal.any([ctrl.signal, AbortSignal.timeout(15000)]),
        });
        if (ctrl.signal.aborted) return;
        if (
          !next.items.length &&
          page > 1 &&
          next.total <= (page - 1) * next.pageSize
        ) {
          setPage(page - 1);
          return;
        }
        setResult(next);
        if (view === "scheduled" && !query && page === 1)
          setNextEmail(next.items[0] ?? null);
        setError("");
      } catch (err) {
        if (!ctrl.signal.aborted) setError((err as Error).message);
      } finally {
        inFlight = false;
      }
      if (!ctrl.signal.aborted && !document.hidden)
        timer = setTimeout(load, 2000);
    }
    void load();
    document.addEventListener("visibilitychange", load);
    window.addEventListener("focus", load);
    return () => {
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("focus", load);
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [view, query, page, revision]);
  function switchView(next: View) {
    if (next === view) return;
    setResult(null);
    setView(next);
    setPage(1);
  }
  function resetMailbox() {
    switchView("scheduled");
    setPage(1);
    setInput("");
    setQuery("");
  }
  function openIntegrations() {
    setIntegrationError("");
    setIntegrations(true);
  }
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      if (integrations) setIntegrationError((err as Error).message);
      else setMessage((err as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const pages = result
    ? Math.max(
        1,
        Math.min(
          query ? 400 : Infinity,
          Math.ceil(result.total / result.pageSize),
        ),
      )
    : 1;
  const count = (mailbox: View) =>
    (
      (mailbox === view && !query ? result?.total : undefined) ??
      totals[mailbox]
    )?.toLocaleString() ?? "–";
  return (
    <div className="mailbox-shell">
      <header className="workspace-header">
        <div className="workspace-bar">
          <Brand />
          <nav className="workspace-nav" aria-label="Workspace">
            <button aria-current="page" onClick={resetMailbox}>
              <Inbox size={16} /> Mailbox
            </button>
            <button onClick={openIntegrations} aria-haspopup="dialog">
              <Layers2 size={16} /> Integrations
            </button>
            <button onClick={() => setArchitecture(true)} aria-haspopup="dialog">
              <Workflow size={16} /> Project architecture
            </button>
            {workspace.queueAdmin && (
              <a href="/ops/queues" target="_blank" rel="noreferrer">
                <Activity size={16} /> Queue monitor <ArrowUpRight size={13} />
              </a>
            )}
          </nav>
          <div className="identity">
            {user.avatar ? (
              <img src={user.avatar} alt="" referrerPolicy="no-referrer" />
            ) : (
              <CircleUserRound size={30} />
            )}
            <div>
              <strong>{user.name}</strong>
              <small>{user.email}</small>
            </div>
            <button
              className="icon-button"
              title="Log out"
              aria-label="Log out"
              disabled={busy}
              onClick={() =>
                void action(async () => {
                  await api("/auth/logout", { method: "POST" });
                  onLogout();
                })
              }
            >
              <LogOut size={17} />
            </button>
          </div>
        </div>
      </header>
      <main className="mailbox-content">
        {message && <Notice text={message} dismiss={() => setMessage("")} />}
        <div className="mailbox-heading">
          <div>
            <h1>Mailbox</h1>
            <MailboxClock />
          </div>
          <button
            ref={actions}
            className="primary compose-button"
            aria-label="Compose new email"
            onClick={() => setCompose("blank")}
          >
            <Plus size={19} />
            <span>
              Compose<span className="compose-suffix"> new email</span>
            </span>
          </button>
        </div>
        {nextEmail && (
          <section className="queue-highlight" aria-label="Next in queue">
            <div className="queue-message">
              <h2>
                <CalendarClock size={15} /> Next in queue
              </h2>
              <p className="queue-subject">{nextEmail.subject}</p>
              <p className="queue-to">To {nextEmail.recipient}</p>
            </div>
            <div className="queue-when">
              <span>
                {isDeferred(nextEmail) ? "Next attempt" : "Scheduled for"}
              </span>
              <time dateTime={nextEmail.due_at}>
                {localTimestamp(nextEmail.due_at)}
              </time>
            </div>
            <div className="queue-remaining">
              <span>
                <Timer size={15} aria-hidden="true" />
                {nextEmail.status === "sending"
                  ? "Delivery status"
                  : "Time remaining"}
              </span>
              <Countdown email={nextEmail} />
            </div>
          </section>
        )}
        <section className="mail-panel" aria-label="Mailbox">
          <div className="toolbar">
            <div className="tabs" role="group" aria-label="Email views">
              <button
                aria-pressed={view === "scheduled"}
                className={view === "scheduled" ? "selected" : ""}
                onClick={() => switchView("scheduled")}
              >
                <CalendarClock size={16} />
                Scheduled emails{" "}
                <span className="tab-total">{count("scheduled")}</span>
              </button>
              <button
                aria-pressed={view === "sent"}
                className={view === "sent" ? "selected" : ""}
                onClick={() => switchView("sent")}
              >
                <Send size={16} />
                Sent emails <span className="tab-total">{count("sent")}</span>
              </button>
            </div>
            <div className="mail-actions">
              <div className="search">
                <Search size={16} />
                <input
                  ref={searchInput}
                  aria-keyshortcuts="/"
                  aria-label="Search emails"
                  placeholder="Search emails…"
                  value={input}
                  maxLength={200}
                  onChange={(e) => setInput(e.target.value)}
                />
                {!input && <kbd aria-hidden="true">/</kbd>}
                {input && (
                  <button
                    aria-label="Clear search"
                    onClick={() => setInput("")}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>
              <button
                className="icon-button refresh"
                aria-label="Refresh mailbox"
                title="Refresh mailbox"
                onClick={() => setRevision((value) => value + 1)}
              >
                <RefreshCw size={16} />
              </button>
            </div>
          </div>
          {error ? (
            <State kind="error" label={error}>
              <button
                className="secondary"
                onClick={() => setRevision((v) => v + 1)}
              >
                Try again
              </button>
            </State>
          ) : !result ? (
            <State kind="loading" label="Loading emails…" />
          ) : result.items.length ? (
            <EmailTable
              items={result.items}
              senders={workspace.senders}
              view={view}
              onAction={(kind, email) => setEmailAction({ kind, email })}
            />
          ) : query ? (
            <State kind="empty" label="No matching emails">
              <p>Try another recipient, subject, or word from the message.</p>
              <button className="secondary" onClick={() => setInput("")}>
                Clear search
              </button>
            </State>
          ) : view === "sent" ? (
            <State kind="empty" label="No deliveries yet">
              <p>
                Completed attempts will appear here with their status and
                a message preview when available.
              </p>
              <button
                className="secondary"
                onClick={() => switchView("scheduled")}
              >
                View scheduled emails
              </button>
            </State>
          ) : (
            <div className="empty-queue">
              <span className="empty-queue-icon" aria-hidden="true">
                <Inbox size={23} />
              </span>
              <h2>Your queue is clear.</h2>
              <p>Start with your own CSV or try three sample recipients.</p>
              <div className="empty-queue-actions">
                <button className="primary" onClick={() => setCompose("blank")}>
                  <Plus size={16} />
                  Compose email
                </button>
                <button
                  className="secondary"
                  onClick={() => setCompose("sample")}
                >
                  <FileSpreadsheet size={16} />
                  Use sample recipients
                </button>
              </div>
            </div>
          )}
          {result && pages > 1 && !error && (
            <footer className="table-foot">
              <span>
                {result.items.length ? (
                  <>
                    {((page - 1) * result.pageSize + 1).toLocaleString()}–
                    {(
                      (page - 1) * result.pageSize +
                      result.items.length
                    ).toLocaleString()}{" "}
                    of {result.total.toLocaleString()}
                  </>
                ) : (
                  "0 emails"
                )}
              </span>
              <div>
                <button
                  className="icon-button"
                  aria-label="Previous page"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  <ChevronLeft size={16} />
                </button>
                <span>
                  {page} / {pages}
                </span>
                <button
                  className="icon-button"
                  aria-label="Next page"
                  disabled={page >= pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            </footer>
          )}
        </section>
      </main>
      {architecture && <Architecture close={() => setArchitecture(false)} />}
      {emailAction && (
        <EmailActionDialog
          key={emailAction.kind + emailAction.email.id}
          action={emailAction}
          workspace={workspace}
          close={() => setEmailAction(null)}
          onDone={(notice) => {
            setEmailAction(null);
            setRevision((v) => v + 1);
            setMessage(notice);
          }}
        />
      )}
      {compose && (
        <Compose
          useSample={compose === "sample"}
          workspace={workspace}
          close={() => setCompose(null)}
          onSaved={(count, startTime, firstDueAt) => {
            setCompose(null);
            resetMailbox();
            setRevision((v) => v + 1);
            const confirmation = `${count} ${count === 1 ? "email" : "emails"} scheduled. Requested start: ${localTimestamp(startTime)}.`;
            setMessage(
              firstDueAt && Date.parse(firstDueAt) > startTime.getTime()
                ? `${confirmation} First delivery slot: ${localTimestamp(firstDueAt)}.`
                : confirmation,
            );
            actions.current?.focus();
          }}
        />
      )}
      {integrations && (
        <Dialog title="Integrations" close={() => setIntegrations(false)}>
          <div className="integration">
            <div className="integration-heading">
              <span className="integration-icon">
                <Hash size={23} />
              </span>
              <h3>Slack notifications</h3>
              <span
                className={user.slack_channel ? "pill sent" : "pill neutral"}
              >
                {user.slack_channel ? "Connected" : "Not connected"}
              </span>
            </div>
            <dl className="integration-details">
              <div>
                <dt>Trigger</dt>
                <dd>Sender reaches the hourly limit</dd>
              </div>
              <div>
                <dt>Destination</dt>
                <dd>
                  {user.slack_channel
                    ? [user.slack_team, user.slack_channel]
                        .filter(Boolean)
                        .join(" · ")
                    : "Choose a channel when you connect"}
                </dd>
              </div>
            </dl>
            {integrationError && (
              <p role="alert" className="form-error">
                {integrationError}
              </p>
            )}
            {user.slack_channel ? (
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    await api("/auth/slack", { method: "DELETE" });
                    await onUpdate();
                    setIntegrations(false);
                    setMessage("Slack disconnected.");
                  })
                }
              >
                Disconnect Slack
              </button>
            ) : (
              <a className="primary" href="/api/auth/slack">
                Connect Slack
                <ArrowUpRight size={16} />
              </a>
            )}
          </div>
          <section className="integration sender-accounts">
            <div className="integration-heading">
              <span className="sender-mark">
                <Mail size={20} />
              </span>
              <h3>Sender accounts</h3>
              <span className="account-count">{workspace.senders.length}</span>
            </div>
            <ul className="sender-list">
              {workspace.senders.map((sender) => (
                <li key={sender.id}>
                  <div>
                    <strong>{sender.name}</strong>
                    <small>{sender.email}</small>
                  </div>
                </li>
              ))}
            </ul>
            {!workspace.senders.length && <p>No senders configured.</p>}
          </section>
        </Dialog>
      )}
    </div>
  );
}
