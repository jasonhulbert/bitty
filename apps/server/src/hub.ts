import type { Message, Run } from "./store.ts";

/** A tool call, as the chat shows it. `at` is how much of the reply was written before it. */
export type Step = {
  id: string;
  runId: string;
  title: string;
  summary: string;
  status: "running" | "done" | "error";
  at: number;
};

/** A run that is working right now, with everything it has produced so far. */
export type RunView = {
  run: Run;
  text: string;
  steps: Step[];
};

/** What a client hears about its workspace. Every event names the session it belongs to. */
export type HubEvent =
  /** Sent first: every run working when the client connected. */
  | { type: "snapshot"; runs: RunView[] }
  | { type: "run.started"; sessionId: string; view: RunView }
  | { type: "run.delta"; sessionId: string; runId: string; text: string }
  | { type: "run.step"; sessionId: string; runId: string; step: Step }
  | {
      type: "run.finished";
      sessionId: string;
      run: Run;
      message: Message | null;
      steps: Step[];
    }
  | { type: "message"; sessionId: string; message: Message }
  /** A chat was renamed or became active. */
  | { type: "session"; sessionId: string }
  | { type: "plan"; sessionId: string }
  | { type: "files" };

type Listener = (event: HubEvent) => void;

/**
 * Live output for every workspace, held in memory. Text deltas pass through here and are never
 * stored. A client that connects late gets a snapshot of the runs in progress.
 */
export class Hub {
  private listeners = new Map<string, Set<Listener>>();
  private views = new Map<string, RunView>();

  emit(workspaceId: string, event: HubEvent) {
    for (const listener of this.listeners.get(workspaceId) ?? []) listener(event);
  }

  start(view: RunView) {
    this.views.set(view.run.id, view);
    this.emit(view.run.workspace_id, { type: "run.started", sessionId: view.run.session_id, view });
  }

  delta(runId: string, text: string) {
    const view = this.views.get(runId);
    if (!view) return;
    view.text += text;
    const { workspace_id, session_id } = view.run;
    this.emit(workspace_id, { type: "run.delta", sessionId: session_id, runId, text });
  }

  /** Adds a step, or replaces the one with the same id. */
  step(runId: string, step: Step) {
    const view = this.views.get(runId);
    if (!view) return;
    const index = view.steps.findIndex((known) => known.id === step.id);
    if (index === -1) view.steps.push(step);
    else view.steps[index] = step;
    const { workspace_id, session_id } = view.run;
    this.emit(workspace_id, { type: "run.step", sessionId: session_id, runId, step });
  }

  steps(runId: string) {
    return this.views.get(runId)?.steps ?? [];
  }

  finish(run: Run, message: Message | null) {
    const steps = this.steps(run.id);
    this.views.delete(run.id);
    this.emit(run.workspace_id, {
      type: "run.finished",
      sessionId: run.session_id,
      run,
      message,
      steps,
    });
  }

  /** Every event for one workspace, starting with a snapshot, until `signal` aborts. */
  async *subscribe(workspaceId: string, signal: AbortSignal): AsyncGenerator<HubEvent> {
    const queue: HubEvent[] = [
      {
        type: "snapshot",
        runs: [...this.views.values()].filter((view) => view.run.workspace_id === workspaceId),
      },
    ];
    let wake = () => {};
    const listener: Listener = (event) => {
      queue.push(event);
      wake();
    };
    const listeners = this.listeners.get(workspaceId) ?? new Set();
    this.listeners.set(workspaceId, listeners);
    listeners.add(listener);
    signal.addEventListener("abort", () => wake(), { once: true });

    try {
      while (!signal.aborted) {
        while (queue.length) yield queue.shift() as HubEvent;
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
    } finally {
      listeners.delete(listener);
      if (!listeners.size) this.listeners.delete(workspaceId);
    }
  }
}
