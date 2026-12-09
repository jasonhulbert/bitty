import type { LiveRun, Step } from "./api.ts";
import type { Message, Run } from "./supabase.ts";

/** One run as the chat shows it: what it wrote, what it did, and the work it handed off. */
export type RunNode = {
  run: Run;
  body: string;
  steps: Step[];
  /** True while the run is still working. */
  live: boolean;
  /** Delegated runs, by the id of the step that started them. */
  children: Map<string, RunNode>;
};

export type Item = { key: string; at: string } & (
  | { kind: "user"; message: Message }
  | { kind: "run"; node: RunNode }
);

/** Everything a chat's thread is built from. */
export type ThreadData = {
  messages: Message[];
  runs: Run[];
  steps: Step[];
  live: Record<string, LiveRun>;
};

/**
 * The thread, oldest first: what people wrote and what each run did in reply. Delegated runs
 * sit inside the run that asked for them. A listener that stayed quiet is left out.
 */
export function buildThread({ messages, runs, steps, live }: ThreadData): Item[] {
  const rows = new Map(runs.map((run) => [run.id, run]));
  for (const view of Object.values(live)) rows.set(view.run.id, view.run);

  const nodes = new Map<string, RunNode>();
  for (const run of rows.values()) {
    const view = live[run.id];
    const saved = messages.find((message) => message.run_id === run.id);
    nodes.set(run.id, {
      run,
      body: view ? view.text : (saved?.body ?? ""),
      steps: view ? view.steps : steps.filter((step) => step.runId === run.id),
      live: !!view,
      children: new Map(),
    });
  }
  for (const node of nodes.values()) {
    const { parent_run_id: parent, parent_call_id: call } = node.run;
    if (parent && call) nodes.get(parent)?.children.set(call, node);
  }

  const items: Item[] = messages
    .filter((message) => message.author === "user")
    .map((message) => ({ kind: "user", key: message.id, at: message.created_at, message }));
  for (const node of nodes.values()) {
    const { run } = node;
    if (run.parent_run_id) continue;
    const quiet = !node.body && (run.trigger === "listen" || run.status === "completed");
    if (!quiet) items.push({ kind: "run", key: run.id, at: run.created_at, node });
  }
  return items.sort((a, b) => a.at.localeCompare(b.at));
}

/** A piece of a reply: some text, or the tool calls made at that point. */
export type Part = { text: string } | { steps: Step[] };

/** Splits a reply's text around its tool calls, in the order they happened. */
export function parts(body: string, steps: Step[]): Part[] {
  const out: Part[] = [];
  let from = 0;
  for (const step of steps) {
    const at = Math.min(Math.max(step.at, from), body.length);
    const text = body.slice(from, at).trim();
    if (text) out.push({ text });
    const last = out.at(-1);
    if (last && "steps" in last) last.steps.push(step);
    else out.push({ steps: [step] });
    from = at;
  }
  const rest = body.slice(from).trim();
  if (rest) out.push({ text: rest });
  return out;
}

/** The mention being typed just before the caret, if there is one. */
export function mentionAt(text: string, caret: number) {
  const match = /(?:^|\s)@([^\s@]*)$/.exec(text.slice(0, caret));
  if (!match) return null;
  const query = match[1] ?? "";
  return { start: caret - query.length - 1, query: query.toLowerCase() };
}
