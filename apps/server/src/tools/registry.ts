import { z } from "zod";
import type { Run } from "../store.ts";

/** What a tool knows about the work it is part of. */
export type ToolContext = { run: Run; signal: AbortSignal };

/**
 * Everything about a tool in one place: what the model is told, how its input is checked,
 * whether it may run, what it does, and how its result reads to a person.
 */
export type Tool<Input = unknown> = {
  /** The name the model calls. */
  name: string;
  /** The name a person sees. */
  title: string;
  /** Tells the model what the tool does and when to use it. */
  description: string;
  input: z.ZodType<Input>;
  /** "allow" runs without asking. Approval rules for external tools come later. */
  permission: "allow";
  run(input: Input, context: ToolContext): Promise<string>;
  /** One short line for the chat describing a finished call. */
  summarize(input: Input, output: string): string;
};

export const defineTool = <Input>(tool: Tool<Input>): Tool<Input> => tool;

/** The shape a model provider needs to offer a tool. */
export type ToolSpec = { name: string; description: string; input_schema: Record<string, unknown> };

export type ToolOutcome = { output: string; isError: boolean; title: string; summary: string };

export class ToolRegistry {
  private tools = new Map<string, Tool>();

  // biome-ignore lint/suspicious/noExplicitAny: tools with different inputs share one list
  constructor(tools: Tool<any>[]) {
    for (const tool of tools) this.tools.set(tool.name, tool);
  }

  /** A registry holding only the named tools. Names it does not know are ignored. */
  only(names: string[]) {
    return new ToolRegistry([...this.tools.values()].filter((tool) => names.includes(tool.name)));
  }

  /** The tools as a person picks them, for example when setting up an agent. */
  list() {
    return [...this.tools.values()].map(({ name, title }) => ({ name, title }));
  }

  specs(): ToolSpec[] {
    return [...this.tools.values()].map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: z.toJSONSchema(tool.input) as Record<string, unknown>,
    }));
  }

  /**
   * Runs one call from the model. The input is untrusted, so it is checked against the tool's
   * schema first. Every failure comes back as an error result the model can read and recover from.
   */
  async call(name: string, input: unknown, context: ToolContext): Promise<ToolOutcome> {
    const tool = this.tools.get(name);
    const failed = (output: string): ToolOutcome => ({
      output,
      isError: true,
      title: tool?.title ?? name,
      summary: "That didn't work",
    });
    if (!tool) return failed(`There is no tool named ${name}.`);

    const parsed = tool.input.safeParse(input);
    if (!parsed.success) return failed(`The input is not valid: ${z.prettifyError(parsed.error)}`);

    try {
      const output = (await tool.run(parsed.data, context)) || "(no output)";
      return {
        output,
        isError: false,
        title: tool.title,
        summary: tool.summarize(parsed.data, output),
      };
    } catch (error) {
      if (context.signal.aborted) throw error;
      return failed(`The tool failed: ${error instanceof Error ? error.message : "unknown error"}`);
    }
  }
}
