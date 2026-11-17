import { type Message, supabase } from "./supabase.ts";

export type ReplyEvent =
  | { type: "started"; runId: string; message: Message }
  | { type: "delta"; text: string }
  | { type: "done"; message: Message }
  | { type: "error"; message: string };

const FALLBACK_ERROR = "Something went wrong. Try sending that again.";

/** Sends a message and reports the reply as it streams in. Resolves when the stream ends. */
export async function sendMessage(
  sessionId: string,
  body: string,
  onEvent: (event: ReplyEvent) => void,
) {
  const { data } = await supabase.auth.getSession();
  const response = await fetch(`/api/sessions/${sessionId}/messages`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${data.session?.access_token ?? ""}`,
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
