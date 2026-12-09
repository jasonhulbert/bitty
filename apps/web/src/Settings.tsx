import { Plug, Trash2, X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { api, type Connection } from "./api.ts";

/** Workspace settings: the connections agents can use. */
export function Settings({ onClose }: { onClose: (changed: boolean) => void }) {
  const [connections, setConnections] = useState<Connection[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const changed = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal?.();
    api.connections().then(setConnections, () => {});
  }, []);

  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true);
    setError("");
    try {
      const saved = await api.addConnection({
        name: values.name ?? "",
        url: values.url ?? "",
        token: values.token ?? "",
      });
      setConnections((list) => [...list, saved]);
      changed.current = true;
      form.reset();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : "We couldn't save that.");
    }
    setBusy(false);
  }

  async function remove(id: string) {
    await api.removeConnection(id).catch(() => {});
    setConnections((list) => list.filter((connection) => connection.id !== id));
    changed.current = true;
  }

  return (
    <dialog ref={dialog} className="dialog" onClose={() => onClose(changed.current)}>
      <header className="sheet-head">
        <h2>Settings</h2>
        <button
          type="button"
          className="icon-button"
          aria-label="Close"
          onClick={() => onClose(changed.current)}
        >
          <X size={16} />
        </button>
      </header>
      <div className="sheet-body">
        <div>
          <h3 className="section-title">Connections</h3>
          <p className="section-note">
            Connect a service, such as GitHub or Linear, so your agents can use it. Bitty works with
            any remote MCP server. Choose which agents may use a connection when you edit them.
          </p>
        </div>
        {connections.length > 0 && (
          <ul className="connections">
            {connections.map((connection) => (
              <li key={connection.id}>
                <Plug size={15} />
                <span>
                  <b>{connection.name}</b>
                  <small>{connection.url}</small>
                </span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove ${connection.name}`}
                  onClick={() => remove(connection.id)}
                >
                  <Trash2 size={15} />
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="connection-form" onSubmit={add}>
          <div className="field-row">
            <label className="field">
              <span className="field-label">Name</span>
              <input name="name" placeholder="github" maxLength={32} required />
            </label>
            <label className="field grow">
              <span className="field-label">Server address</span>
              <input name="url" type="url" placeholder="https://…" required />
            </label>
          </div>
          <label className="field">
            <span className="field-label">Access token, if the service needs one</span>
            <input name="token" type="password" autoComplete="off" />
          </label>
          {error && <p role="alert">{error}</p>}
          <div>
            <button type="submit" className="button" disabled={busy}>
              Add connection
            </button>
          </div>
        </form>
      </div>
    </dialog>
  );
}
