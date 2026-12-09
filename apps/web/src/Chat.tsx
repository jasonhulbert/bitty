import {
  ArrowUp,
  Ellipsis,
  Folder,
  ListChecks,
  Menu,
  Pencil,
  Square,
  Trash2,
  UserPlus,
} from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { api } from "./api.ts";
import { Character } from "./characters/Character.tsx";
import { BITTY, hueStyle } from "./participants.ts";
import { RunView } from "./RunView.tsx";
import type { Agent } from "./supabase.ts";
import { mentionAt } from "./thread.ts";
import { ThreadContext } from "./threadContext.ts";
import { Orb, Popover } from "./ui.tsx";
import { useSession } from "./useSession.ts";

type Props = {
  sessionId: string | null;
  title: string;
  /** Every agent in the workspace. */
  agents: Agent[];
  /** The agents in this chat. */
  members: Agent[];
  /** Which side panel is open. */
  panel: "plan" | "files" | null;
  /** How far the plan has come, such as "2/5". Empty when there is no plan. */
  progress: string;
  createSession: () => Promise<string | null>;
  onToggleAgent: (agent: Agent) => void;
  onNewAgent: () => void;
  onAddStarters: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
  onPanel: (panel: "plan" | "files" | null) => void;
  onOpenFile: (path: string) => void;
  onMenu: () => void;
};

const IDEAS = [
  {
    title: "Build something",
    body: "Build a small command-line tool that turns a CSV file into a Markdown table. Include tests that run.",
  },
  {
    title: "Research a question",
    body: "Compare the three most popular open-source vector databases. I want a short report with sources and a recommendation.",
  },
  {
    title: "Plan a project",
    body: "Help me plan a migration of a mid-sized Express API to TypeScript. Break it into phases and flag the risks.",
  },
];

export function Chat(props: Props) {
  const { sessionId, title, agents, members, panel, createSession } = props;
  const { thread, busy, add } = useSession(sessionId);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [renaming, setRenaming] = useState(false);
  // Where the caret is in the message box, to find a mention being typed.
  const [caret, setCaret] = useState(0);
  // The highlighted mention suggestion. null when the list was dismissed.
  const [pick, setPick] = useState<number | null>(0);
  // Where to put the caret after the message box next changes.
  const moveTo = useRef<number | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  // True while the reader is at the bottom of the thread, so new text keeps it there.
  const pinned = useRef(true);

  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when another chat opens
  useEffect(() => {
    setError("");
    setRenaming(false);
    pinned.current = true;
    box.current?.focus();
  }, [sessionId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: follow the thread as it grows
  useEffect(() => {
    const view = scroller.current;
    if (view && pinned.current) view.scrollTop = view.scrollHeight;
  }, [thread]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after the message box changes
  useEffect(() => {
    if (moveTo.current === null) return;
    box.current?.setSelectionRange(moveTo.current, moveTo.current);
    moveTo.current = null;
  }, [input]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const body = input.trim();
    if (!body || busy || sending) return;
    setSending(true);
    setError("");
    try {
      const id = sessionId ?? (await createSession());
      if (!id) throw new Error("We couldn't start a new chat. Try again.");
      setInput("");
      pinned.current = true;
      add((await api.send(id, body)).message);
    } catch (failure) {
      setInput((current) => current || body);
      setError(failure instanceof Error ? failure.message : "Something went wrong. Try again.");
    }
    setSending(false);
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
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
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

  const context = useMemo(
    () => ({ agents, openFile: props.onOpenFile }),
    [agents, props.onOpenFile],
  );
  const empty = thread.length === 0;

  return (
    <main className="chat">
      <header className="bar">
        <button
          type="button"
          className="icon-button menu-button"
          aria-label="Chats"
          onClick={props.onMenu}
        >
          <Menu size={16} />
        </button>
        {renaming ? (
          <form className="bar-title" onSubmit={rename}>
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
        ) : (
          <h1 className="bar-title">{sessionId ? title || "New chat" : "New chat"}</h1>
        )}

        <Popover
          title="Agents in this chat"
          className="team-button"
          label={
            <>
              {members.length === 0 && <UserPlus size={15} />}
              {members.slice(0, 5).map((agent) => (
                <Orb key={agent.id} hue={agent.hue} />
              ))}
              <span>{members.length ? members.length : "Add agents"}</span>
            </>
          }
        >
          {(close) => (
            <div className="menu">
              <p className="menu-label">In this chat</p>
              {agents.map((agent) => (
                <label key={agent.id} className="menu-check">
                  <input
                    type="checkbox"
                    checked={members.includes(agent)}
                    onChange={() => props.onToggleAgent(agent)}
                  />
                  <Orb hue={agent.hue} />
                  <span>{agent.name}</span>
                  <small>{agent.role}</small>
                </label>
              ))}
              {agents.length === 0 && <p className="menu-empty">You have no agents yet.</p>}
              <button
                type="button"
                className="menu-item"
                onClick={() => {
                  close();
                  props.onNewAgent();
                }}
              >
                <UserPlus size={14} /> New agent
              </button>
            </div>
          )}
        </Popover>

        <button
          type="button"
          className="icon-button"
          title="Plan"
          aria-label="Plan"
          aria-pressed={panel === "plan"}
          onClick={() => props.onPanel(panel === "plan" ? null : "plan")}
        >
          <ListChecks size={16} />
          {props.progress && <span className="badge">{props.progress}</span>}
        </button>
        <button
          type="button"
          className="icon-button"
          title="Files"
          aria-label="Files"
          aria-pressed={panel === "files"}
          onClick={() => props.onPanel(panel === "files" ? null : "files")}
        >
          <Folder size={16} />
        </button>
        {sessionId && (
          <Popover title="More" className="icon-button" label={<Ellipsis size={16} />}>
            {(close) => (
              <div className="menu">
                <button
                  type="button"
                  className="menu-item"
                  onClick={() => {
                    close();
                    setRenaming(true);
                  }}
                >
                  <Pencil size={14} /> Rename
                </button>
                <DeleteItem onDelete={props.onDelete} />
              </div>
            )}
          </Popover>
        )}
      </header>

      <div
        className="thread"
        ref={scroller}
        onScroll={(e) => {
          const view = e.currentTarget;
          pinned.current = view.scrollHeight - view.scrollTop - view.clientHeight < 80;
        }}
      >
        <div className="thread-column">
          {empty && (
            <div className="welcome">
              <Character form={BITTY.form} hue={BITTY.hue} size={148} />
              <h2>What are we working on?</h2>
              <p>
                {members.length
                  ? "Tell Bitty what you need. It plans the work and hands it to your team."
                  : "Tell Bitty what you need. Add a team and it will share the work out."}
              </p>
              {agents.length === 0 && (
                <button type="button" className="button" onClick={props.onAddStarters}>
                  <UserPlus size={15} /> Add a starter team
                </button>
              )}
              <div className="ideas">
                {IDEAS.map((idea) => (
                  <button
                    key={idea.title}
                    type="button"
                    className="idea"
                    onClick={() => {
                      setInput(idea.body);
                      box.current?.focus();
                    }}
                  >
                    <b>{idea.title}</b>
                    <span>{idea.body}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <ThreadContext value={context}>
            {thread.map((item) =>
              item.kind === "user" ? (
                <p key={item.key} className="mine">
                  {item.message.body}
                </p>
              ) : (
                <RunView key={item.key} node={item.node} />
              ),
            )}
          </ThreadContext>
        </div>
      </div>

      <div className="composer-wrap">
        {error && (
          <p className="composer-error" role="alert">
            {error}
          </p>
        )}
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
                  <Orb hue={agent.hue} />
                  {agent.name}
                  <small>{agent.role}</small>
                </button>
              ))}
            </div>
          )}
          <textarea
            ref={box}
            aria-label="Message"
            placeholder={members.length ? "Ask Bitty, or @ an agent" : "Ask Bitty"}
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
          {busy ? (
            <button
              type="button"
              className="send"
              aria-label="Stop"
              title="Stop"
              onClick={() => sessionId && api.stop(sessionId).catch(() => {})}
            >
              <Square size={13} fill="currentColor" />
            </button>
          ) : (
            <button
              type="submit"
              className="send"
              aria-label="Send"
              title="Send"
              disabled={!input.trim() || sending}
            >
              <ArrowUp size={16} />
            </button>
          )}
        </form>
      </div>
    </main>
  );
}

/** Deleting a chat takes two clicks. */
function DeleteItem({ onDelete }: { onDelete: () => void }) {
  const [sure, setSure] = useState(false);
  return (
    <button
      type="button"
      className="menu-item danger"
      onClick={() => (sure ? onDelete() : setSure(true))}
    >
      <Trash2 size={14} /> {sure ? "Delete for good?" : "Delete"}
    </button>
  );
}
