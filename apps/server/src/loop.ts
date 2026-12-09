import type { Activity, Block, Model, Round, Turn } from "./model.ts";
import type { ToolContext, ToolOutcome, Toolset } from "./tools/registry.ts";

const LAST_ROUND_NOTE =
  "This is your last step. Answer now with what you have, without calling tools.";

export type ToolCall = { id: string; name: string; input: unknown };

export type LoopOptions = {
  model: Model;
  system: string;
  tools: Toolset;
  /** What every tool call in this run shares. The loop adds the call's id. */
  context: Omit<ToolContext, "callId">;
  /** Oldest first, ending on a user turn. A resumed run also carries its earlier rounds. */
  messages: Turn[];
  /** How many rounds the run finished before it was resumed. */
  roundsDone?: number;
  /** The most model calls allowed. The model is told when it reaches the last one. */
  maxRounds: number;
  container?: string | null;
  /** The reply streaming in: text and the start of tool calls. Never stored. */
  onActivity: (activity: Activity) => void;
  /** Called with each finished model round, before its tools run. This is the checkpoint. */
  onRound: (round: Round, index: number) => Promise<void>;
  /** Called with each finished tool call that the service ran. */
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

/** Adds the model's reply to the conversation. A reply that continues a paused one joins it. */
export function appendReply(messages: Turn[], content: Block[]) {
  const last = messages.at(-1);
  if (last?.role === "assistant" && Array.isArray(last.content)) last.content.push(...content);
  else messages.push({ role: "assistant", content: [...content] });
}

/**
 * The tool loop: ask the model, run the tools it calls, send the results back, and repeat until
 * it answers without calling a tool. It knows nothing about storage. The caller records progress
 * through `onRound` and `onTool`, which together are enough to rebuild `messages` and resume.
 */
export async function toolLoop(options: LoopOptions): Promise<LoopResult> {
  const { model, system, tools, context, maxRounds, onActivity, onRound, onTool } = options;
  const messages = [...options.messages];
  let container = options.container ?? null;

  for (let index = options.roundsDone ?? 0; ; index++) {
    const round = await model.round(
      {
        system,
        messages,
        tools: tools.specs(),
        providerTools: tools.provider,
        servers: tools.servers,
        container,
        signal: context.signal,
      },
      onActivity,
    );
    container = round.container ?? container;
    await onRound(round, index);
    appendReply(messages, round.content);

    // The provider paused a long turn of its own tools. Asking again continues it.
    if (round.stopReason === "pause_turn" && index + 1 < maxRounds) continue;

    const calls = toolCalls(round.content);
    // A reply cut short can hold a half-written tool call, so only a clean tool_use stop runs tools.
    if (round.stopReason !== "tool_use" || !calls.length) {
      return { stopReason: round.stopReason, exhausted: false };
    }
    if (index + 1 >= maxRounds) return { stopReason: round.stopReason, exhausted: true };

    // Calls from one round run together. This is how several teammates work at the same time.
    const results: Block[] = await Promise.all(
      calls.map(async (call) => {
        context.signal.throwIfAborted();
        const outcome = await tools.call(call.name, call.input, { ...context, callId: call.id });
        await onTool(call, outcome);
        return {
          type: "tool_result",
          tool_use_id: call.id,
          content: outcome.output,
          ...(outcome.isError ? { is_error: true } : {}),
        };
      }),
    );
    if (index + 2 >= maxRounds) results.push({ type: "text", text: LAST_ROUND_NOTE });
    messages.push({ role: "user", content: results });
  }
}
