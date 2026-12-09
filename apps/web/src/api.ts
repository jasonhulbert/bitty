import { type Message, supabase } from "./supabase.ts";

/** A finished tool call, as the chat shows it. `at` is how much of the reply was written before it. */
export type Step = {
  id: string;
  runId: string;
  title: string;
  summary: string;
  isError: boolean;
  at: number;
};

export type ReplyEvent =
  | { type: "started"; runId: string; agentId: string | null; message: Message }
  | { type: "delta"; text: string }
  | { type: "tool"; step: Step }
  | { type: "done"; message: Message }
  | { type: "stopped"; message: Message | null }
  | { type: "error"; message: string };

const FALLBACK_ERROR = "Something went wrong. Try sending that again.";

async function authorization() {
  const { data } = await supabase.auth.getSession();
  return `Bearer ${data.session?.access_token ?? ""}`;
}

/** A tool an agent can be allowed to use. */
export type ToolChoice = { name: string; title: string };

export async function loadTools(): Promise<ToolChoice[]> {
  const response = await fetch("/api/tools");
  return response.ok ? response.json() : [];
}

/** Asks the service to stop a reply that is still being written. */
export async function stopRun(runId: string) {
  await fetch(`/api/runs/${runId}/stop`, {
    method: "POST",
    headers: { authorization: await authorization() },
  });
}

/** The tool calls behind the given replies, oldest first. */
export async function loadSteps(runIds: string[]): Promise<Step[]> {
  if (!runIds.length) return [];
  const { data } = await supabase
    .from("run_events")
    .select("run_id, payload")
    .eq("type", "tool.completed")
    .in("run_id", runIds)
    .order("id");
  return (data ?? []).map(({ run_id, payload }) => {
    const call = payload as {
      tool_use_id: string;
      title: string;
      summary: string;
      is_error: boolean;
      at?: number;
    };
    return {
      id: call.tool_use_id,
      runId: run_id,
      title: call.title,
      summary: call.summary,
      isError: call.is_error,
      at: call.at ?? 0,
    };
  });
}

/** Sends a message and reports the reply as it streams in. Resolves when the stream ends. */
export async function sendMessage(
  sessionId: string,
  body: string,
  onEvent: (event: ReplyEvent) => void,
) {
  const response = await fetch(`/api/sessions/${sessionId}/messages`, {
    method: "POST",
    headers: {
      authorization: await authorization(),
      "content-type": "application/json",
    },
    body: JSON.stringify({ body }),
  });

  if (!response.ok || !response.body) {
    const failure = (await response.json().catch(() => null)) as { error?: string } | null;
    onEvent({ type: "error", message: failure?.error ?? FALLBACK_ERROR });
    return;
  }

  // Server-sent events arrive as blocks separated by a blank line.
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      const payload = block
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n");
      if (payload) onEvent(JSON.parse(payload) as ReplyEvent);
    }
  }
}
