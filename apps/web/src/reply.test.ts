import { expect, test } from "vitest";
import { mentionAt, parts } from "./reply.ts";

test("a tool call sits between the text written before and after it", () => {
  const step = { id: "t1", runId: "r1", title: "Calculator", summary: "", isError: false, at: 11 };
  expect(parts("Let me see.\n\nThat comes to 48.", [step])).toEqual([
    { text: "Let me see." },
    { step },
    { text: "That comes to 48." },
  ]);
});

test("a mention being typed is found at the caret", () => {
  expect(mentionAt("ask @sa", 7)).toEqual({ start: 4, query: "sa" });
});
