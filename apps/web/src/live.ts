import { useSyncExternalStore } from "react";
import { events, type HubEvent, type LiveRun } from "./api.ts";

/**
 * The live picture of the workspace: every run working right now, kept current from the
 * service's event stream. The connection is retried for as long as someone is signed in.
 */
type State = { runs: Record<string, LiveRun>; online: boolean };

let state: State = { runs: {}, online: false };
const watchers = new Set<() => void>();
const handlers = new Set<(event: HubEvent) => void>();

function set(next: State) {
  state = next;
  for (const watcher of watchers) watcher();
}

/** One event applied to the runs in progress. */
export function reduce(runs: Record<string, LiveRun>, event: HubEvent): Record<string, LiveRun> {
  if (event.type === "snapshot") {
    return Object.fromEntries(event.runs.map((view) => [view.run.id, view]));
  }
  if (event.type === "run.started") return { ...runs, [event.view.run.id]: event.view };
  if (event.type === "run.finished") {
    const { [event.run.id]: _, ...rest } = runs;
    return rest;
  }
  if (event.type !== "run.delta" && event.type !== "run.step") return runs;
  const view = runs[event.runId];
  if (!view) return runs;
  if (event.type === "run.delta") {
    return { ...runs, [event.runId]: { ...view, text: view.text + event.text } };
  }
  const known = view.steps.some((step) => step.id === event.step.id);
  const steps = known
    ? view.steps.map((step) => (step.id === event.step.id ? event.step : step))
    : [...view.steps, event.step];
  return { ...runs, [event.runId]: { ...view, steps } };
}

/** Opens the event stream. Returns a function that closes it. */
export function connectLive() {
  const closed = new AbortController();
  (async () => {
    for (let wait = 500; !closed.signal.aborted; wait = Math.min(wait * 2, 8000)) {
      try {
        for await (const event of events(closed.signal)) {
          wait = 500;
          for (const handler of handlers) handler(event);
          set({ runs: reduce(state.runs, event), online: true });
        }
      } catch {
        // Fall through and try again.
      }
      if (closed.signal.aborted) break;
      set({ ...state, online: false });
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  })();
  return () => {
    closed.abort();
    set({ runs: {}, online: false });
  };
}

/** Hears every event as it arrives. Returns a function that stops listening. */
export function onEvent(handler: (event: HubEvent) => void) {
  handlers.add(handler);
  return () => void handlers.delete(handler);
}

export const liveRuns = () => state.runs;

const subscribe = (watcher: () => void) => {
  watchers.add(watcher);
  return () => void watchers.delete(watcher);
};

export const useLive = () => useSyncExternalStore(subscribe, () => state);
