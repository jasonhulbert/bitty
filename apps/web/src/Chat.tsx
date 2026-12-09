import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { loadSteps, type Step, sendMessage, stopRun } from "./api.ts";
import { Character } from "./characters/Character.tsx";
import type { Mood } from "./characters/engine.ts";
import { Markdown } from "./Markdown.tsx";
import { BITTY, faceOf, hueStyle } from "./participants.ts";
import { mentionAt, parts } from "./reply.ts";
import { type Agent, type Message, supabase } from "./supabase.ts";

type Props = {
  sessionId: string | null;
  title: string;
  /** Every agent in the workspace. */
  agents: Agent[];
  /** The agents in this chat. */
  members: Agent[];
  createSession: () => Promise<string | null>;
  onActivity: () => void;
  onAddAgent: (agentId: string) => void;
  onRemoveAgent: (agentId: string) => void;
  onRename: (title: string) => void;
  onDelete: () => void;
};

/** A reply that is still being written. */
type Live = {
  /** null until the service has started the run. */
  runId: string | null;
  /** The agent writing. null is the default assistant. */
  agentId: string | null;
  text: string;
  steps: Step[];
  /** What the character writing the reply is doing. */
  mood: Mood;
};

/** Joins two lists, keeping one of each id. */
const byId = <T extends { id: string }>(a: T[], b: T[]) => [
  ...new Map([...a, ...b].map((item) => [item.id, item])).values(),
];

const oldestFirst = (a: Message, b: Message) => a.created_at.localeCompare(b.created_at);

export function Chat(props: Props) {
  const { sessionId, title, agents, members, createSession, onActivity } = props;
  const [messages, setMessages] = useState<Message[]>([]);
  // Finished tool calls, for every saved reply on screen.
  const [steps, setSteps] = useState<Step[]>([]);
  // Replies in progress, by chat. They keep streaming while another chat is open.
  const [live, setLive] = useState<Record<string, Live>>({});
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  // Where the caret is in the message box, to find a mention being typed.
  const [caret, setCaret] = useState(0);
  // The highlighted mention suggestion. null when the list was dismissed.
  const [pick, setPick] = useState<number | null>(0);
  // The session on screen. Finished replies for any other session are not added to it.
  const shown = useRef(sessionId);
  // A session this component just created. Its messages are already on screen.
  const created = useRef<string | null>(null);
  // True while a new chat is being created for a first message.
  const starting = useRef(false);
  // Where to put the caret after the message box next changes.
  const moveTo = useRef<number | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    shown.current = sessionId;
    setRenaming(false);
    setDeleting(false);
    if (sessionId && sessionId === created.current) {
      created.current = null;
      return;
    }
    setMessages([]);
    setSteps([]);
    setError("");
    if (!sessionId) return;
    supabase
      .from("messages")
      .select()
      .eq("session_id", sessionId)
      .order("created_at")
      .then(async ({ data }) => {
        if (!data || shown.current !== sessionId) return;
        // A reply can finish while this loads, so keep anything already added.
        setMessages((list) => byId(data, list).sort(oldestFirst));
        const found = await loadSteps(data.flatMap((m) => (m.run_id ? [m.run_id] : [])));
        if (shown.current === sessionId) setSteps((list) => byId(found, list));
      });
  }, [sessionId]);

  const entry = sessionId ? live[sessionId] : undefined;
  // Once a reply is saved it shows as a message, so its draft is hidden.
  const draft = entry && !messages.some((m) => m.run_id && m.run_id === entry.runId) ? entry : null;

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the content changes
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [messages, steps, draft]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after the message box changes
  useEffect(() => {
    if (moveTo.current === null) return;
    box.current?.setSelectionRange(moveTo.current, moveTo.current);
    moveTo.current = null;
  }, [input]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const body = input.trim();
    if (!body || entry || starting.current) return;

    let id = sessionId;
    if (!id) {
      starting.current = true;
      id = await createSession();
      starting.current = false;
      if (!id) {
        setError("We couldn't start a new chat. Try again.");
        return;
      }
      created.current = id;
      shown.current = id;
    }
    setInput("");
    setError("");

    const target = id;
    const change = (next: Partial<Live>) =>
      setLive((all) => {
        const current = all[target];
        return current ? { ...all, [target]: { ...current, ...next } } : all;
      });
    setLive((all) => ({
      ...all,
      [target]: { runId: null, agentId: null, text: "", steps: [], mood: "thinking" },
    }));

    let text = "";
    const used: Step[] = [];
    await sendMessage(target, body, (reply) => {
      const onScreen = shown.current === target;
      if (reply.type === "started") {
        onActivity();
        change({ runId: reply.runId, agentId: reply.agentId });
        if (onScreen) setMessages((list) => byId(list, [reply.message]));
      }
      if (reply.type === "delta") {
        text += reply.text;
        change({ text, mood: "writing" });
      }
      if (reply.type === "tool") {
        used.push(reply.step);
        change({ steps: [...used], mood: "tool" });
      }
      if (reply.type === "done" || reply.type === "stopped") {
        const { message } = reply;
        if (message && onScreen) {
          setMessages((list) => byId(list, [message]));
          setSteps((list) => byId(list, used));
        }
      }
      if (reply.type === "error" && onScreen) setError(reply.message);
    }).catch(() => {
      if (shown.current === target) setError("We lost the connection. Try sending that again.");
    });
    setLive(({ [target]: _, ...rest }) => rest);
  }

  const mention = mentionAt(input, caret);
  const suggestions =
    mention && pick !== null
      ? members.filter((agent) => agent.name.toLowerCase().startsWith(mention.query))
      : [];

  function choose(agent: Agent) {
    if (!mention) return;
    const before = `${input.slice(0, mention.start)}@${agent.name} `;
    moveTo.current = before.length;
    setInput(before + input.slice(caret));
    setCaret(before.length);
    box.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    const chosen = suggestions[pick ?? 0];
    if (chosen) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (move) {
        event.preventDefault();
        setPick(((pick ?? 0) + move + suggestions.length) % suggestions.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        choose(chosen);
        return;
      }
      if (event.key === "Escape") {
        setPick(null);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const next = new FormData(event.currentTarget).get("title")?.toString().trim();
    if (next && next !== title) props.onRename(next);
    setRenaming(false);
  }

  const empty = messages.length === 0 && !draft;
  const available = agents.filter((agent) => !members.includes(agent));

  /** One reply: the character, its name, and what it wrote with its tool calls in place. */
  const reply = (
    key: string,
    agentId: string | null,
    isAgent: boolean,
    body: string,
    used: Step[],
    doing?: Mood,
  ) => {
    const face = isAgent ? faceOf(agents.find((agent) => agent.id === agentId)) : BITTY;
    const pieces = parts(body, used);
    return (
      <article key={key} style={hueStyle(face.hue)}>
        <Character form={face.form} hue={face.hue} mood={doing ?? "idle"} size={60} />
        <div>
          <p className="name">{face.name}</p>
          {pieces.map((piece, index) =>
            "step" in piece ? (
              <p key={piece.step.id} className="step">
                <b>{piece.step.title}</b> {piece.step.summary}
              </p>
            ) : (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: the pieces of a reply keep their order
                key={index}
                className={doing && index === pieces.length - 1 ? "body typing" : "body"}
              >
                <Markdown text={piece.text} />
              </div>
            ),
          )}
          {doing && !("text" in (pieces.at(-1) ?? {})) && <p className="thinking">Thinking</p>}
        </div>
      </article>
    );
  };

  return (
    <main className="chat">
      {(agents.length > 0 || sessionId) && (
        <header>
          {!sessionId && <strong>New chat</strong>}
          {sessionId && !renaming && (
            <button
              type="button"
              className="rename"
              title="Rename this chat"
              onClick={() => setRenaming(true)}
            >
              {title || "New chat"}
            </button>
          )}
          {sessionId && renaming && (
            <form className="rename" onSubmit={rename}>
              <input
                // biome-ignore lint/a11y/noAutofocus: the user just asked to rename
                autoFocus
                name="title"
                aria-label="Chat name"
                defaultValue={title}
                maxLength={80}
                onFocus={(e) => e.currentTarget.select()}
                onBlur={(e) => e.currentTarget.form?.requestSubmit()}
                onKeyDown={(e) => e.key === "Escape" && setRenaming(false)}
              />
            </form>
          )}
          {members.map((agent) => (
            <span key={agent.id} className="chip" style={hueStyle(agent.hue)}>
              <button
                type="button"
                title={`Mention ${agent.name}`}
                onClick={() => {
                  setInput((text) => `${text}@${agent.name} `);
                  box.current?.focus();
                }}
              >
                <span className="orb" />
                {agent.name}
              </button>
              <button
                type="button"
                aria-label={`Remove ${agent.name} from this chat`}
                onClick={() => props.onRemoveAgent(agent.id)}
              >
                ×
              </button>
            </span>
          ))}
          {available.length > 0 && (
            <select
              aria-label="Add an agent to this chat"
              value=""
              onChange={(e) => props.onAddAgent(e.target.value)}
            >
              <option value="">Add an agent</option>
              {available.map((agent) => (
                <option key={agent.id} value={agent.id}>
                  {agent.name}
                </option>
              ))}
            </select>
          )}
          {sessionId && !deleting && (
            <button type="button" className="link" onClick={() => setDeleting(true)}>
              Delete
            </button>
          )}
          {sessionId && deleting && (
            <span className="confirm">
              Delete this chat for good?
              <button type="button" className="danger" onClick={props.onDelete}>
                Delete
              </button>
              <button type="button" className="link" onClick={() => setDeleting(false)}>
                Keep it
              </button>
            </span>
          )}
        </header>
      )}
      <div className="thread">
        {empty && (
          <div className="empty">
            <Character form={BITTY.form} hue={BITTY.hue} size={220} />
            <p>What's on your mind?</p>
          </div>
        )}
        {messages.map((message) =>
          message.author === "user" ? (
            <p key={message.id} className="mine">
              {message.body}
            </p>
          ) : (
            reply(
              message.id,
              message.agent_id,
              message.author === "agent",
              message.body,
              steps.filter((step) => step.runId === message.run_id),
            )
          ),
        )}
        {draft &&
          reply(
            "draft",
            draft.agentId,
            draft.agentId !== null,
            draft.text,
            draft.steps,
            draft.mood,
          )}
        {error && <p role="alert">{error}</p>}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={submit}>
        {suggestions.length > 0 && (
          <div className="mentions">
            {suggestions.map((agent, index) => (
              <button
                key={agent.id}
                type="button"
                className="mention"
                tabIndex={-1}
                data-active={index === pick}
                style={hueStyle(agent.hue)}
                // Keeps the caret in the message box.
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(agent)}
              >
                <span className="orb" />
                {agent.name}
              </button>
            ))}
          </div>
        )}
        <textarea
          ref={box}
          aria-label="Message"
          placeholder={members.length ? "Message Bitty, or @ an agent" : "Message Bitty"}
          rows={1}
          value={input}
          onChange={(e) => {
            setInput(e.target.value);
            setCaret(e.target.selectionStart);
            setPick(0);
          }}
          onSelect={(e) => setCaret(e.currentTarget.selectionStart)}
          onKeyDown={onKeyDown}
        />
        {entry ? (
          <button
            type="button"
            disabled={!entry.runId}
            onClick={() => entry.runId && stopRun(entry.runId)}
          >
            Stop
          </button>
        ) : (
          <button type="submit" disabled={!input.trim()}>
            Send
          </button>
        )}
      </form>
    </main>
  );
}
