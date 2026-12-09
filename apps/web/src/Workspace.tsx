import { useCallback, useEffect, useState } from "react";
import { AgentForm } from "./AgentForm.tsx";
import { loadTools, type ToolChoice } from "./api.ts";
import { Chat } from "./Chat.tsx";
import { hueStyle } from "./participants.ts";
import { type Agent, type Session, supabase } from "./supabase.ts";

type SessionWithAgents = Session & { session_agents: { agent_id: string }[] };

export function Workspace() {
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionWithAgents[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [tools, setTools] = useState<ToolChoice[]>([]);
  // null means a new chat that has no session yet.
  const [activeId, setActiveId] = useState<string | null>(null);
  // The agent form: an agent to edit, "new", or closed.
  const [editing, setEditing] = useState<Agent | "new" | null>(null);

  const loadSessions = useCallback(async () => {
    const { data } = await supabase
      .from("sessions")
      .select("*, session_agents (agent_id)")
      .order("updated_at", { ascending: false });
    if (data) setSessions(data);
  }, []);

  const loadAgents = useCallback(async () => {
    const { data } = await supabase.from("agents").select().order("name");
    if (data) setAgents(data);
  }, []);

  useEffect(() => {
    loadSessions();
    loadAgents();
    loadTools().then(setTools);
    supabase
      .from("workspaces")
      .select("id")
      .limit(1)
      .single()
      .then(({ data }) => setWorkspaceId(data?.id ?? null));
  }, [loadSessions, loadAgents]);

  /** The session is created when it is first needed, so empty chats never pile up. */
  async function createSession() {
    if (!workspaceId) return null;
    const { data: session } = await supabase
      .from("sessions")
      .insert({ workspace_id: workspaceId })
      .select()
      .single();
    if (!session) return null;
    setActiveId(session.id);
    return session.id;
  }

  async function addAgent(agentId: string) {
    const sessionId = activeId ?? (await createSession());
    if (!sessionId || !workspaceId) return;
    await supabase
      .from("session_agents")
      .insert({ workspace_id: workspaceId, session_id: sessionId, agent_id: agentId });
    loadSessions();
  }

  async function removeAgent(agentId: string) {
    if (!activeId) return;
    await supabase
      .from("session_agents")
      .delete()
      .eq("session_id", activeId)
      .eq("agent_id", agentId);
    loadSessions();
  }

  async function renameSession(title: string) {
    if (!activeId) return;
    await supabase.from("sessions").update({ title }).eq("id", activeId);
    loadSessions();
  }

  async function deleteSession() {
    if (!activeId) return;
    await supabase.from("sessions").delete().eq("id", activeId);
    setActiveId(null);
    loadSessions();
  }

  const agentsIn = (session: SessionWithAgents | undefined) =>
    agents.filter((agent) => session?.session_agents.some((row) => row.agent_id === agent.id));
  const active = sessions.find((session) => session.id === activeId);

  return (
    <div className="workspace">
      <nav aria-label="Chats">
        <p className="brand">
          <span className="orb" /> bitty
        </p>
        <button type="button" className="new" onClick={() => setActiveId(null)}>
          New chat
        </button>
        <ul className="chats">
          {sessions.map((session) => {
            const members = agentsIn(session);
            return (
              <li key={session.id}>
                <button
                  type="button"
                  aria-current={session.id === activeId}
                  onClick={() => setActiveId(session.id)}
                >
                  <span className="title">{session.title || "New chat"}</span>
                  {members.length > 0 && (
                    <span className="with">
                      {members.map((agent) => (
                        <span key={agent.id} className="orb" style={hueStyle(agent.hue)} />
                      ))}
                      {members.map((agent) => agent.name).join(", ")}
                    </span>
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        <section aria-label="Agents">
          <h2>Agents</h2>
          <ul className="agents">
            {agents.map((agent) => (
              <li key={agent.id}>
                <button type="button" onClick={() => setEditing(agent)}>
                  <span className="orb" style={hueStyle(agent.hue)} />
                  {agent.name}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="quiet" onClick={() => setEditing("new")}>
            New agent
          </button>
        </section>
        <button type="button" className="link" onClick={() => supabase.auth.signOut()}>
          Sign out
        </button>
      </nav>
      <Chat
        sessionId={activeId}
        title={active?.title ?? ""}
        agents={agents}
        members={agentsIn(active)}
        createSession={createSession}
        onActivity={loadSessions}
        onAddAgent={addAgent}
        onRemoveAgent={removeAgent}
        onRename={renameSession}
        onDelete={deleteSession}
      />
      {editing && workspaceId && (
        <AgentForm
          agent={editing === "new" ? null : editing}
          workspaceId={workspaceId}
          tools={tools}
          onClose={(changed) => {
            setEditing(null);
            if (changed) {
              loadAgents();
              loadSessions();
            }
          }}
        />
      )}
    </div>
  );
}
