import Anthropic from "@anthropic-ai/sdk";
import type { ToolSpec } from "./tools/registry.ts";

/** One content block of a turn: text, a tool call, a tool result, or a block passed back untouched. */
export type Block = { type: string; [key: string]: unknown };

export type Turn = { role: "user" | "assistant"; content: string | Block[] };

export type RoundRequest = { messages: Turn[]; tools: ToolSpec[]; signal: AbortSignal };

/** One model reply. `content` is stored as the checkpoint and sent back on the next round. */
export type Round = {
  content: Block[];
  stopReason: string | null;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
};

/** One model round. `onText` receives the reply's text as it is written. */
export interface Model {
  round(request: RoundRequest, onText: (text: string) => void): Promise<Round>;
}

const SYSTEM = [
  "You are Bitty, a friendly assistant in a chat workspace.",
  "Keep replies clear and conversational.",
  "Write plain text. The chat does not render Markdown yet.",
].join(" ");

export function anthropicModel(model = "claude-opus-5-5"): Model {
  const client = new Anthropic();

  return {
    async round({ messages, tools, signal }, onText) {
      const stream = client.beta.messages.stream(
        {
          model,
          max_tokens: 64000,
          system: SYSTEM,
          output_config: { effort: "medium" },
          // If the model declines a request, the API retries it on a fallback model.
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          // Strict tools make the API hold inputs to the schema. The registry checks them again.
          tools: tools.map((tool) => ({ ...tool, strict: true })) as Anthropic.Beta.BetaToolUnion[],
          messages: messages as Anthropic.Beta.BetaMessageParam[],
        },
        { signal },
      );

      for await (const event of stream) {
        if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
          onText(event.delta.text);
        }
      }

      const message = await stream.finalMessage();
      return {
        content: message.content as unknown as Block[],
        stopReason: message.stop_reason,
        model: message.model,
        usage: {
          inputTokens: message.usage.input_tokens,
          outputTokens: message.usage.output_tokens,
        },
      };
    },
  };
}

const ARITHMETIC = /[\d(][\d\s.,+\-*/^%()]*[+\-*/^][\d\s.,+\-*/^%()]*[\d)]/;

/**
 * A stand-in for local development without a model key. It makes no network calls.
 * It uses the calculator when a message contains arithmetic, so the tool loop can be tried.
 */
export function mockModel(delayMs = 30): Model {
  return {
    async round({ messages, signal }, onText) {
      const last = messages.at(-1)?.content ?? "";
      const done = (content: Block[], stopReason: string): Round => ({
        content,
        stopReason,
        model: "mock",
        usage: { inputTokens: 0, outputTokens: 0 },
      });

      let text: string;
      if (typeof last === "string") {
        const expression = ARITHMETIC.exec(last)?.[0];
        if (expression) {
          const call = {
            type: "tool_use",
            id: crypto.randomUUID(),
            name: "calculate",
            input: { expression },
          };
          return done([call], "tool_use");
        }
        text = `This is a practice reply, since no model is connected yet. You said: ${last}`;
      } else {
        const result = last.find((block) => block.type === "tool_result");
        text = result?.is_error ? "I couldn't work that out." : `That comes to ${result?.content}.`;
      }

      for (const word of text.split(/(?<=\s)/)) {
        if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
        signal.throwIfAborted();
        onText(word);
      }
      return done([{ type: "text", text }], "end_turn");
    },
  };
}
