import { z } from "zod";
import { defineTool } from "./registry.ts";

const named = <T extends { name: string }>(list: T[], name: string) =>
  list.find((item) => item.name.toLowerCase() === name.trim().replace(/^@/, "").toLowerCase());

const delegate = defineTool({
  name: "delegate",
  title: "Handed off a task",
  capability: "lead",
  description:
    "Hand a task to a teammate in this chat and get back their report. The teammate works on their own with their own tools, and can read the chat and the workspace files. Write the task so it stands alone: the goal, the constraints, what to return, and which files to read or write. Call this several times in one turn to have teammates work at the same time.",
  input: z.object({
    agent: z.string().describe("The teammate's name"),
    task: z.string().min(1).describe("Everything the teammate needs to do the work well"),
  }),
  async run({ agent, task }, context) {
    const teammate = named(context.team, agent);
    if (!teammate) {
      const names = context.team.map((member) => member.name).join(", ");
      throw new Error(
        names
          ? `Nobody named ${agent} is in this chat. The team is: ${names}.`
          : "No agents are in this chat, so there is nobody to hand this to. Do it yourself.",
      );
    }
    return context.delegate(teammate, task, context.callId);
  },
  summarize: ({ agent, task }) => `${agent}: ${task.split("\n")[0]}`,
});

const setPlan = defineTool({
  name: "update_plan",
  title: "Updated the plan",
  capability: "lead",
  description:
    "Set this chat's plan. The user sees it beside the chat. Send every step each time, since this replaces the whole plan. Use it for work with several parts: set it before you start, mark a step active when work on it begins, and done when it ends. Keep steps short and concrete. Send an empty list to clear the plan.",
  input: z.object({
    steps: z
      .array(
        z.object({
          title: z.string().min(1).max(200).describe("What the step achieves, in a few words"),
          status: z.enum(["pending", "active", "done", "skipped"]),
          owner: z
            .string()
            .nullable()
            .describe("The teammate doing the step, or null when you do it yourself"),
          note: z.string().max(300).nullable().describe("A short result or reason, or null"),
        }),
      )
      .max(24),
  }),
  async run({ steps }, { store, hub, run, team }) {
    await store.setPlan(
      { id: run.session_id, workspace_id: run.workspace_id },
      steps.map((step) => ({
        title: step.title,
        status: step.status,
        agent_id: (step.owner && named(team, step.owner)?.id) || null,
        note: step.note ?? "",
      })),
    );
    hub.emit(run.workspace_id, { type: "plan", sessionId: run.session_id });
    return "The plan is saved.";
  },
  summarize({ steps }) {
    const done = steps.filter((step) => step.status === "done").length;
    return steps.length ? `${done} of ${steps.length} done` : "Cleared";
  },
});

export const leadTools = [delegate, setPlan];
