import { type Message, type Run, supabase } from "./supabase.ts";

/** A tool call, as the chat shows it. `at` is how much of the reply was written before it. */
export type Step = {
  id: string;
  runId: string;
  title: string;
  summary: string;
  status: "running" | "done" | "error";
  at: number;
};

/** A run that is working right now, with everything it has produced so far. */
export type LiveRun = { run: Run; text: string; steps: Step[] };

/** What the service says about the workspace as things happen. */
export type HubEvent =
  | { type: "snapshot"; runs: LiveRun[] }
  | { type: "run.started"; sessionId: string; view: LiveRun }
  | { type: "run.delta"; sessionId: string; runId: string; text: string }
  | { type: "run.step"; sessionId: string; runId: string; step: Step }
  | { type: "run.finished"; sessionId: string; run: Run; message: Message | null; steps: Step[] }
  | { type: "message"; sessionId: string; message: Message }
  | { type: "session"; sessionId: string }
  | { type: "plan"; sessionId: string }
  | { type: "files" };

/** Something an agent can be allowed to use. */
export type Capability = { key: string; title: string; description: string };
export type Connection = { id: string; name: string; url: string };
export type Usage = { used: number; limit: number };

const FALLBACK = "Something went wrong. Try that again.";

async function headers() {
  const { data } = await supabase.auth.getSession();
  return {
    authorization: `Bearer ${data.session?.access_token ?? ""}`,
    "content-type": "application/json",
  };
}

/** Calls the service. Throws an Error whose message can be shown to the user. */
async function call<T>(path: string, method = "GET", body?: unknown): Promise<T> {
  const response = await fetch(`/api${path}`, {
    method,
    headers: await headers(),
    body: body === undefined ? undefined : JSON.stringify(body),
  }).catch(() => null);
  const data = (await response?.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!response?.ok || !data) throw new Error(data?.error ?? FALLBACK);
  return data;
}

export const api = {
  capabilities: () => call<Capability[]>("/capabilities"),
  usage: () => call<Usage>("/usage"),
  send: (sessionId: string, body: string) =>
    call<{ message: Message; run: Run }>(`/sessions/${sessionId}/messages`, "POST", { body }),
  stop: (sessionId: string) => call(`/sessions/${sessionId}/stop`, "POST"),
  connections: () => call<Connection[]>("/connections"),
  addConnection: (connection: { name: string; url: string; token: string }) =>
    call<Connection>("/connections", "POST", connection),
  removeConnection: (id: string) => call(`/connections/${id}`, "DELETE"),
};

/** The service says something at least this often. Longer silence means the line is dead. */
const QUIET_LIMIT_MS = 12_000;

/** The workspace's live events. Ends when the connection drops, goes quiet or `signal` aborts. */
export async function* events(signal: AbortSignal): AsyncGenerator<HubEvent> {
  // A proxy can hold a dead connection open, so silence is treated as a drop.
  const line = new AbortController();
  signal.addEventListener("abort", () => line.abort(), { once: true });
  let quiet = setTimeout(() => line.abort(), QUIET_LIMIT_MS);

  try {
    const response = await fetch("/api/events", { headers: await headers(), signal: line.signal });
    if (!response.ok || !response.body) throw new Error("The event stream did not open.");

    // Server-sent events arrive as blocks separated by a blank line.
    const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
    let buffer = "";
    while (true) {
      const { value, done } = await reader.read();
      if (done) return;
      clearTimeout(quiet);
      quiet = setTimeout(() => line.abort(), QUIET_LIMIT_MS);
      buffer += value;
      const blocks = buffer.split("\n\n");
      buffer = blocks.pop() ?? "";
      for (const block of blocks) {
        const data = block
          .split("\n")
          .filter((part) => part.startsWith("data:"))
          .map((part) => part.slice(5).trimStart())
          .join("\n");
        const event = data ? (JSON.parse(data) as HubEvent | { type?: undefined }) : null;
        if (event?.type) yield event;
      }
    }
  } finally {
    clearTimeout(quiet);
  }
}

/** The tool calls behind every reply in a chat, oldest first. */
export async function loadSteps(sessionId: string): Promise<Step[]> {
  const { data } = await supabase
    .from("run_events")
    .select(
      "run_id, id:payload->>tool_use_id, title:payload->>title, summary:payload->>summary, failed:payload->is_error, at:payload->at, runs!inner(session_id)",
    )
    .eq("type", "tool.completed")
    .eq("runs.session_id", sessionId)
    .order("id");
  type Row = {
    run_id: string;
    id: string;
    title: string;
    summary: string;
    failed: boolean;
    at: number | null;
  };
  return ((data ?? []) as unknown as Row[]).map((row) => ({
    id: row.id,
    runId: row.run_id,
    title: row.title,
    summary: row.summary,
    status: row.failed ? "error" : "done",
    at: row.at ?? 0,
  }));
}

/** What went into a tool call and what came out, for a step the user opens. */
export async function loadStepDetail(step: Step) {
  const { data } = await supabase
    .from("run_events")
    .select("input:payload->input, output:payload->>output")
    .eq("type", "tool.completed")
    .eq("run_id", step.runId)
    .eq("payload->>tool_use_id", step.id)
    .limit(1)
    .maybeSingle();
  return data as unknown as { input: unknown; output: string | null } | null;
}
