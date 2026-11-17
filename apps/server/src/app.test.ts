import { expect, test } from "vitest";
import { createApp } from "./app.ts";
import { LiveRuns } from "./live.ts";
import { mockModel } from "./model.ts";
import type { Agent, Message, Run, Session, Store } from "./store.ts";
import { calculator } from "./tools/calculator.ts";
import { ToolRegistry } from "./tools/registry.ts";

const session = { id: "s1", workspace_id: "w1", title: "" } as Session;

function memoryStore(agents: Agent[] = []): Store & { messages: Message[] } {
  const messages: Message[] = [];
  return {
    messages,
    userIdFromToken: async () => "u1",
    sessionForUser: async () => session,
    runForUser: async () => null,
    listMessages: async () => messages,
    agentsInSession: async () => agents,
    addMessage: async (message) => {
      const row = { id: `m${messages.length + 1}`, ...message } as Message;
      messages.push(row);
      return row;
    },
    touchSession: async () => {},
    createRun: async (_session, agentId) =>
      ({ id: "r1", workspace_id: "w1", session_id: "s1", agent_id: agentId }) as Run,
    addRunEvent: async () => {},
    finishRun: async () => {},
  };
}

async function send(store: Store, body: string) {
  const app = createApp({
    store,
    model: mockModel(0),
    live: new LiveRuns(),
    tools: new ToolRegistry([calculator]),
    active: new Map(),
  });
  const response = await app.request("/api/sessions/s1/messages", {
    method: "POST",
    headers: { authorization: "Bearer token", "content-type": "application/json" },
    body: JSON.stringify({ body }),
  });
  return response.text();
}

test("a question with arithmetic is answered with the calculator and saved", async () => {
  const store = memoryStore();

  const stream = await send(store, "What is 12 * 4?");

  expect(stream).toContain("event: done");
  expect(store.messages.at(-1)?.body).toBe("That comes to 48.");
});

test("a mentioned agent replies under its own name", async () => {
  const sage = { id: "a1", name: "Sage", instructions: "", tools: ["calculate"] } as Agent;
  const store = memoryStore([sage]);

  await send(store, "@sage what is 12 * 4?");

  expect(store.messages.at(-1)).toMatchObject({ author: "agent", agent_id: "a1" });
});
