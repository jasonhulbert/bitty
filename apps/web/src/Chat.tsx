import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";
import { sendMessage } from "./api.ts";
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
    setDraft(null);
    setError("");
    if (!sessionId) return;
    supabase
      .from("messages")
      .select()
      .eq("session_id", sessionId)
      .order("created_at")
      .then(({ data }) => {
        if (data && shown.current === sessionId) setMessages(data);
      });
  }, [sessionId]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when the content changes
  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  }, [messages, draft]);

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
      if (reply.type === "started") setMessages((list) => [...list, reply.message]);
      if (reply.type === "delta") setDraft((text) => (text ?? "") + reply.text);
      if (reply.type === "done") setMessages((list) => [...list, reply.message]);
      if (reply.type === "error") setError(reply.message);
    }).catch(() => {
      if (shown.current === target) setError("We lost the connection. Try sending that again.");
    });
    if (shown.current === target) setDraft(null);
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      submit();
    }
  }

  const empty = messages.length === 0 && draft === null;

  return (
    <main className="chat">
      <div className="messages">
        {empty && <p className="empty">What's on your mind?</p>}
        {messages.map((message) => (
          <p key={message.id} className={`message ${message.author}`}>
            {message.body}
          </p>
        ))}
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
        <button type="submit" disabled={!input.trim() || draft !== null}>
          Send
        </button>
      </form>
    </main>
  );
}
