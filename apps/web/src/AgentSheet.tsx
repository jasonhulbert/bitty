import { X } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Capability } from "./api.ts";
import { Character } from "./characters/Character.tsx";
import { FORMS } from "./characters/engine.ts";
import { faceOf, hueStyle, STARTERS } from "./participants.ts";
import { type Agent, supabase } from "./supabase.ts";

type Props = {
  /** The agent to change, or null to make a new one. */
  agent: Agent | null;
  workspaceId: string;
  capabilities: Capability[];
  /** Called when the sheet is done. `changed` is true if anything was saved or deleted. */
  onClose: (changed: boolean) => void;
};

const BLANK = {
  name: "",
  role: "",
  instructions: "",
  form: "bean",
  hue: 200,
  tools: ["files", "web"],
  listens: false,
};

/** Create or change an agent, in a sheet at the side of the workspace. */
export function AgentSheet({ agent, workspaceId, capabilities, onClose }: Props) {
  const [draft, setDraft] = useState(
    agent
      ? {
          name: agent.name,
          role: agent.role,
          instructions: agent.instructions,
          form: faceOf(agent).form as string,
          hue: agent.hue,
          tools: agent.tools,
          listens: agent.listens,
        }
      : BLANK,
  );
  const [error, setError] = useState("");
  const [deleting, setDeleting] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const set = (change: Partial<typeof draft>) => setDraft((current) => ({ ...current, ...change }));
  const face = faceOf({ ...draft } as Agent);

  useEffect(() => {
    dialog.current?.showModal?.();
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    const values = { ...draft, name: draft.name.trim(), role: draft.role.trim() };
    const { error } = agent
      ? await supabase.from("agents").update(values).eq("id", agent.id)
      : await supabase.from("agents").insert({ ...values, workspace_id: workspaceId });
    if (!error) return onClose(true);
    setError(
      error.code === "23505"
        ? "You already have an agent with that name."
        : "We couldn't save that. Try again.",
    );
  }

  async function remove() {
    if (!agent) return;
    if (!deleting) return setDeleting(true);
    const { error } = await supabase.from("agents").delete().eq("id", agent.id);
    if (error) setError("We couldn't delete that. Try again.");
    else onClose(true);
  }

  const toggle = (key: string) =>
    set({
      tools: draft.tools.includes(key)
        ? draft.tools.filter((tool) => tool !== key)
        : [...draft.tools, key],
    });

  return (
    <dialog ref={dialog} className="sheet" onClose={() => onClose(false)}>
      <form onSubmit={save} style={hueStyle(draft.hue)}>
        <header className="sheet-head">
          <h2>{agent ? "Edit agent" : "New agent"}</h2>
          <button
            type="button"
            className="icon-button"
            aria-label="Close"
            onClick={() => onClose(false)}
          >
            <X size={16} />
          </button>
        </header>

        <div className="sheet-body">
          <div className="sheet-hero">
            <Character form={face.form} hue={face.hue} mood="thinking" size={132} />
          </div>

          {!agent && (
            <div className="field">
              <span className="field-label">Start from</span>
              <div className="chips">
                {STARTERS.map((starter) => (
                  <button
                    key={starter.name}
                    type="button"
                    className="chip"
                    aria-pressed={draft.name === starter.name}
                    onClick={() => set(starter)}
                  >
                    {starter.role}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="field-row">
            <label className="field">
              <span className="field-label">Name</span>
              <input
                value={draft.name}
                onChange={(e) => set({ name: e.target.value.replace("@", "") })}
                maxLength={40}
                required
              />
            </label>
            <label className="field">
              <span className="field-label">Role</span>
              <input
                value={draft.role}
                onChange={(e) => set({ role: e.target.value })}
                maxLength={120}
                placeholder="Researcher"
              />
            </label>
          </div>

          <label className="field">
            <span className="field-label">Instructions</span>
            <textarea
              rows={6}
              value={draft.instructions}
              onChange={(e) => set({ instructions: e.target.value })}
              maxLength={8000}
              placeholder="What is it good at? How should it work?"
            />
          </label>

          <fieldset className="field">
            <legend className="field-label">Shape</legend>
            <div className="shapes">
              {FORMS.map((option) => (
                <button
                  key={option}
                  type="button"
                  className="shape"
                  aria-label={option}
                  aria-pressed={option === draft.form}
                  onClick={() => set({ form: option })}
                >
                  <Character form={option} hue={draft.hue} size={52} />
                </button>
              ))}
            </div>
          </fieldset>

          <label className="field">
            <span className="field-label">Color</span>
            <input
              type="range"
              className="hue-slider"
              min={0}
              max={359}
              value={draft.hue}
              onChange={(e) => set({ hue: Number(e.target.value) })}
            />
          </label>

          <fieldset className="field">
            <legend className="field-label">Can use</legend>
            <div className="options">
              {capabilities.map((capability) => (
                <label key={capability.key} className="option">
                  <input
                    type="checkbox"
                    checked={draft.tools.includes(capability.key)}
                    onChange={() => toggle(capability.key)}
                  />
                  <span>
                    <b>{capability.title}</b>
                    <small>{capability.description}</small>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <label className="option">
            <input
              type="checkbox"
              checked={draft.listens}
              onChange={(e) => set({ listens: e.target.checked })}
            />
            <span>
              <b>Listens in</b>
              <small>Reads its chats and speaks up when it has something useful to add.</small>
            </span>
          </label>

          {error && <p role="alert">{error}</p>}
        </div>

        <footer className="sheet-foot">
          {agent && (
            <button type="button" className="ghost-button danger" onClick={remove}>
              {deleting ? "Delete for good?" : "Delete"}
            </button>
          )}
          <span className="spacer" />
          <button type="button" className="button quiet" onClick={() => onClose(false)}>
            Cancel
          </button>
          <button type="submit" className="button" disabled={!draft.name.trim()}>
            {agent ? "Save" : "Create agent"}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
