import { Ear, LogOut, Plus, Settings2, SquarePen } from "lucide-react";
import type { Usage } from "./api.ts";
import { Character } from "./characters/Character.tsx";
import { useLive } from "./live.ts";
import { BITTY, faceOf } from "./participants.ts";
import { type Agent, type Session, supabase } from "./supabase.ts";
import { Orb } from "./ui.tsx";

export type SessionWithAgents = Session & { session_agents: { agent_id: string }[] };

type Props = {
  sessions: SessionWithAgents[];
  agents: Agent[];
  activeId: string | null;
  usage: Usage | null;
  onOpen: (sessionId: string | null) => void;
  onEditAgent: (agent: Agent | "new") => void;
  onSettings: () => void;
};

const DAY = 86_400_000;

/** Chats under the day they were last active. */
function byDay(sessions: SessionWithAgents[]) {
  const midnight = new Date().setHours(0, 0, 0, 0);
  const groups: [string, SessionWithAgents[]][] = [
    ["Today", []],
    ["Yesterday", []],
    ["This week", []],
    ["Earlier", []],
  ];
  for (const session of sessions) {
    const at = new Date(session.updated_at).getTime();
    const index = at >= midnight ? 0 : at >= midnight - DAY ? 1 : at >= midnight - 6 * DAY ? 2 : 3;
    groups[index]?.[1].push(session);
  }
  return groups.filter(([, list]) => list.length);
}

export function Sidebar({ sessions, agents, activeId, usage, ...props }: Props) {
  const { runs, online } = useLive();
  const working = Object.values(runs);
  const busyChats = new Set(working.map((view) => view.run.session_id));
  const titles = new Map(sessions.map((session) => [session.id, session.title || "New chat"]));
  /** What an agent is doing right now, if anything. */
  const doing = (agentId: string | null) => {
    const view = working.find((candidate) => candidate.run.agent_id === agentId);
    if (!view) return null;
    return view.run.trigger === "listen"
      ? "Listening"
      : `Working in ${titles.get(view.run.session_id) ?? "a chat"}`;
  };
  const used = usage ? Math.min(1, usage.used / usage.limit) : 0;

  return (
    <nav className="sidebar" aria-label="Workspace">
      <div className="sidebar-top">
        <span className="brand">
          <Character
            form={BITTY.form}
            hue={BITTY.hue}
            mood={doing(null) ? "thinking" : "idle"}
            size={30}
          />
          Bitty
        </span>
        <button
          type="button"
          className="icon-button"
          title="New chat"
          aria-label="New chat"
          onClick={() => props.onOpen(null)}
        >
          <SquarePen size={16} />
        </button>
      </div>

      <div className="sidebar-scroll">
        {byDay(sessions).map(([day, list]) => (
          <section key={day}>
            <h2 className="sidebar-label">{day}</h2>
            <ul>
              {list.map((session) => {
                const members = agents.filter((agent) =>
                  session.session_agents.some((row) => row.agent_id === agent.id),
                );
                return (
                  <li key={session.id}>
                    <button
                      type="button"
                      className="chat-link"
                      aria-current={session.id === activeId}
                      onClick={() => props.onOpen(session.id)}
                    >
                      <span className="chat-link-title">{session.title || "New chat"}</span>
                      {busyChats.has(session.id) && (
                        <span className="pulse" role="img" aria-label="Working" />
                      )}
                      {members.length > 0 && (
                        <span
                          className="orbs"
                          role="img"
                          aria-label={`With ${members.map((agent) => agent.name).join(", ")}`}
                          title={members.map((agent) => agent.name).join(", ")}
                        >
                          {members.slice(0, 4).map((agent) => (
                            <Orb key={agent.id} hue={agent.hue} />
                          ))}
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
        {sessions.length === 0 && <p className="sidebar-empty">Your chats will show up here.</p>}
      </div>

      <section className="team" aria-label="Team">
        <div className="sidebar-label">
          <h2>Team</h2>
          <button
            type="button"
            className="icon-button"
            title="New agent"
            aria-label="New agent"
            onClick={() => props.onEditAgent("new")}
          >
            <Plus size={15} />
          </button>
        </div>
        <ul className="team-list">
          {agents.map((agent) => {
            const face = faceOf(agent);
            const status = doing(agent.id);
            return (
              <li key={agent.id}>
                <button
                  type="button"
                  className="agent-link"
                  onClick={() => props.onEditAgent(agent)}
                >
                  <Character
                    form={face.form}
                    hue={face.hue}
                    mood={status ? "thinking" : "idle"}
                    size={30}
                  />
                  <span className="agent-link-text">
                    <b>{agent.name}</b>
                    <small data-busy={!!status}>{status ?? (agent.role || "Agent")}</small>
                  </span>
                  {agent.listens && (
                    <Ear size={13} className="agent-link-ear" aria-label="Listens to its chats" />
                  )}
                </button>
              </li>
            );
          })}
        </ul>
        {agents.length === 0 && (
          <p className="sidebar-empty">Agents are teammates Bitty can hand work to.</p>
        )}
      </section>

      <div className="sidebar-foot">
        {usage && (
          <div
            className="usage"
            title={`${usage.used.toLocaleString()} of ${usage.limit.toLocaleString()} tokens`}
          >
            <span>
              {used >= 1
                ? "Today's allowance is used up"
                : `${Math.round(used * 100)}% of today's allowance`}
            </span>
            <span className="meter">
              <span style={{ width: `${used * 100}%` }} />
            </span>
          </div>
        )}
        {!online && <p className="offline">Reconnecting…</p>}
        <div className="sidebar-actions">
          <button type="button" className="ghost-button" onClick={props.onSettings}>
            <Settings2 size={15} /> Settings
          </button>
          <button
            type="button"
            className="icon-button"
            title="Sign out"
            aria-label="Sign out"
            onClick={() => supabase.auth.signOut()}
          >
            <LogOut size={15} />
          </button>
        </div>
      </div>
    </nav>
  );
}
