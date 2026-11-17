import { expect, test } from "vitest";
import { createApp } from "./app.ts";
import { LiveRuns } from "./live.ts";
import { mockModel } from "./model.ts";
import type { Message, Run, Session, Store } from "./store.ts";

const session = { id: "s1", workspace_id: "w1", title: "" } as Session;

function memoryStore(): Store & { messages: Message[] } {
  const messages: Message[] = [];
  return {
    messages,
    userIdFromToken: async () => "u1",
    sessionForUser: async () => session,
    listMessages: async () => messages,
    addMessage: async (message) => {
      const row = { id: `m${messages.length + 1}`, ...message } as Message;
      messages.push(row);
      return row;
    },
    touchSession: async () => {},
    createRun: async () => ({ id: "r1", workspace_id: "w1", session_id: "s1" }) as Run,
    addRunEvent: async () => {},
    finishRun: async () => {},
  };
}

test("sending a message streams a reply and saves it", async () => {
  const store = memoryStore();
  const app = createApp({ store, model: mockModel(0), live: new LiveRuns() });

  const response = await app.request("/api/sessions/s1/messages", {
    method: "POST",
    headers: { authorization: "Bearer token", "content-type": "application/json" },
    body: JSON.stringify({ body: "hello" }),
  });
  const stream = await response.text();

  expect(stream).toContain("event: done");
  expect(store.messages.map((m) => m.author)).toEqual(["user", "assistant"]);
});
