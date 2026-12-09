import { expect, test } from "vitest";
import { createApp } from "./app.ts";
import { Hub } from "./hub.ts";
import { type Block, type Model, mockModel, type Round } from "./model.ts";
import { newDeps } from "./runs.ts";
import type { Agent, Message, Run, Session, Store } from "./store.ts";
import { calculator } from "./tools/calculator.ts";
import { leadTools } from "./tools/lead.ts";
import { ToolRegistry } from "./tools/registry.ts";

const session = { id: "s1", workspace_id: "w1", title: "Named" } as Session;

function memoryStore(agents: Agent[] = []) {
  const messages: Message[] = [];
  const runs: Run[] = [];
  const store: Partial<Store> = {
    userIdFromToken: async () => "u1",
    sessionForUser: async () => session,
    listMessages: async () => messages,
    agentsInSession: async () => agents,
    addMessage: async (message) => {
      const row = { id: `m${messages.length + 1}`, ...message } as Message;
      messages.push(row);
      return row;
    },
    touchSession: async () => {},
    createRun: async ({ agentId, trigger, parent, task }) => {
      const run = {
        id: `r${runs.length + 1}`,
        workspace_id: "w1",
        session_id: "s1",
        agent_id: agentId,
        trigger,
        parent_run_id: parent?.runId ?? null,
        task: task ?? null,
        input_tokens: 0,
        output_tokens: 0,
      } as Run;
      runs.push(run);
      return run;
    },
    startRun: async () => {},
    addRunEvent: async () => {},
    runEvents: async () => [],
    setUsage: async () => {},
    finishRun: async (run, status) => ({ ...run, status }),
    tokensToday: async () => 0,
    connections: async () => [],
  };
  return { messages, store: store as Store };
}

/** Sends a message and waits until the reply to it is finished. */
async function send(store: Store, model: Model, body: string) {
  const hub = new Hub();
  const tools = new ToolRegistry([calculator, ...leadTools], []);
  const app = createApp(newDeps({ store, model, hub, tools }));
  const events = hub.subscribe("w1", new AbortController().signal);
  await app.request("/api/sessions/s1/messages", {
    method: "POST",
    headers: { authorization: "Bearer token", "content-type": "application/json" },
    body: JSON.stringify({ body }),
  });
  for await (const event of events) {
    if (event.type === "run.finished" && !event.run.parent_run_id) return;
  }
}

test("a question with arithmetic is answered with the calculator and saved", async () => {
  const { store, messages } = memoryStore();

  await send(store, mockModel(0), "What is 12 * 4?");

  expect(messages.at(-1)?.body).toBe("That comes to 48.");
});

test("a mentioned agent replies under its own name", async () => {
  const sage = {
    id: "a1",
    name: "Sage",
    instructions: "",
    role: "",
    tools: ["calculate"],
  } as Agent;
  const { store, messages } = memoryStore([sage]);

  await send(store, mockModel(0), "@sage what is 12 * 4?");

  expect(messages.at(-1)).toMatchObject({ author: "agent", agent_id: "a1" });
});

test("the assistant hands a task to a teammate and uses the report", async () => {
  const sage = {
    id: "a1",
    name: "Sage",
    instructions: "",
    role: "",
    tools: [] as string[],
  } as Agent;
  const { store, messages } = memoryStore([sage]);
  const round = (content: Block[], stopReason: string): Round => ({
    content,
    stopReason,
    model: "script",
    usage: { inputTokens: 0, outputTokens: 0 },
    container: null,
  });
  const say = (text: string, onActivity: Parameters<Model["round"]>[1]) => {
    onActivity({ type: "text", text });
    return round([{ type: "text", text }], "end_turn");
  };
  /** The lead delegates once, then repeats what came back. The teammate reports. */
  const model: Model = {
    title: async () => "",
    async round({ system, messages }, onActivity) {
      if (system.startsWith("You are Sage")) return say("Sage's report", onActivity);
      const last = messages.at(-1)?.content;
      if (Array.isArray(last)) return say(`Done: ${last[0]?.content}`, onActivity);
      const input = { agent: "Sage", task: "Look into it" };
      return round([{ type: "tool_use", id: "c1", name: "delegate", input }], "tool_use");
    },
  };

  await send(store, model, "Please look into it");

  expect(messages.map((message) => message.body)).toEqual([
    "Please look into it",
    "Sage's report",
    "Done: Sage's report",
  ]);
});
