import Anthropic from "@anthropic-ai/sdk";

export type Turn = { role: "user" | "assistant"; text: string };

export type Reply = {
  text: string;
  model: string;
  stopReason: string | null;
  usage: { inputTokens: number; outputTokens: number };
};

/** One model round. `onText` receives the reply as it is written. */
export interface Model {
  reply(turns: Turn[], onText: (text: string) => void): Promise<Reply>;
}

const SYSTEM = [
  "You are Bitty, a friendly assistant in a chat workspace.",
  "Keep replies clear and conversational.",
  "Write plain text. The chat does not render Markdown yet.",
].join(" ");

export function anthropicModel(model = "claude-opus-5-5"): Model {
  const client = new Anthropic();

  return {
    async reply(turns, onText) {
      const stream = client.beta.messages.stream({
        model,
        max_tokens: 64000,
        system: SYSTEM,
        output_config: { effort: "medium" },
        // If the model declines a request, the API retries it on a fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        messages: turns.map((turn) => ({ role: turn.role, content: turn.text })),
      });

      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          onText(event.delta.text);
        }
      }

      const message = await stream.finalMessage();
      const text = message.content
        .map((block) => (block.type === "text" ? block.text : ""))
        .join("");
      return {
        text,
        model: message.model,
        stopReason: message.stop_reason,
        usage: {
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
        },
      };
    },
  };
}

/** A stand-in for local development without a model key. It makes no network calls. */
export function mockModel(delayMs = 30): Model {
  return {
    async reply(turns, onText) {
      const last = turns.at(-1)?.text ?? "";
      const text = `This is a practice reply, since no model is connected yet. You said: ${last}`;
      for (const word of text.split(/(?<=\s)/)) {
        if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
        onText(word);
      }
      return {
        text,
        model: "mock",
        stopReason: "end_turn",
        usage: { inputTokens: 0, outputTokens: 0 },
      };
    },
  };
}
