import Anthropic from "@anthropic-ai/sdk";
import { mentionedAgent, systemFor, turnsFor } from "./agents.ts";
import type { Hub, Step } from "./hub.ts";
import { appendReply, toolLoop } from "./loop.ts";
import type { Activity, Block, Model, Turn } from "./model.ts";
import type { Agent, Message, Run, RunEvent, Session, Store } from "./store.ts";
import type { ToolRegistry } from "./tools/registry.ts";

export type Deps = {
  store: Store;
  model: Model;
  hub: Hub;
  tools: ToolRegistry;
  /** Every run working in this process, so each one can be stopped. */
  active: Map<string, AbortController>;
  /** Runs started by a person. Only so many work at once. The rest wait their turn. */
  queue: { working: Set<string>; waiting: Run[] };
  limits: { dailyTokens: number; concurrent: number };
};

export const newDeps = (parts: Pick<Deps, "store" | "model" | "hub" | "tools">): Deps => ({
  ...parts,
  active: new Map(),
  queue: { working: new Set(), waiting: [] },
  limits: { dailyTokens: 5_000_000, concurrent: 8 },
});

/** The workspace has used its tokens for today. */
export class LimitReached extends Error {}

type Outcome = { status: "completed" | "failed" | "stopped"; text: string; error?: string };

const LEAD_ROUNDS = 60;
const AGENT_ROUNDS = 40;
const PASS = /^pass[.!]?$/i;
const INTERRUPTED =
  "This call was interrupted before it finished. Its effects are unknown. Check, then call it again if it is still needed.";

/**
 * Stores the user's message and queues a run that replies to it. An agent mentioned in the
 * message replies. Otherwise the default assistant does.
 * The run keeps going if the client disconnects, so the reply is always saved.
 */
export async function postMessage(deps: Deps, session: Session, userId: string, body: string) {
  const { store, hub, model } = deps;
  if ((await store.tokensToday(session.workspace_id)) >= deps.limits.dailyTokens) {
    throw new LimitReached();
  }

  const agent = mentionedAgent(body, await store.agentsInSession(session.id));
  const message = await store.addMessage({
    workspace_id: session.workspace_id,
    session_id: session.id,
    author: "user",
    user_id: userId,
    body,
  });
  await store.touchSession(session.id);
  hub.emit(session.workspace_id, { type: "message", sessionId: session.id, message });

  if (!session.title) {
    void model
      .title(body)
      .catch(() => "")
      .then((title) => store.nameSession(session.id, (title || body).slice(0, 80)))
      .then(() => hub.emit(session.workspace_id, { type: "session", sessionId: session.id }))
      .catch((error) => console.error("naming a chat failed:", error));
  }

  const run = await store.createRun({
    session,
    agentId: agent?.id ?? null,
    trigger: agent ? "mention" : "message",
  });
  await store.addRunEvent(run, "run.created", { message_id: message.id });
  enqueue(deps, run);
  return { message, run };
}

/** Starts a run a person asked for, or makes it wait when the service is busy. */
function enqueue(deps: Deps, run: Run) {
  const { queue, limits } = deps;
  if (queue.working.size >= limits.concurrent) {
    queue.waiting.push(run);
    return;
  }
  queue.working.add(run.id);
  void begin(deps, run).finally(() => {
    queue.working.delete(run.id);
    const next = queue.waiting.shift();
    if (next) enqueue(deps, next);
  });
}

/** Works a run to its end. A delegated run stops when the run that asked for it stops. */
function begin(deps: Deps, run: Run, parent?: AbortSignal): Promise<Outcome> {
  const controller = new AbortController();
  if (parent?.aborted) controller.abort();
  parent?.addEventListener("abort", () => controller.abort(), { once: true });
  deps.active.set(run.id, controller);
  return work(deps, run, controller.signal).finally(() => deps.active.delete(run.id));
}

/** Stops a run. Whatever it has written so far is kept. */
export async function stopRun(deps: Deps, run: Run) {
  const { store, hub, queue, active } = deps;
  const waiting = queue.waiting.findIndex((queued) => queued.id === run.id);
  if (waiting === -1) {
    active.get(run.id)?.abort();
    return;
  }
  queue.waiting.splice(waiting, 1);
  hub.finish(await store.finishRun(run, "stopped"), null);
}

/** Stops everything working in a chat. */
export async function stopSession(deps: Deps, sessionId: string) {
  const unfinished = await deps.store.unfinishedRuns();
  await Promise.all(
    unfinished.filter((run) => run.session_id === sessionId).map((run) => stopRun(deps, run)),
  );
}

/**
 * Picks up after a restart. Runs a person started are resumed from their event logs or queued
 * again. Delegated runs are closed, because the run that asked for them will ask again.
 */
export async function recover(deps: Deps) {
  for (const run of await deps.store.unfinishedRuns()) {
    if (run.parent_run_id) await deps.store.finishRun(run, "stopped", "The work was interrupted.");
    else enqueue(deps, run);
  }
}

/** The text of a reply. Pieces written either side of a tool call become separate paragraphs. */
function proseOf(content: Block[]) {
  let prose = "";
  let gap = false;
  for (const block of content) {
    if (block.type !== "text") gap = true;
    else {
      prose += gap && prose ? `\n\n${block.text}` : block.text;
      gap = false;
    }
  }
  return prose;
}

/** What a run had done before it was interrupted, rebuilt from its event log. */
function replay(events: RunEvent[], runId: string) {
  const turns: Turn[] = [];
  const steps: Step[] = [];
  const outputs = new Map<string, Block>();
  let text = "";
  let rounds = 0;
  let container: string | null = null;
  let finished = false;

  for (const { type, payload } of events) {
    if (type !== "tool.completed") continue;
    const id = String(payload.tool_use_id);
    steps.push({
      id,
      runId,
      title: String(payload.title),
      summary: String(payload.summary),
      status: payload.is_error ? "error" : "done",
      at: Number(payload.at ?? 0),
    });
    outputs.set(id, {
      type: "tool_result",
      tool_use_id: id,
      content: String(payload.output ?? ""),
      ...(payload.is_error ? { is_error: true } : {}),
    });
  }

  for (const { type, payload } of events) {
    if (type !== "round.completed") continue;
    const content = payload.content as Block[];
    rounds++;
    container = (payload.container as string | null) ?? container;
    const written = proseOf(content).trim();
    if (written) text += text ? `\n\n${written}` : written;
    appendReply(turns, content);
    finished = payload.stop_reason !== "tool_use" && payload.stop_reason !== "pause_turn";
    if (payload.stop_reason !== "tool_use") continue;
    const calls = content.filter((block) => block.type === "tool_use");
    turns.push({
      role: "user",
      content: calls.map(
        (call) =>
          outputs.get(String(call.id)) ?? {
            type: "tool_result",
            tool_use_id: call.id,
            content: INTERRUPTED,
            is_error: true,
          },
      ),
    });
  }
  return { turns, steps, text, rounds, container, finished };
}

/** What to tell the user when a run fails. The detail stays in the event log. */
function explain(error: unknown) {
  if (error instanceof Anthropic.APIError && (error.status === 429 || error.status === 529)) {
    return "The model is busy right now. Give it a moment and try again.";
  }
  return "Something went wrong on our side. Try that again.";
}

/**
 * One run: a participant reads the chat, works with its tools and writes one message.
 * Every kind of agent work goes through here. Only the participant and the trigger differ.
 */
async function work(deps: Deps, run: Run, signal: AbortSignal): Promise<Outcome> {
  const { store, model, hub, tools } = deps;
  const listening = run.trigger === "listen";
  // The reply so far, across every round. Rounds are separated by a blank line.
  let text = "";
  // True after a tool call or the end of a round, so the next text starts a new paragraph.
  let gap = false;
  let agent: Agent | null = null;
  let announced = false;

  const save = (): Promise<Message> =>
    store.addMessage({
      workspace_id: run.workspace_id,
      session_id: run.session_id,
      author: agent ? "agent" : "assistant",
      agent_id: agent?.id ?? null,
      body: text.trim(),
      run_id: run.id,
    });

  const close = async (outcome: Outcome, message: Message | null) => {
    const finished = await store.finishRun(run, outcome.status, outcome.error);
    if (announced) hub.finish(finished, message);
    return outcome;
  };

  try {
    await store.startRun(run);
    const [team, connections, history, events] = await Promise.all([
      store.agentsInSession(run.session_id),
      store.connections(run.workspace_id),
      store.listMessages(run.session_id),
      store.runEvents(run.id),
    ]);
    if (run.agent_id) {
      agent = team.find((member) => member.id === run.agent_id) ?? null;
      if (!agent) throw new Error("The agent is no longer in this chat.");
    }

    // Anything this run did before a restart. A new run has done nothing.
    const before = replay(events, run.id);
    text = before.text;
    gap = before.rounds > 0;
    let { container } = before;
    const used = { input: run.input_tokens, output: run.output_tokens };

    hub.start({
      run: { ...run, status: "running" },
      text: listening ? "" : text,
      steps: before.steps,
    });
    announced = true;

    const toolset = tools.toolset(agent, connections);
    /** Where each call sits in the reply, and what is known about it while it streams. */
    const calls = new Map<string, { name: string; server?: string; at: number }>();
    const show = (id: string, status: Step["status"], input?: unknown) => {
      const call = calls.get(id);
      if (!call) return;
      const label = toolset.label(call.name, input, call.server);
      const known = hub.steps(run.id).find((step) => step.id === id);
      hub.step(run.id, {
        id,
        runId: run.id,
        title: label.title,
        summary: label.summary || known?.summary || "",
        status,
        at: call.at,
      });
    };
    const onActivity = (activity: Activity) => {
      if (activity.type === "text") {
        const piece = gap && text ? `\n\n${activity.text}` : activity.text;
        gap = false;
        text += piece;
        if (!listening) hub.delta(run.id, piece);
      } else if (activity.type === "call") {
        const { id, name, server } = activity;
        gap = true;
        calls.set(id, { name, server, at: text.trim().length });
        show(id, "running");
      } else if (activity.type === "input") show(activity.id, "running", activity.input);
      else show(activity.id, activity.isError ? "error" : "done");
    };

    if (!before.finished) {
      const result = await toolLoop({
        model,
        system: systemFor(run, agent, team, tools.choices(connections)),
        tools: toolset,
        context: {
          run,
          agent,
          signal,
          store,
          hub,
          team,
          async delegate(teammate, task, callId) {
            const child = await store.createRun({
              session: { id: run.session_id, workspace_id: run.workspace_id },
              agentId: teammate.id,
              trigger: "delegation",
              parent: { runId: run.id, callId },
              task,
            });
            const outcome = await begin(deps, child, signal);
            signal.throwIfAborted();
            if (outcome.status !== "completed") {
              throw new Error(`${teammate.name} could not finish the task. ${outcome.error ?? ""}`);
            }
            return outcome.text;
          },
        },
        messages: [...turnsFor(run, agent, history, team), ...before.turns],
        roundsDone: before.rounds,
        maxRounds: agent ? AGENT_ROUNDS : LEAD_ROUNDS,
        container,
        onActivity,
        async onRound(round, index) {
          gap = true;
          container = round.container ?? container;
          used.input += round.usage.inputTokens;
          used.output += round.usage.outputTokens;
          await store.addRunEvent(run, "round.completed", {
            index,
            content: round.content,
            stop_reason: round.stopReason,
            model: round.model,
            usage: round.usage,
            container,
          });
          await store.setUsage(run, used.input, used.output);
          // Calls the provider ran are finished by now. Record them so they show after a reload.
          for (const block of round.content) {
            if (block.type !== "server_tool_use" && block.type !== "mcp_tool_use") continue;
            const id = String(block.id);
            const step = hub.steps(run.id).find((known) => known.id === id);
            if (!step) continue;
            if (step.status === "running") hub.step(run.id, { ...step, status: "done" });
            await store.addRunEvent(run, "tool.completed", {
              tool_use_id: id,
              name: block.name,
              input: block.input,
              is_error: step.status === "error",
              title: step.title,
              summary: step.summary,
              at: step.at,
              provider: true,
            });
          }
        },
        async onTool(call, outcome) {
          const at = calls.get(call.id)?.at ?? text.trim().length;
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
          hub.step(run.id, {
            id: call.id,
            runId: run.id,
            title: outcome.title,
            summary: outcome.summary,
            status: outcome.isError ? "error" : "done",
            at,
          });
        },
      });
      if (result.stopReason === "refusal") throw new Error("The model declined to reply.");
    }

    // A listener with nothing to add stays quiet.
    if (listening && (!text.trim() || PASS.test(text.trim()))) {
      await store.addRunEvent(run, "run.completed", { message_id: null });
      return await close({ status: "completed", text: "" }, null);
    }
    if (!text.trim()) throw new Error("The model did not return a reply.");

    const message = await save();
    await store.addRunEvent(run, "run.completed", { message_id: message.id });
    const outcome = await close({ status: "completed", text: text.trim() }, message);
    if (!run.parent_run_id && !listening) void invite(deps, run);
    return outcome;
  } catch (error) {
    if (signal.aborted) {
      // Keep whatever was written before the stop.
      const message = text.trim() && !listening ? await save().catch(() => null) : null;
      await store
        .addRunEvent(run, "run.stopped", { message_id: message?.id ?? null })
        .catch(() => {});
      return close({ status: "stopped", text: text.trim() }, message).catch(() => ({
        status: "stopped" as const,
        text: text.trim(),
      }));
    }
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`run ${run.id} failed:`, error);
    await store.addRunEvent(run, "run.failed", { error: detail }).catch(() => {});
    const failure: Outcome = { status: "failed", text: "", error: explain(error) };
    return close(failure, null).catch(() => failure);
  }
}

/** After a reply, every listening agent in the chat gets a chance to add something. */
async function invite(deps: Deps, after: Run) {
  try {
    const team = await deps.store.agentsInSession(after.session_id);
    for (const agent of team) {
      if (!agent.listens || agent.id === after.agent_id) continue;
      const run = await deps.store.createRun({
        session: { id: after.session_id, workspace_id: after.workspace_id },
        agentId: agent.id,
        trigger: "listen",
      });
      enqueue(deps, run);
    }
  } catch (error) {
    console.error("starting listeners failed:", error);
  }
}
