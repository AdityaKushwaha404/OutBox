import { useEffect, useState } from "react";
import { Compose } from "./Compose";
import { Dialog } from "./components";
import { api, type Email, type EmailDraft, type Workspace } from "./types";

export type EmailAction = { kind: "edit" | "delete"; email: Email };

export function EmailActionDialog({
  action,
  workspace,
  close,
  onDone,
}: {
  action: EmailAction;
  workspace: Workspace;
  close: () => void;
  onDone: (message: string) => void;
}) {
  const { kind, email } = action;
  const [draft, setDraft] = useState<EmailDraft | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (kind !== "edit") return;
    const ctrl = new AbortController();
    void api<EmailDraft>(`/emails/${email.id}`, { signal: ctrl.signal })
      .then((current) => {
        if (current.status !== "scheduled")
          throw Error(
            "Delivery has already started. Close this dialog to return to the mailbox.",
          );
        setDraft(current);
      })
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(err.message);
      });
    return () => ctrl.abort();
  }, [kind, email.id]);

  async function remove() {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await api(`/emails/${email.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ version: email.version }),
      });
      onDone(
        email.status === "scheduled"
          ? "Scheduled email deleted. Delivery canceled."
          : "Email removed from your history.",
      );
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }
  if (kind === "edit" && draft) {
    return (
      <Compose
        editing={draft}
        workspace={workspace}
        useSample={false}
        close={close}
        onSaved={() => onDone("Changes saved to the scheduled email.")}
      />
    );
  }
  return (
    <Dialog
      title={kind === "edit" ? "Edit scheduled email" : "Delete email?"}
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="form-body">
        {kind === "delete" ? (
          <>
            <div className="delete-summary">
              <strong>{email.subject}</strong>
              <span>{email.recipient}</span>
            </div>
            <p>
              {email.status === "scheduled"
                ? "Deleting this email cancels its scheduled delivery."
                : "This removes the delivery record from your mailbox. Any delivered copy stays with the recipient."}
            </p>
          </>
        ) : (
          !error && <p role="status">Loading email…</p>
        )}
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
      </div>
      <div className="dialog-foot">
        <button className="secondary" disabled={busy} onClick={close}>
          {kind === "delete" ? "Cancel" : "Close"}
        </button>
        {kind === "delete" && (
          <button
            className="primary danger"
            disabled={busy}
            onClick={() => void remove()}
          >
            {busy ? "Deleting…" : "Delete email"}
          </button>
        )}
      </div>
    </Dialog>
  );
}
