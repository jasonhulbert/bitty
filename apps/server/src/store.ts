import type { Database } from "@bitty/shared";
import { createClient } from "@supabase/supabase-js";

type Tables = Database["public"]["Tables"];
export type Message = Tables["messages"]["Row"];
export type Session = Tables["sessions"]["Row"];
export type Run = Tables["runs"]["Row"];
export type Agent = Tables["agents"]["Row"];
export type PlanStep = Tables["plan_steps"]["Row"];
export type WorkFile = Tables["files"]["Row"];
export type Connection = Tables["connections"]["Row"];

/** What started a run. */
export type Trigger = "message" | "mention" | "delegation" | "listen";

export type NewMessage = Pick<Message, "workspace_id" | "session_id" | "author" | "body"> &
  Partial<Pick<Message, "user_id" | "run_id" | "agent_id">>;

export type NewRun = {
  session: Pick<Session, "id" | "workspace_id">;
  /** Null when the default assistant does the work. */
  agentId: string | null;
  trigger: Trigger;
  /** Set for delegated work. */
  parent?: { runId: string; callId: string };
  task?: string;
};

export type NewPlanStep = Pick<PlanStep, "title" | "status" | "agent_id" | "note">;
export type RunEvent = { type: string; payload: Record<string, unknown> };
export type FileSummary = Pick<WorkFile, "path" | "updated_at">;

/**
 * Everything the service reads and writes. The service key bypasses row-level security,
 * so the `...ForUser` methods are the ownership checks every route must pass first.
 */
export interface Store {
  userIdFromToken(token: string): Promise<string | null>;
  /** The user's workspace. */
  workspaceForUser(userId: string): Promise<string | null>;
  /** The session, only if the user belongs to its workspace. */
  sessionForUser(sessionId: string, userId: string): Promise<Session | null>;
  /** The run, only if the user belongs to its workspace. */
  runForUser(runId: string, userId: string): Promise<Run | null>;
  listMessages(sessionId: string): Promise<Message[]>;
  /** The agents that have been added to the session. */
  agentsInSession(sessionId: string): Promise<Agent[]>;
  addMessage(message: NewMessage): Promise<Message>;
  /** Marks the session as active now. */
  touchSession(sessionId: string): Promise<void>;
  nameSession(sessionId: string, title: string): Promise<void>;

  createRun(run: NewRun): Promise<Run>;
  /** Marks a queued run as working. */
  startRun(run: Run): Promise<void>;
  /** Runs that never finished, oldest first. */
  unfinishedRuns(): Promise<Run[]>;
  addRunEvent(run: Run, type: string, payload?: Record<string, unknown>): Promise<void>;
  runEvents(runId: string): Promise<RunEvent[]>;
  /** Records the run's token use so far. */
  setUsage(run: Run, inputTokens: number, outputTokens: number): Promise<void>;
  finishRun(run: Run, status: "completed" | "failed" | "stopped", error?: string): Promise<Run>;
  /** Tokens the workspace has used since midnight UTC. */
  tokensToday(workspaceId: string): Promise<number>;

  /** Replaces the session's plan. */
  setPlan(session: Pick<Session, "id" | "workspace_id">, steps: NewPlanStep[]): Promise<void>;

  listFiles(workspaceId: string): Promise<FileSummary[]>;
  readFile(workspaceId: string, path: string): Promise<WorkFile | null>;
  writeFile(
    workspaceId: string,
    path: string,
    content: string,
    agentId: string | null,
  ): Promise<void>;

  connections(workspaceId: string): Promise<Connection[]>;
  addConnection(
    connection: Pick<Connection, "workspace_id" | "name" | "url" | "token">,
  ): Promise<Connection | "taken">;
  removeConnection(workspaceId: string, id: string): Promise<void>;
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

    async workspaceForUser(userId) {
      const { data } = await db
        .from("workspace_members")
        .select("workspace_id")
        .eq("user_id", userId)
        .order("created_at")
        .limit(1)
        .maybeSingle();
      return data?.workspace_id ?? null;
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
        .eq("session_id", sessionId)
        .order("created_at");
      if (error) throw error;
      return data.map((row) => row.agents);
    },

    async addMessage(message) {
      const { data, error } = await db.from("messages").insert(message).select().single();
      if (error) throw error;
      return data;
    },

    async touchSession(sessionId) {
      const { error } = await db
        .from("sessions")
        .update({ updated_at: new Date().toISOString() })
        .eq("id", sessionId);
      if (error) throw error;
    },

    async nameSession(sessionId, title) {
      // Only a chat that has no name yet, so a name the user chose is never replaced.
      const { error } = await db
        .from("sessions")
        .update({ title })
        .eq("id", sessionId)
        .eq("title", "");
      if (error) throw error;
    },

    async createRun({ session, agentId, trigger, parent, task }) {
      const { data, error } = await db
        .from("runs")
        .insert({
          workspace_id: session.workspace_id,
          session_id: session.id,
          agent_id: agentId,
          trigger,
          parent_run_id: parent?.runId ?? null,
          parent_call_id: parent?.callId ?? null,
          task: task ?? null,
        })
        .select()
        .single();
      if (error) throw error;
      return data;
    },

    async startRun(run) {
      const { error } = await db.from("runs").update({ status: "running" }).eq("id", run.id);
      if (error) throw error;
    },

    async unfinishedRuns() {
      const { data, error } = await db
        .from("runs")
        .select()
        .in("status", ["queued", "running"])
        .order("created_at");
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

    async runEvents(runId) {
      const { data, error } = await db
        .from("run_events")
        .select("type, payload")
        .eq("run_id", runId)
        .order("id");
      if (error) throw error;
      return data as RunEvent[];
    },

    async setUsage(run, inputTokens, outputTokens) {
      const { error } = await db
        .from("runs")
        .update({ input_tokens: inputTokens, output_tokens: outputTokens })
        .eq("id", run.id);
      if (error) throw error;
    },

    async finishRun(run, status, error) {
      const result = await db
        .from("runs")
        .update({ status, error: error ?? null, finished_at: new Date().toISOString() })
        .eq("id", run.id)
        .select()
        .single();
      if (result.error) throw result.error;
      return result.data;
    },

    async tokensToday(workspaceId) {
      const midnight = new Date();
      midnight.setUTCHours(0, 0, 0, 0);
      const { data, error } = await db
        .from("runs")
        .select("input_tokens, output_tokens")
        .eq("workspace_id", workspaceId)
        .gte("created_at", midnight.toISOString());
      if (error) throw error;
      return data.reduce((sum, run) => sum + run.input_tokens + run.output_tokens, 0);
    },

    async setPlan(session, steps) {
      const removed = await db.from("plan_steps").delete().eq("session_id", session.id);
      if (removed.error) throw removed.error;
      if (!steps.length) return;
      const { error } = await db.from("plan_steps").insert(
        steps.map((step, position) => ({
          ...step,
          position,
          workspace_id: session.workspace_id,
          session_id: session.id,
        })),
      );
      if (error) throw error;
    },

    async listFiles(workspaceId) {
      const { data, error } = await db
        .from("files")
        .select("path, updated_at")
        .eq("workspace_id", workspaceId)
        .order("path");
      if (error) throw error;
      return data;
    },

    async readFile(workspaceId, path) {
      const { data, error } = await db
        .from("files")
        .select()
        .eq("workspace_id", workspaceId)
        .eq("path", path)
        .maybeSingle();
      if (error) throw error;
      return data;
    },

    async writeFile(workspaceId, path, content, agentId) {
      const { error } = await db.from("files").upsert(
        {
          workspace_id: workspaceId,
          path,
          content,
          agent_id: agentId,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "workspace_id,path" },
      );
      if (error) throw error;
    },

    async connections(workspaceId) {
      const { data, error } = await db
        .from("connections")
        .select()
        .eq("workspace_id", workspaceId)
        .order("name");
      if (error) throw error;
      return data;
    },

    async addConnection(connection) {
      const { data, error } = await db.from("connections").insert(connection).select().single();
      if (error?.code === "23505") return "taken";
      if (error) throw error;
      return data;
    },

    async removeConnection(workspaceId, id) {
      const { error } = await db
        .from("connections")
        .delete()
        .eq("workspace_id", workspaceId)
        .eq("id", id);
      if (error) throw error;
    },
  };
}
