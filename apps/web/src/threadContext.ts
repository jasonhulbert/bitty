import { createContext } from "react";
import type { Agent } from "./supabase.ts";

/** What the thread needs from the workspace around it. */
export const ThreadContext = createContext<{ agents: Agent[]; openFile: (path: string) => void }>({
  agents: [],
  openFile: () => {},
});
