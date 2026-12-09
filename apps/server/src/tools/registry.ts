import { z } from "zod";
import type { Hub } from "../hub.ts";
import type { Block } from "../model.ts";
import type { Agent, Connection, Run, Store } from "../store.ts";

/** What a tool knows about the work it is part of. */
export type ToolContext = {
  run: Run;
  /** The agent doing the work. Null is the default assistant. */
  agent: Agent | null;
  /** The id of this call. */
  callId: string;
  signal: AbortSignal;
  store: Store;
  hub: Hub;
  /** The agents in the chat. */
  team: Agent[];
  /** Hands a task to a teammate and resolves with its report. */
  delegate(agent: Agent, task: string, callId: string): Promise<string>;
};

/**
 * Everything about a tool in one place: what the model is told, how its input is checked,
 * what it does, and how its call reads to a person.
 */
export type Tool<Input = unknown> = {
  /** The name the model calls. */
  name: string;
  /** What a person sees while it runs and after, such as "Wrote a file". */
  title: string;
  /** The capability that grants it. "lead" tools belong to the default assistant only. */
  capability: string;
  /** Tells the model what the tool does and when to use it. */
  description: string;
  input: z.ZodType<Input>;
  run(input: Input, context: ToolContext): Promise<string>;
  /** One short line for the chat describing the call. `output` is missing while it runs. */
  summarize(input: Input, output?: string): string;
};

export const defineTool = <Input>(tool: Tool<Input>): Tool<Input> => tool;

/** Something a person can let an agent use. It grants one or more tools. */
export type Capability = { key: string; title: string; description: string };

/** Tools the model provider runs itself. The service only declares them. */
export type ProviderTools = Capability & { specs: Block[] };

/** The shape a model provider needs to offer a tool. */
export type ToolSpec = { name: string; description: string; input_schema: Record<string, unknown> };

export type ToolOutcome = { output: string; isError: boolean; title: string; summary: string };

export type McpServer = { name: string; url: string; token: string | null };

const LEAD = "lead";
const connectionKey = (name: string) => `connection:${name}`;

/** How a call the provider ran reads in the chat. */
function providerLabel(name: string, input: unknown): { title: string; summary: string } {
  const field = (key: string) => {
    const value = (input as Record<string, unknown> | null)?.[key];
    return typeof value === "string" ? value : "";
  };
  if (name === "web_search") return { title: "Searched the web", summary: field("query") };
  if (name === "web_fetch") return { title: "Read a page", summary: field("url") };
  if (name === "text_editor_code_execution") {
    return { title: "Edited a sandbox file", summary: field("path") };
  }
  const code = field("command") || field("code");
  return { title: "Ran code", summary: code.split("\n")[0] ?? "" };
}

/** The tools one participant may use in one run. */
export class Toolset {
  private tools: Map<string, Tool>;
  /** Provider tools and connection toolsets, passed to the model as they are. */
  readonly provider: Block[];
  readonly servers: McpServer[];

  constructor(tools: Tool[], provider: Block[], servers: McpServer[]) {
    this.tools = new Map(tools.map((tool) => [tool.name, tool]));
    this.provider = provider;
    this.servers = servers;
  }

  specs(): ToolSpec[] {
    return [...this.tools.values()].map((tool) => ({
      name: tool.name,
      description: tool.description,
      input_schema: z.toJSONSchema(tool.input) as Record<string, unknown>,
    }));
  }

  /** How a call reads in the chat, from as much of it as is known so far. */
  label(name: string, input?: unknown, server?: string): { title: string; summary: string } {
    if (server) return { title: `Used ${server}`, summary: name.replaceAll("_", " ") };
    const tool = this.tools.get(name);
    if (!tool) return providerLabel(name, input);
    const parsed = input === undefined ? null : tool.input.safeParse(input);
    return { title: tool.title, summary: parsed?.success ? tool.summarize(parsed.data) : "" };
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
      return failed(error instanceof Error ? error.message : "The tool failed.");
    }
  }
}

export class ToolRegistry {
  private tools: Tool[];
  private providers: ProviderTools[];
  private capabilities: Capability[];

  constructor(
    // biome-ignore lint/suspicious/noExplicitAny: tools with different inputs share one list
    tools: Tool<any>[],
    /** The capabilities the tools belong to, in the order a person sees them. */
    capabilities: Capability[],
    providers: ProviderTools[] = [],
  ) {
    this.tools = tools;
    this.capabilities = capabilities;
    this.providers = providers;
  }

  /** What a person can let an agent use, including the workspace's connections. */
  choices(connections: Connection[]): Capability[] {
    return [
      ...this.capabilities,
      ...this.providers.map(({ key, title, description }) => ({ key, title, description })),
      ...connections.map(({ name, url }) => ({
        key: connectionKey(name),
        title: name,
        description: new URL(url).host,
      })),
    ];
  }

  /** The tools for an agent's capabilities. The default assistant gets everything. */
  toolset(agent: Agent | null, connections: Connection[]): Toolset {
    const allowed = (key: string) => (agent ? agent.tools.includes(key) : true);
    const servers = connections
      .filter(({ name }) => allowed(connectionKey(name)))
      .map(({ name, url, token }) => ({ name, url, token }));
    return new Toolset(
      this.tools.filter((tool) => (tool.capability === LEAD ? !agent : allowed(tool.capability))),
      [
        ...this.providers.filter(({ key }) => allowed(key)).flatMap(({ specs }) => specs),
        ...servers.map(({ name }) => ({ type: "mcp_toolset", mcp_server_name: name })),
      ],
      servers,
    );
  }
}
