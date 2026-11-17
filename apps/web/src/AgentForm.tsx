import { type FormEvent, useEffect, useRef, useState } from "react";
import type { ToolChoice } from "./api.ts";
import { Character } from "./characters/Character.tsx";
import { FORMS } from "./characters/engine.ts";
import { faceOf, hueStyle } from "./participants.ts";
import { type Agent, supabase } from "./supabase.ts";

type Props = {
  /** The agent to change, or null to make a new one. */
  agent: Agent | null;
  workspaceId: string;
  tools: ToolChoice[];
  /** Called when the form is done. `changed` is true if anything was saved or deleted. */
  onClose: (changed: boolean) => void;
};

export function AgentForm({ agent, workspaceId, tools, onClose }: Props) {
  const [name, setName] = useState(agent?.name ?? "");
  const [instructions, setInstructions] = useState(agent?.instructions ?? "");
  const [hue, setHue] = useState(agent?.hue ?? 228);
  const [form, setForm] = useState(agent ? faceOf(agent).form : "bean");
  const [allowed, setAllowed] = useState(agent?.tools ?? tools.map((tool) => tool.name));
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    dialog.current?.showModal?.();
  }, []);

  async function save(event: FormEvent) {
    event.preventDefault();
    const values = { name: name.trim(), instructions, hue, form, tools: allowed };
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
    const { error } = await supabase.from("agents").delete().eq("id", agent.id);
    if (error) setError("We couldn't delete that. Try again.");
    else onClose(true);
  }

  const toggle = (tool: string) =>
    setAllowed((list) => (list.includes(tool) ? list.filter((t) => t !== tool) : [...list, tool]));

  return (
    <dialog ref={dialog} className="agent-form" onClose={() => onClose(false)}>
      <form onSubmit={save}>
        <h2>{agent ? "Edit agent" : "New agent"}</h2>
        <label>
          Name
          <input
            value={name}
            onChange={(e) => setName(e.target.value.replace("@", ""))}
            maxLength={40}
            required
          />
        </label>
        <label>
          What should it do?
          <textarea
            rows={5}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            maxLength={8000}
            placeholder="Describe its job and how it should talk."
          />
        </label>
        <fieldset className="shapes" style={hueStyle(hue)}>
          <legend>Shape</legend>
          {FORMS.map((option) => (
            <button
              key={option}
              type="button"
              aria-label={option}
              aria-pressed={option === form}
              onClick={() => setForm(option)}
            >
              <Character
                form={option}
                hue={hue}
                mood={option === form ? "thinking" : "idle"}
                size={64}
              />
            </button>
          ))}
        </fieldset>
        <label>
          Color
          <span className="hue" style={hueStyle(hue)}>
            <span className="orb" />
            <input
              type="range"
              min={0}
              max={359}
              value={hue}
              onChange={(e) => setHue(Number(e.target.value))}
            />
          </span>
        </label>
        {tools.length > 0 && (
          <fieldset className="tools">
            <legend>Can use</legend>
            {tools.map((tool) => (
              <label key={tool.name} className="check">
                <input
                  type="checkbox"
                  checked={allowed.includes(tool.name)}
                  onChange={() => toggle(tool.name)}
                />
                {tool.title}
              </label>
            ))}
          </fieldset>
        )}
        {error && <p role="alert">{error}</p>}
        <div className="actions">
          {agent && (
            <button type="button" className="link" onClick={remove}>
              Delete
            </button>
          )}
          <button type="button" onClick={() => onClose(false)}>
            Cancel
          </button>
          <button type="submit" className="primary" disabled={!name.trim()}>
            Save
          </button>
        </div>
      </form>
    </dialog>
  );
}
