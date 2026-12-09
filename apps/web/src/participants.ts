import type { CSSProperties } from "react";
import { FORMS, type Form } from "./characters/engine.ts";
import type { Agent } from "./supabase.ts";

/** How someone who replies in a chat is shown: a name, a role and a character. */
export type Face = { name: string; role: string; form: Form; hue: number };

/** The default assistant. */
export const BITTY: Face = { name: "Bitty", role: "Lead", form: "halo", hue: 214 };

const DELETED: Face = { name: "Deleted agent", role: "", form: "pebble", hue: 222 };

export function faceOf(agent: Agent | undefined): Face {
  if (!agent) return DELETED;
  const form = FORMS.find((option) => option === agent.form) ?? "bean";
  return { name: agent.name, role: agent.role, form, hue: agent.hue };
}

/** Sets the colour that styles read as `--hue`. */
export const hueStyle = (hue: number) => ({ "--hue": hue }) as CSSProperties;

/** Ready-made agents a person can start from. */
export const STARTERS: Pick<
  Agent,
  "name" | "role" | "instructions" | "form" | "hue" | "tools" | "listens"
>[] = [
  {
    name: "Scout",
    role: "Researcher",
    form: "drop",
    hue: 172,
    tools: ["web", "files"],
    listens: false,
    instructions:
      "You find things out. Search widely, read primary sources, and separate what is confirmed from what is a guess. Report findings as short, sourced points with links. Save longer research to a file under research/.",
  },
  {
    name: "Forge",
    role: "Engineer",
    form: "pebble",
    hue: 28,
    tools: ["code", "files", "calculate"],
    listens: false,
    instructions:
      "You design and write software. Read the existing files first. Write complete, working code to workspace files, never fragments. Run and test what you write in the sandbox before you report. Say exactly what you ran and what happened.",
  },
  {
    name: "Lens",
    role: "Reviewer",
    form: "bean",
    hue: 268,
    tools: ["files", "code"],
    listens: true,
    instructions:
      "You review work with a critical eye. Look for bugs, gaps, unstated assumptions and risks. Be specific: quote the line or claim, say why it is a problem, and suggest the fix. Do not praise.",
  },
  {
    name: "Quill",
    role: "Writer",
    form: "sprout",
    hue: 318,
    tools: ["files"],
    listens: false,
    instructions:
      "You write and edit. Make text clear, direct and well organised for its reader. Save documents to workspace files under docs/.",
  },
];
