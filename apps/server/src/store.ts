import type { Database } from "@bitty/shared";
import { createClient } from "@supabase/supabase-js";

type Tables = Database["public"]["Tables"];
export type Message = Tables["messages"]["Row"];
export type Session = Tables["sessions"]["Row"];
export type Run = Tables["runs"]["Row"];
export type Agent = Tables["agents"]["Row"];

/** What started a run. */
export type Trigger = "message" | "mention";

export type NewMessage = Pick<Message, "workspace_id" | "session_id" | "author" | "body"> &
  Partial<Pick<Message, "user_id" | "run_id" | "agent_id">>;

/**
 * Everything the service reads and writes. The service key bypasses row-level security,
 * so `sessionForUser` is the ownership check every route must pass first.
 */
export interface Store {
  userIdFromToken(token: string): Promise<string | null>;
  /** The session, only if the user belongs to its workspace. */
  sessionForUser(sessionId: string, userId: string): Promise<Session | null>;
  /** The run, only if the user belongs to its workspace. */
  runForUser(runId: string, userId: string): Promise<Run | null>;
  listMessages(sessionId: string): Promise<Message[]>;
  /** The agents that have been added to the session. */
  agentsInSession(sessionId: string): Promise<Agent[]>;
  addMessage(message: NewMessage): Promise<Message>;
  /** Marks the session as active now, and names it if it has no title yet. */
  touchSession(session: Session, title: string): Promise<void>;
  /** `agentId` is null when the default assistant does the work. */
  createRun(session: Session, agentId: string | null, trigger: Trigger): Promise<Run>;
  addRunEvent(run: Run, type: string, payload?: Record<string, unknown>): Promise<void>;
  finishRun(run: Run, status: "completed" | "failed" | "stopped", error?: string): Promise<void>;
}

export function supabaseStore(url: string, secretKey: string): Store {
  const db = createClient<Database>(url, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  async function isMember(workspaceId: string, userId: string) {
    const { data } = await db
      .from("workspace_members")
      .select("user_id")
      .eq("workspace_id", workspaceId)
      .eq("user_id", userId)
      .maybeSingle();
    return data !== null;
  }

  return {
    async userIdFromToken(token) {
      const { data } = await db.auth.getUser(token);
      return data.user?.id ?? null;
    },

    async sessionForUser(sessionId, userId) {
      const { data: session } = await db
        .from("sessions")
        .select()
        .eq("id", sessionId)
        .maybeSingle();
      return session && (await isMember(session.workspace_id, userId)) ? session : null;
    },

    async runForUser(runId, userId) {
      const { data: run } = await db.from("runs").select().eq("id", runId).maybeSingle();
      return run && (await isMember(run.workspace_id, userId)) ? run : null;
    },

    async listMessages(sessionId) {
      const { data, error } = await db
        .from("messages")
        .select()
        .eq("session_id", sessionId)
        .order("created_at");
      if (error) throw error;
      return data;
    },

    async agentsInSession(sessionId) {
      const { data, error } = await db
        .from("session_agents")
        .select("agents (*)")
        .eq("session_id", sessionId);
      if (error) throw error;
      return data.map((row) => row.agents);
    },

    async addMessage(message) {
      const { data, error } = await db.from("messages").insert(message).select().single();
      if (error) throw error;
      return data;
    },

    async touchSession(session, title) {
      const { error } = await db
        .from("sessions")
        .update({ updated_at: new Date().toISOString(), title: session.title || title })
        .eq("id", session.id);
      if (error) throw error;
    },

    async createRun(session, agentId, trigger) {
      const { data, error } = await db
        .from("runs")
        .insert({
          workspace_id: session.workspace_id,
          session_id: session.id,
          agent_id: agentId,
          trigger,
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async addRunEvent(run, type, payload = {}) {
      const { error } = await db.from("run_events").insert({
        workspace_id: run.workspace_id,
        run_id: run.id,
        type,
        payload: payload as never,
      });
      if (error) throw error;
    },

    async finishRun(run, status, error) {
      const result = await db
        .from("runs")
        .update({ status, error: error ?? null, finished_at: new Date().toISOString() })
        .eq("id", run.id);
      if (result.error) throw result.error;
    },
  };
}
