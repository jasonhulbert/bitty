import type { LiveRuns } from "./live.ts";
import type { Model, Turn } from "./model.ts";
import type { Run, Session, Store } from "./store.ts";

export type Deps = { store: Store; model: Model; live: LiveRuns };

const TITLE_LENGTH = 60;

/**
 * Stores the user's message and starts a run that replies to it.
 * The run keeps going if the client disconnects, so the reply is always saved.
 */
export async function startReply(deps: Deps, session: Session, userId: string, body: string) {
  const { store, live } = deps;
  const message = await store.addMessage({
    workspace_id: session.workspace_id,
    session_id: session.id,
    author: "user",
    user_id: userId,
    body,
  });
  await store.touchSession(session, body.slice(0, TITLE_LENGTH));

  const run = await store.createRun(session);
  await store.addRunEvent(run, "run.started", { message_id: message.id });
  live.open(run.id);
  live.publish(run.id, { type: "started", runId: run.id, message });

  void reply(deps, run);
  return run;
}

async function reply({ store, model, live }: Deps, run: Run) {
  try {
    const history = await store.listMessages(run.session_id);
    const turns = history.flatMap((m): Turn[] =>
      m.author === "user" || m.author === "assistant" ? [{ role: m.author, text: m.body }] : [],
    );

    const result = await model.reply(turns, (text) =>
      live.publish(run.id, { type: "delta", text }),
    );
    await store.addRunEvent(run, "model.completed", {
      model: result.model,
      stop_reason: result.stopReason,
      usage: result.usage,
    });
    if (result.stopReason === "refusal" || !result.text) {
      throw new Error("The model did not return a reply.");
    }

    const message = await store.addMessage({
      workspace_id: run.workspace_id,
      session_id: run.session_id,
      author: "assistant",
      body: result.text,
      run_id: run.id,
    });
    await store.addRunEvent(run, "run.completed", { message_id: message.id });
    await store.finishRun(run, "completed");
    live.publish(run.id, { type: "done", message });
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    console.error(`run ${run.id} failed:`, error);
    await store.addRunEvent(run, "run.failed", { error: detail }).catch(() => {});
    await store.finishRun(run, "failed", detail).catch(() => {});
    live.publish(run.id, {
      type: "error",
      message: "Something went wrong. Try sending that again.",
    });
  } finally {
    live.close(run.id);
  }
}
