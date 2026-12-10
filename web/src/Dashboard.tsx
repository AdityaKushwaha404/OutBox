import { useEffect, useRef, useState } from "react";
import {
  Activity,
  ArrowUpRight,
  CalendarClock,
  ChevronLeft,
  ChevronRight,
  CircleUserRound,
  Inbox,
  Layers2,
  LogOut,
  Plus,
  Search,
  Send,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { Brand, Dialog, EmailTable, Notice, State } from "./components";
import { Compose } from "./Compose";
import { api, type EmailPage, type Workspace, type View } from "./types";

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
  const [compose, setCompose] = useState(false);
  const [integrations, setIntegrations] = useState(false);
  const [result, setResult] = useState<EmailPage | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const actions = useRef<HTMLButtonElement>(null);
  const user = workspace.user;
  useEffect(() => {
    const id = setTimeout(() => {
      setQuery(input.trim());
      setPage(1);
    }, 250);
    return () => clearTimeout(id);
  }, [input]);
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
        setError("");
      } catch (err) {
        if (!ctrl.signal.aborted) setError((err as Error).message);
      } finally {
        inFlight = false;
      }
      if (!ctrl.signal.aborted && !document.hidden) timer = setTimeout(load, 2000);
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
    setView(next);
    setPage(1);
    setInput("");
    setQuery("");
  }
  async function action(fn: () => Promise<void>) {
    setBusy(true);
    try {
      await fn();
    } catch (err) {
      setMessage((err as Error).message);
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
  return (
    <div className="shell">
      <aside className="sidebar">
        <Brand />
        <div className="nav-group">
          <span className="nav-label">Workspace</span>
          <button
            className="nav-item active"
            onClick={() => switchView("scheduled")}
          >
            <Inbox />
            Mailbox
          </button>
          <button className="nav-item" onClick={() => setIntegrations(true)}>
            <Layers2 />
            Integrations
          </button>
          {workspace.queueAdmin && (
            <a
              className="nav-item"
              href="/ops/queues"
              target="_blank"
              rel="noreferrer"
            >
              <Activity />
              Queue monitor
              <ArrowUpRight size={14} />
            </a>
          )}
        </div>
        <div className="sidebar-foot">
          <span className="connection-dot" />
          Ethereal workspace
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="crumb">
            <span>Workspace</span>
            <ChevronRight size={14} />
            Mailbox
          </div>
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
        </header>
        <main className="content">
          {message && <Notice text={message} dismiss={() => setMessage("")} />}
          <div className="title-row">
            <div>
              <h1>Mailbox</h1>
              <p>Schedule emails and track their delivery.</p>
            </div>
            <button
              ref={actions}
              className="primary compose-button"
              onClick={() => setCompose(true)}
            >
              <Plus size={19} />
              Compose new email
            </button>
          </div>
          <section className="mail-panel" aria-label="Mailbox">
            <div className="toolbar">
              <div className="tabs" aria-label="Email views">
                <button
                  aria-pressed={view === "scheduled"}
                  className={view === "scheduled" ? "selected" : ""}
                  onClick={() => switchView("scheduled")}
                >
                  <CalendarClock size={16} />
                  Scheduled emails
                </button>
                <button
                  aria-pressed={view === "sent"}
                  className={view === "sent" ? "selected" : ""}
                  onClick={() => switchView("sent")}
                >
                  <Send size={16} />
                  Sent emails
                </button>
              </div>
              <div className="search">
                <Search size={16} />
                <input
                  aria-label="Search emails"
                  placeholder="Search emails…"
                  value={input}
                  maxLength={200}
                  onChange={(e) => setInput(e.target.value)}
                />
                {input && (
                  <button
                    aria-label="Clear search"
                    onClick={() => setInput("")}
                  >
                    <X size={14} />
                  </button>
                )}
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
              <EmailTable items={result.items} view={view} />
            ) : (
              <State
                kind="empty"
                label={
                  query
                    ? "No matching emails"
                    : view === "scheduled"
                      ? "No scheduled emails yet"
                      : "No sent emails yet"
                }
              >
                <p>
                  {query
                    ? "Try another recipient or subject."
                    : view === "scheduled"
                      ? "Compose an email and choose when it should go out."
                      : "Completed deliveries and failed attempts will appear here."}
                </p>
              </State>
            )}
            {result && !error && (
              <footer className="table-foot">
                <span>
                  {result.total.toLocaleString()}{" "}
                  {result.total === 1 ? "email" : "emails"}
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
      </div>
      {compose && (
        <Compose
          workspace={workspace}
          close={() => setCompose(false)}
          onSaved={(count) => {
            setCompose(false);
            switchView("scheduled");
            setRevision((v) => v + 1);
            setMessage(
              count + " " + (count === 1 ? "email" : "emails") + " scheduled.",
            );
            actions.current?.focus();
          }}
        />
      )}
      {integrations && (
        <Dialog title="Integrations" close={() => setIntegrations(false)}>
          <div className="integration">
            <span className="integration-icon">
              <SlidersHorizontal size={23} />
            </span>
            <h3>Slack notifications</h3>
            <p>
              {user.slack_channel
                ? "Connected to " + user.slack_team + " · " + user.slack_channel
                : "Choose a Slack channel to receive an alert when a sender reaches its hourly limit."}
            </p>
            {user.slack_channel ? (
              <button
                className="secondary"
                disabled={busy}
                onClick={() =>
                  void action(async () => {
                    await api("/auth/slack", { method: "DELETE" });
                    await onUpdate();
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
        </Dialog>
      )}
    </div>
  );
}
