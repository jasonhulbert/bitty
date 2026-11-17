import { useCallback, useEffect, useState } from "react";
import { Chat } from "./Chat.tsx";
import { type Session, supabase } from "./supabase.ts";

export function Workspace() {
  const [sessions, setSessions] = useState<Session[]>([]);
  // null means a new chat that has no session yet.
  const [activeId, setActiveId] = useState<string | null>(null);

  const loadSessions = useCallback(async () => {
    const { data } = await supabase
      .from("sessions")
      .select()
      .order("updated_at", { ascending: false });
    if (data) setSessions(data);
  }, []);

  useEffect(() => {
    loadSessions();
  }, [loadSessions]);

  /** The session is created when the first message is sent, so empty chats never pile up. */
  async function createSession() {
    const { data: workspace } = await supabase.from("workspaces").select("id").limit(1).single();
    if (!workspace) return null;
    const { data: session } = await supabase
      .from("sessions")
      .insert({ workspace_id: workspace.id })
      .select()
      .single();
    if (!session) return null;
    setActiveId(session.id);
    return session.id;
  }

  return (
    <div className="workspace">
      <nav aria-label="Chats">
        <button type="button" onClick={() => setActiveId(null)}>
          New chat
        </button>
        <ul>
          {sessions.map((session) => (
            <li key={session.id}>
              <button
                type="button"
                aria-current={session.id === activeId}
                onClick={() => setActiveId(session.id)}
              >
                {session.title || "New chat"}
              </button>
            </li>
          ))}
        </ul>
        <button type="button" className="link" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </nav>
      <Chat sessionId={activeId} createSession={createSession} onActivity={loadSessions} />
    </div>
  );
}
