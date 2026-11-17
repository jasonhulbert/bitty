import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { LiveRuns } from "./live.ts";
import { anthropicModel, mockModel } from "./model.ts";
import { supabaseStore } from "./store.ts";
import { calculator } from "./tools/calculator.ts";
import { ToolRegistry } from "./tools/registry.ts";

const { SUPABASE_URL, SUPABASE_SECRET_KEY, ANTHROPIC_API_KEY, BITTY_MODEL } = process.env;
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  throw new Error("Set SUPABASE_URL and SUPABASE_SECRET_KEY. See .env.example.");
}

const model = ANTHROPIC_API_KEY ? anthropicModel(BITTY_MODEL) : mockModel();
if (!ANTHROPIC_API_KEY)
  console.log("ANTHROPIC_API_KEY is not set. Replies come from a mock model.");

const app = createApp({
  store: supabaseStore(SUPABASE_URL, SUPABASE_SECRET_KEY),
  model,
  live: new LiveRuns(),
  tools: new ToolRegistry([calculator]),
  active: new Map(),
});

const port = Number(process.env.API_PORT ?? 8787);
serve({ fetch: app.fetch, port }, () => console.log(`server listening on :${port}`));
