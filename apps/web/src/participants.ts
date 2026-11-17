import type { CSSProperties } from "react";
import { FORMS, type Form } from "./characters/engine.ts";
import type { Agent } from "./supabase.ts";

/** How someone who replies in a chat is shown: a name and a character. */
export type Face = { name: string; form: Form; hue: number };

/** The default assistant. */
export const BITTY: Face = { name: "Bitty", form: "halo", hue: 228 };

const DELETED: Face = { name: "Deleted agent", form: "pebble", hue: 222 };

export function faceOf(agent: Agent | undefined): Face {
  if (!agent) return DELETED;
  const form = FORMS.find((option) => option === agent.form) ?? "bean";
  return { name: agent.name, form, hue: agent.hue };
}

/** Sets the colour that styles read as `--hue`. */
export const hueStyle = (hue: number) => ({ "--hue": hue }) as CSSProperties;
