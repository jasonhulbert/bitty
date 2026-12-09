import type { Message } from "./store.ts";

/** A finished tool call, as the chat shows it. `at` is how much of the reply was written before it. */
export type Step = {
  id: string;
  runId: string;
  title: string;
  summary: string;
  isError: boolean;
  at: number;
};

/** What a client hears while a run is in progress. `done`, `stopped` and `error` end the stream. */
export type LiveEvent =
  | { type: "started"; runId: string; agentId: string | null; message: Message }
  | { type: "delta"; text: string }
  | { type: "tool"; step: Step }
  | { type: "done"; message: Message }
  | { type: "stopped"; message: Message | null }
  | { type: "error"; message: string };

type Channel = { events: LiveEvent[]; listeners: Set<() => void>; closed: boolean };

/**
 * In-memory fan-out of live run output. Text deltas pass through here and are never stored.
 * A late subscriber gets everything the run has said so far.
 */
export class LiveRuns {
  private channels = new Map<string, Channel>();

  open(runId: string) {
    this.channels.set(runId, { events: [], listeners: new Set(), closed: false });
  }

  publish(runId: string, event: LiveEvent) {
    const channel = this.channels.get(runId);
    if (!channel) return;
    channel.events.push(event);
    for (const wake of channel.listeners) wake();
  }

  close(runId: string) {
    const channel = this.channels.get(runId);
    if (!channel) return;
    channel.closed = true;
    for (const wake of channel.listeners) wake();
    this.channels.delete(runId);
  }

  async *subscribe(runId: string): AsyncGenerator<LiveEvent> {
    const channel = this.channels.get(runId);
    if (!channel) return;
    let next = 0;
    while (true) {
      while (next < channel.events.length) yield channel.events[next++] as LiveEvent;
      if (channel.closed) return;
      let wake = () => {};
      await new Promise<void>((resolve) => {
        wake = resolve;
        channel.listeners.add(wake);
      });
      channel.listeners.delete(wake);
    }
  }
}
