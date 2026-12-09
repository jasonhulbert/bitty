import { expect, test } from "vitest";
import type { Step } from "./api.ts";
import type { Message, Run } from "./supabase.ts";
import { buildThread, mentionAt, parts } from "./thread.ts";

const step = (id: string, runId: string, at: number) => ({ id, runId, at }) as Step;

test("a reply is split around its tool calls", () => {
  const used = [step("c1", "r1", 11)];
  expect(parts("Let me see. That comes to 48.", used)).toEqual([
    { text: "Let me see." },
    { steps: used },
    { text: "That comes to 48." },
  ]);
});

test("a mention being typed is found at the caret", () => {
  expect(mentionAt("ask @sa", 7)).toEqual({ start: 4, query: "sa" });
});

test("delegated work sits inside the reply that asked for it", () => {
  const messages = [
    { id: "m1", author: "user", created_at: "1", run_id: null },
    { id: "m2", author: "agent", created_at: "3", run_id: "r2", body: "Report" },
    { id: "m3", author: "assistant", created_at: "4", run_id: "r1", body: "Done" },
  ] as Message[];
  const runs = [
    { id: "r1", created_at: "2", status: "completed" },
    { id: "r2", created_at: "2.5", status: "completed", parent_run_id: "r1", parent_call_id: "c1" },
  ] as Run[];

  const thread = buildThread({ messages, runs, steps: [], live: {} });

  expect(thread.map((item) => item.key)).toEqual(["m1", "r1"]);
  const reply = thread[1];
  expect(reply?.kind === "run" && reply.node.children.get("c1")?.body).toBe("Report");
});
