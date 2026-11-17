import type { Turn } from "./model.ts";
import type { Agent, Message } from "./store.ts";
import type { ToolRegistry } from "./tools/registry.ts";

/** Who a run works as: an agent, or the default assistant when `agent` is null. */
export type Persona = { agent: Agent | null; system: string; tools: ToolRegistry };

const ASSISTANT_NAME = "Bitty";

const SHARED = [
  "Other agents can take part in this chat. Their messages start with their name in square brackets.",
  "Never start your own replies that way.",
  "Write plain text. The chat does not render Markdown yet.",
].join(" ");

/** The default assistant can use every tool. An agent gets its own instructions and tools. */
export function persona(agent: Agent | null, tools: ToolRegistry): Persona {
  if (!agent) {
    const system = `You are ${ASSISTANT_NAME}, a friendly assistant in a chat workspace. Keep replies clear and conversational. ${SHARED}`;
    return { agent, system, tools };
  }
  const system = [
    `You are ${agent.name}, an agent in a chat workspace. Someone mentioned you, so reply to the latest message. ${SHARED}`,
    agent.instructions.trim() && `Your instructions:\n${agent.instructions.trim()}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  return { agent, system, tools: tools.only(agent.tools) };
}

/**
 * The agent a message is addressed to: the first `@name` that matches an agent in the chat.
 * Null means nobody was mentioned, so the default assistant replies.
 */
export function mentionedAgent(body: string, agents: Agent[]): Agent | null {
  const text = body.toLowerCase();
  let found: { agent: Agent; at: number } | null = null;
  for (const agent of agents) {
    const mention = `@${agent.name.toLowerCase()}`;
    for (let at = text.indexOf(mention); at !== -1; at = text.indexOf(mention, at + 1)) {
      // "@Sam" must not match inside "@Samantha".
      if (/[\p{L}\p{N}_]/u.test(text[at + mention.length] ?? "")) continue;
      const longer = found?.at === at && agent.name.length > found.agent.name.length;
      if (!found || at < found.at || longer) found = { agent, at };
      break;
    }
  }
  return found?.agent ?? null;
}

/**
 * The chat as one participant sees it. Its own messages are assistant turns.
 * Everyone else's are user turns, and other agents' messages carry their name.
 */
export function turnsFor(agent: Agent | null, history: Message[], agents: Agent[]): Turn[] {
  const names = new Map(agents.map((a) => [a.id, a.name]));
  return history.flatMap((message): Turn[] => {
    if (message.author === "user") return [{ role: "user", content: message.body }];
    if (message.author !== "assistant" && message.author !== "agent") return [];
    if (message.agent_id === (agent?.id ?? null) && (message.author === "agent") === !!agent) {
      return [{ role: "assistant", content: message.body }];
    }
    const name =
      message.author === "assistant"
        ? ASSISTANT_NAME
        : ((message.agent_id && names.get(message.agent_id)) ?? "Another agent");
    return [{ role: "user", content: `[${name}]: ${message.body}` }];
  });
}
