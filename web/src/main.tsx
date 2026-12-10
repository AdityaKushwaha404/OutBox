import { useCallback, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowUpRight, Mail, Send } from "lucide-react";
import "@fontsource-variable/dm-sans";
import "./styles.css";
import { Brand, Notice, State } from "./components";
import { Dashboard } from "./Dashboard";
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
    );
  return (
    <main className="login">
      <header>
        <Brand />
      </header>
      <section className="login-panel">
        <div className="login-copy">
          <h1>
            Your email
            <br />
            workspace.
          </h1>
          <p>
            Sign in to schedule emails, choose your sender, and follow every
            delivery.
          </p>
          {message && <Notice text={message} dismiss={() => setMessage("")} />}
          <a className="google" href="/api/auth/google">
            <span aria-hidden="true" className="google-letter">
              G
            </span>
            Continue with Google
            <ArrowUpRight size={17} />
          </a>
        </div>
        <div className="post-art" aria-hidden="true">
          <div className="postmark">
            <Send size={24} />
          </div>
          <div className="letter">
            <span className="letter-mark">
              <Mail size={24} />
            </span>
            <i />
            <i />
            <i />
          </div>
          <div className="envelope">
            <div />
          </div>
          <div className="post-lines">
            <i />
            <i />
            <i />
          </div>
        </div>
      </section>
    </main>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
