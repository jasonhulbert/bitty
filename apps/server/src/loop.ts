import type { Block, Model, Round, Turn } from "./model.ts";
import type { ToolContext, ToolOutcome, ToolRegistry } from "./tools/registry.ts";

const LAST_ROUND_NOTE =
  "This is your last step. Answer now with what you have, without calling tools.";

export type ToolCall = { id: string; name: string; input: unknown };

export type LoopOptions = {
  model: Model;
  system: string;
  tools: ToolRegistry;
  context: ToolContext;
  /** Oldest first, ending on a user turn. */
  messages: Turn[];
  /** The most model calls allowed. The model is told when it reaches the last one. */
  maxRounds: number;
  /** Text streaming in. Never stored. */
  onText: (text: string) => void;
  /** Called with each finished model round, before its tools run. This is the checkpoint. */
  onRound: (round: Round, index: number) => Promise<void>;
  /** Called with each finished tool call. */
  onTool: (call: ToolCall, outcome: ToolOutcome) => Promise<void>;
};

export type LoopResult = {
  /** The reason the last round stopped. */
  stopReason: string | null;
  /** True when the model still wanted tools at the round limit. */
  exhausted: boolean;
};

const toolCalls = (content: Block[]): ToolCall[] =>
  content.flatMap((block) =>
    block.type === "tool_use" && typeof block.id === "string" && typeof block.name === "string"
      ? [{ id: block.id, name: block.name, input: block.input }]
      : [],
  );

/**
 * The tool loop: ask the model, run the tools it calls, send the results back, and repeat until
 * it answers without calling a tool. It knows nothing about storage. The caller records progress
 * through `onRound` and `onTool`, which together are enough to rebuild `messages` and resume.
 */
export async function toolLoop(options: LoopOptions): Promise<LoopResult> {
  const { model, system, tools, context, maxRounds, onText, onRound, onTool } = options;
  const messages = [...options.messages];

  for (let index = 0; ; index++) {
    const round = await model.round(
      { system, messages, tools: tools.specs(), signal: context.signal },
      onText,
    );
    await onRound(round, index);

    const calls = toolCalls(round.content);
    // A reply cut short can hold a half-written tool call, so only a clean tool_use stop runs tools.
    if (round.stopReason !== "tool_use" || !calls.length) {
      return { stopReason: round.stopReason, exhausted: false };
    }
    if (index + 1 >= maxRounds) return { stopReason: round.stopReason, exhausted: true };

    const results: Block[] = [];
    for (const call of calls) {
      context.signal.throwIfAborted();
      const outcome = await tools.call(call.name, call.input, context);
      await onTool(call, outcome);
      results.push({
        type: "tool_result",
        tool_use_id: call.id,
        content: outcome.output,
        ...(outcome.isError ? { is_error: true } : {}),
      });
    }
    if (index + 2 >= maxRounds) results.push({ type: "text", text: LAST_ROUND_NOTE });
    // The whole reply goes back unchanged, including blocks this loop does not read.
    messages.push(
      { role: "assistant", content: round.content },
      { role: "user", content: results },
    );
  }
}
