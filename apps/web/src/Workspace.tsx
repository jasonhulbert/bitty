import { useCallback, useEffect, useState } from "react";
import { AgentSheet } from "./AgentSheet.tsx";
import { api, type Capability, type Usage } from "./api.ts";
import { Chat } from "./Chat.tsx";
import { connectLive, onEvent } from "./live.ts";
import { STARTERS } from "./participants.ts";
import { Settings } from "./Settings.tsx";
import { type SessionWithAgents, Sidebar } from "./Sidebar.tsx";
import { type Agent, type PlanStep, supabase } from "./supabase.ts";
import { type FileSummary, WorkPanel } from "./WorkPanel.tsx";

type Panel = "plan" | "files" | null;

/** The chat in the address bar, so a reload comes back to it. */
const chatInAddress = () => new URLSearchParams(window.location.hash.slice(1)).get("chat");

export function Workspace() {
  const [workspaceId, setWorkspaceId] = useState<string | null>(null);
  const [sessions, setSessions] = useState<SessionWithAgents[]>([]);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [capabilities, setCapabilities] = useState<Capability[]>([]);
  const [usage, setUsage] = useState<Usage | null>(null);
  // null means a new chat that has no session yet.
  const [activeId, setActiveId] = useState<string | null>(chatInAddress);
  const [plan, setPlan] = useState<PlanStep[]>([]);
  const [files, setFiles] = useState<FileSummary[]>([]);
  const [filesVersion, setFilesVersion] = useState(0);
  const [panel, setPanel] = useState<Panel>(null);
  const [openPath, setOpenPath] = useState<string | null>(null);
  // The agent sheet: an agent to edit, "new", or closed.
  const [editing, setEditing] = useState<Agent | "new" | null>(null);
  const [settings, setSettings] = useState(false);
  // On a narrow screen the sidebar is a drawer.
  const [drawer, setDrawer] = useState(false);

  const loadSessions = useCallback(async () => {
    const { data } = await supabase
      .from("sessions")
      .select("*, session_agents (agent_id)")
      .order("updated_at", { ascending: false });
    if (data) setSessions(data);
  }, []);

  const loadAgents = useCallback(async () => {
    const { data } = await supabase.from("agents").select().order("created_at");
    if (data) setAgents(data);
  }, []);

  const loadFiles = useCallback(async () => {
    const { data } = await supabase
      .from("files")
      .select("id, path, updated_at, agent_id")
      .order("path");
    if (data) setFiles(data);
    setFilesVersion((version) => version + 1);
  }, []);

  const loadPlan = useCallback(async (sessionId: string | null) => {
    if (!sessionId) return setPlan([]);
    const { data } = await supabase
      .from("plan_steps")
      .select()
      .eq("session_id", sessionId)
      .order("position");
    setPlan(data ?? []);
  }, []);

  const loadCapabilities = useCallback(
    () => api.capabilities().then(setCapabilities, () => {}),
    [],
  );
  const loadUsage = useCallback(() => api.usage().then(setUsage, () => {}), []);

  useEffect(() => {
    loadSessions();
    loadAgents();
    loadFiles();
    loadCapabilities();
    loadUsage();
    supabase
      .from("workspaces")
      .select("id")
      .limit(1)
      .single()
      .then(({ data }) => setWorkspaceId(data?.id ?? null));
    return connectLive();
  }, [loadSessions, loadAgents, loadFiles, loadCapabilities, loadUsage]);

  useEffect(() => {
    loadPlan(activeId);
    setDrawer(false);
    const hash = activeId ? `#chat=${activeId}` : " ";
    window.history.replaceState(null, "", hash);
    return onEvent((event) => {
      if (event.type === "snapshot" || event.type === "session" || event.type === "message") {
        loadSessions();
      }
      if (event.type === "files" || event.type === "snapshot") loadFiles();
      if (event.type === "run.finished") loadUsage();
      if (event.type === "plan" && event.sessionId === activeId) {
        loadPlan(activeId);
        // Show the plan the first time one appears, unless the reader is in a file.
        setPanel((current) => current ?? "plan");
      }
    });
  }, [activeId, loadSessions, loadFiles, loadUsage, loadPlan]);

  /** The session is created when it is first needed, so empty chats never pile up. */
  async function createSession() {
    if (!workspaceId) return null;
    const { data: session } = await supabase
      .from("sessions")
      .insert({ workspace_id: workspaceId })
      .select()
      .single();
    if (!session) return null;
    // A new chat starts with the whole team in it.
    if (agents.length) {
      await supabase.from("session_agents").insert(
        agents.map((agent) => ({
          workspace_id: workspaceId,
          session_id: session.id,
          agent_id: agent.id,
        })),
      );
    }
    await loadSessions();
    setActiveId(session.id);
    return session.id;
  }

  async function toggleAgent(agent: Agent) {
    if (!workspaceId) return;
    const sessionId = activeId ?? (await createSession());
    if (!sessionId) return;
    const table = supabase.from("session_agents");
    const isMember = sessions
      .find((session) => session.id === sessionId)
      ?.session_agents.some((row) => row.agent_id === agent.id);
    // A chat that was just created already has everyone in it.
    if (isMember || !activeId) {
      if (activeId) await table.delete().eq("session_id", sessionId).eq("agent_id", agent.id);
    } else {
      await table.insert({ workspace_id: workspaceId, session_id: sessionId, agent_id: agent.id });
    }
    loadSessions();
  }

  async function addStarters() {
    if (!workspaceId) return;
    await supabase
      .from("agents")
      .insert(STARTERS.map((starter) => ({ ...starter, workspace_id: workspaceId })));
    loadAgents();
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

  const openFile = useCallback((path: string) => {
    setOpenPath(path);
    setPanel("files");
  }, []);

  const active = sessions.find((session) => session.id === activeId);
  // A chat that has no session yet shows the team it will start with.
  const members = active
    ? agents.filter((agent) => active.session_agents.some((row) => row.agent_id === agent.id))
    : activeId
      ? []
      : agents;
  const done = plan.filter((step) => step.status === "done").length;

  return (
    <div
      className="workspace"
      data-panel={panel === "files" && openPath ? "wide" : panel !== null}
      data-drawer={drawer}
    >
      <Sidebar
        sessions={sessions}
        agents={agents}
        activeId={activeId}
        usage={usage}
        onOpen={(id) => {
          setActiveId(id);
          setDrawer(false);
        }}
        onEditAgent={setEditing}
        onSettings={() => setSettings(true)}
      />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a click beside the drawer closes it */}
      <div className="scrim" role="presentation" onClick={() => setDrawer(false)} />
      <Chat
        sessionId={activeId}
        title={active?.title ?? ""}
        agents={agents}
        members={members}
        panel={panel}
        progress={plan.length ? `${done}/${plan.length}` : ""}
        createSession={createSession}
        onToggleAgent={toggleAgent}
        onNewAgent={() => setEditing("new")}
        onAddStarters={addStarters}
        onRename={renameSession}
        onDelete={deleteSession}
        onPanel={setPanel}
        onOpenFile={openFile}
        onMenu={() => setDrawer(true)}
      />
      {panel && (
        <WorkPanel
          tab={panel}
          plan={plan}
          files={files}
          agents={agents}
          openPath={openPath}
          filesVersion={filesVersion}
          onTab={setPanel}
          onOpenPath={setOpenPath}
          onClose={() => setPanel(null)}
        />
      )}
      {editing && workspaceId && (
        <AgentSheet
          agent={editing === "new" ? null : editing}
          workspaceId={workspaceId}
          capabilities={capabilities}
          onClose={(changed) => {
            setEditing(null);
            if (changed) {
              loadAgents();
              loadSessions();
            }
          }}
        />
      )}
      {settings && (
        <Settings
          onClose={(changed) => {
            setSettings(false);
            if (changed) loadCapabilities();
          }}
        />
      )}
    </div>
  );
}
