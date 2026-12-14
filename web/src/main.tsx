import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/dm-sans";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./styles.css";
import { Notice, State } from "./components";
import { Dashboard } from "./Dashboard";
import { ClockProvider } from "./time";
import { api, type Session } from "./types";
const messages: Record<string, string> = {
  "google-setup":
    "Google sign-in is waiting for the workspace administrator to configure OAuth.",
  "google-error": "Google sign-in did not finish. Please try again.",
  "slack-setup":
    "Slack is waiting for the workspace administrator to configure OAuth.",
  "slack-error": "Slack could not connect. Open Integrations to try again.",
  "slack-connected":
    "Slack connected. Rate limit alerts will appear in your chosen channel.",
};
const feedback =
  messages[new URLSearchParams(location.search).get("auth") || ""] || "";
if (feedback) history.replaceState(null, "", location.pathname);
function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState(feedback);
  const refresh = useCallback(async () => {
    setSession(await api<Session>("/session"));
    setError("");
  }, []);
  useEffect(() => {
    void refresh().catch((err) => setError(err.message));
    const expire = () => {
      setSession({ user: null });
      setMessage("Your session expired. Sign in to continue.");
    };
    window.addEventListener("outbox:expired", expire);
    return () => window.removeEventListener("outbox:expired", expire);
  }, [refresh]);
  if (error)
    return (
      <State kind="error" label={error}>
        <button
          className="secondary"
          onClick={() => void refresh().catch((err) => setError(err.message))}
        >
          Retry connection
        </button>
      </State>
    );
  if (!session) return <State kind="loading" label="Opening workspace…" />;
  if (session.user)
    return (
      <ClockProvider>
        <Dashboard
          workspace={session}
          message={message}
          setMessage={setMessage}
          onUpdate={refresh}
          onLogout={() => {
            setSession({ user: null });
            setMessage("");
          }}
        />
      </ClockProvider>
    );
  return (
    <main className="login">
      <section className="login-card" aria-labelledby="login-title">
        <header className="login-header">
          <span className="brand">
            Outbox<span className="brand-dot">.</span>
          </span>
        </header>
        <h1 id="login-title">
          Schedule your <em>emails.</em>
        </h1>
        <p className="login-description">
          Choose when to send a batch, set the time between emails, and track
          each delivery in your mailbox.
        </p>
        {message && <Notice text={message} dismiss={() => setMessage("")} />}
        <a className="google" href="/api/auth/google">
          Continue with Google
        </a>
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
