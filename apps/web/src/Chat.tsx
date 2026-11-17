import { type FormEvent, Fragment, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { loadSteps, type Step, sendMessage, stopRun } from "./api.ts";
import { type Message, supabase } from "./supabase.ts";

type Props = {
  sessionId: string | null;
  createSession: () => Promise<string | null>;
  onActivity: () => void;
};

export function Chat({ sessionId, createSession, onActivity }: Props) {
  const [messages, setMessages] = useState<Message[]>([]);
  // The reply being written right now. null when nothing is streaming.
  const [draft, setDraft] = useState<string | null>(null);
  // Finished tool calls, for every reply on screen.
  const [steps, setSteps] = useState<Step[]>([]);
  // The reply in progress, so it can be stopped.
  const [runId, setRunId] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [error, setError] = useState("");
  // The session on screen. Stream events for any other session are ignored.
  const shown = useRef(sessionId);
  // A session this component just created. Its messages are already on screen.
  const created = useRef<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    shown.current = sessionId;
    if (sessionId && sessionId === created.current) return;
    setMessages([]);
    setSteps([]);
    setDraft(null);
    setError("");
    if (!sessionId) return;
    supabase
      .from("messages")
      .select()
      .eq("session_id", sessionId)
      .order("created_at")
      .then(async ({ data }) => {
        if (!data || shown.current !== sessionId) return;
        setMessages(data);
        const found = await loadSteps(data.flatMap((m) => (m.run_id ? [m.run_id] : [])));
        if (shown.current === sessionId) setSteps(found);
      });
  }, [sessionId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the content changes
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [messages, steps, draft]);

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    const body = input.trim();
    if (!body || draft !== null) return;
    setInput("");
    setError("");
    setDraft("");

    let id = sessionId;
    if (!id) {
      id = await createSession();
      created.current = id;
      shown.current = id;
    }
    if (!id) {
      setDraft(null);
      setError("We couldn't start a new chat. Try again.");
      return;
    }

    const target = id;
    await sendMessage(target, body, (reply) => {
      if (reply.type === "started") onActivity();
      if (shown.current !== target) return;
      if (reply.type === "started") {
        setRunId(reply.runId);
        setMessages((list) => [...list, reply.message]);
      }
      if (reply.type === "delta") setDraft((text) => (text ?? "") + reply.text);
      if (reply.type === "tool") setSteps((list) => [...list, reply.step]);
      if (reply.type === "done" || reply.type === "stopped") {
        const { message } = reply;
        if (message) setMessages((list) => [...list, message]);
      }
      if (reply.type === "error") setError(reply.message);
    }).catch(() => {
      if (shown.current === target) setError("We lost the connection. Try sending that again.");
    });
    if (shown.current === target) {
      setDraft(null);
      setRunId(null);
    }
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  const empty = messages.length === 0 && draft === null;
  const stepsFor = (id: string | null) =>
    steps
      .filter((step) => step.runId === id)
      .map((step) => (
        <p key={step.id} className="step">
          <strong>{step.title}</strong> {step.summary}
        </p>
      ));
  const saved = new Set(messages.map((message) => message.run_id));

  return (
    <main className="chat">
      <div className="messages">
        {empty && <p className="empty">What's on your mind?</p>}
        {messages.map((message) => (
          <Fragment key={message.id}>
            {message.run_id && stepsFor(message.run_id)}
            <p className={`message ${message.author}`}>{message.body}</p>
          </Fragment>
        ))}
        {runId && !saved.has(runId) && stepsFor(runId)}
        {draft !== null && <p className="message assistant">{draft || "…"}</p>}
        {error && <p role="alert">{error}</p>}
        <div ref={end} />
      </div>
      <form onSubmit={submit}>
        <textarea
          aria-label="Message"
          placeholder="Message Bitty"
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={onKeyDown}
        />
        {runId ? (
          <button type="button" onClick={() => stopRun(runId)}>
            Stop
          </button>
        ) : (
          <button type="submit" disabled={!input.trim() || draft !== null}>
            Send
          </button>
        )}
      </form>
    </main>
  );
}
