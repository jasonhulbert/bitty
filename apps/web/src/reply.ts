import type { Step } from "./api.ts";

/** A piece of a reply: some text, or a tool call that happened at that point. */
export type Part = { text: string } | { step: Step };

/** Splits a reply's text around its tool calls, in the order they happened. */
export function parts(body: string, steps: Step[]): Part[] {
  const out: Part[] = [];
  let from = 0;
  for (const step of steps) {
    const at = Math.min(Math.max(step.at, from), body.length);
    const text = body.slice(from, at).trim();
    if (text) out.push({ text });
    out.push({ step });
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
