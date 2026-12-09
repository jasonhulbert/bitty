import { mentionedAgent, type Persona, persona, turnsFor } from "./agents.ts";
import type { LiveRuns } from "./live.ts";
import { toolLoop } from "./loop.ts";
import type { Model } from "./model.ts";
import type { Agent, Run, Session, Store } from "./store.ts";
import type { ToolRegistry } from "./tools/registry.ts";

export type Deps = {
  store: Store;
  model: Model;
  live: LiveRuns;
  tools: ToolRegistry;
  /** Runs working in this process, so each one can be stopped. */
  active: Map<string, AbortController>;
};

const TITLE_LENGTH = 60;
const MAX_ROUNDS = 8;

/**
 * Stores the user's message and starts a run that replies to it. An agent mentioned in the
 * message replies. Otherwise the default assistant does.
 * The run keeps going if the client disconnects, so the reply is always saved.
 */
export async function startReply(deps: Deps, session: Session, userId: string, body: string) {
  const { store, live } = deps;
  const agents = await store.agentsInSession(session.id);
  const agent = mentionedAgent(body, agents);
  const message = await store.addMessage({
    workspace_id: session.workspace_id,
    session_id: session.id,
    author: "user",
    user_id: userId,
    body,
  });
  await store.touchSession(session, body.slice(0, TITLE_LENGTH));

  const run = await store.createRun(session, agent?.id ?? null, agent ? "mention" : "message");
  await store.addRunEvent(run, "run.started", { message_id: message.id });
  live.open(run.id);
  live.publish(run.id, { type: "started", runId: run.id, agentId: run.agent_id, message });

  const controller = new AbortController();
  deps.active.set(run.id, controller);
  void work(deps, run, persona(agent, deps.tools), agents, controller.signal);
  return run;
}

export function stopRun(deps: Deps, runId: string) {
  deps.active.get(runId)?.abort();
}

/**
 * One run: a participant reads the chat, works with its tools and writes one message.
 * Every kind of agent work goes through here. Only the participant and the trigger differ.
 */
async function work(
  { store, model, live, active }: Deps,
  run: Run,
  { agent, system, tools }: Persona,
  agents: Agent[],
  signal: AbortSignal,
) {
  // The reply so far, across every round. Rounds are separated by a blank line.
  let text = "";
  let roundEnded = false;

  const save = () =>
    store.addMessage({
      workspace_id: run.workspace_id,
      session_id: run.session_id,
      author: agent ? "agent" : "assistant",
      agent_id: agent?.id ?? null,
      body: text.trim(),
      run_id: run.id,
    });

  try {
    const history = await store.listMessages(run.session_id);
    const messages = turnsFor(agent, history, agents);

    const result = await toolLoop({
      model,
      system,
      tools,
      context: { run, signal },
      messages,
      maxRounds: MAX_ROUNDS,
      onText(delta) {
        const piece = roundEnded && text ? `\n\n${delta}` : delta;
        roundEnded = false;
        text += piece;
        live.publish(run.id, { type: "delta", text: piece });
      },
      async onRound(round, index) {
        roundEnded = true;
        await store.addRunEvent(run, "round.completed", {
          index,
          content: round.content,
          stop_reason: round.stopReason,
          model: round.model,
          usage: round.usage,
        });
      },
      async onTool(call, outcome) {
        // Where the call sits in the saved reply, so the chat can show it in place.
        const at = text.trim().length;
        await store.addRunEvent(run, "tool.completed", {
          tool_use_id: call.id,
          name: call.name,
          input: call.input,
          output: outcome.output,
          is_error: outcome.isError,
          title: outcome.title,
          summary: outcome.summary,
          at,
        });
        const { title, summary, isError } = outcome;
        live.publish(run.id, {
          type: "tool",
          step: { id: call.id, runId: run.id, title, summary, isError, at },
        });
      },
    });

    if (result.stopReason === "refusal" || !text.trim()) {
      throw new Error("The model did not return a reply.");
    }
    const message = await save();
    await store.addRunEvent(run, "run.completed", { message_id: message.id });
    await store.finishRun(run, "completed");
    live.publish(run.id, { type: "done", message });
  } catch (error) {
    if (signal.aborted) {
      // Keep whatever was written before the stop.
      const message = text.trim() ? await save().catch(() => null) : null;
      await store
        .addRunEvent(run, "run.stopped", { message_id: message?.id ?? null })
        .catch(() => {});
      await store.finishRun(run, "stopped").catch(() => {});
      live.publish(run.id, { type: "stopped", message });
    } else {
      const detail = error instanceof Error ? error.message : String(error);
      console.error(`run ${run.id} failed:`, error);
      await store.addRunEvent(run, "run.failed", { error: detail }).catch(() => {});
      await store.finishRun(run, "failed", detail).catch(() => {});
      live.publish(run.id, {
        type: "error",
        message: "Something went wrong. Try sending that again.",
      });
    }
  } finally {
    active.delete(run.id);
    live.close(run.id);
  }
}
