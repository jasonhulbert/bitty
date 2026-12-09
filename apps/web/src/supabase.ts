import type { Database } from "@bitty/shared";
import { createClient } from "@supabase/supabase-js";

export type Tables = Database["public"]["Tables"];
export type Session = Tables["sessions"]["Row"];
export type Message = Tables["messages"]["Row"];
export type Agent = Tables["agents"]["Row"];
export type Run = Tables["runs"]["Row"];
export type PlanStep = Tables["plan_steps"]["Row"];
export type WorkFile = Tables["files"]["Row"];

/** Reads go through row-level security, so this client only sees the signed-in user's data. */
export const supabase = createClient<Database>(
  import.meta.env.VITE_SUPABASE_URL,
  import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY,
);
