import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { Hub } from "./hub.ts";
import { anthropicModel, mockModel } from "./model.ts";
import { newDeps, recover } from "./runs.ts";
import { supabaseStore } from "./store.ts";
import { calculator } from "./tools/calculator.ts";
import { fileTools } from "./tools/files.ts";
import { leadTools } from "./tools/lead.ts";
import { ToolRegistry } from "./tools/registry.ts";

const { SUPABASE_URL, SUPABASE_SECRET_KEY, ANTHROPIC_API_KEY, BITTY_MODEL, BITTY_DAILY_TOKENS } =
  process.env;
if (!SUPABASE_URL || !SUPABASE_SECRET_KEY) {
  throw new Error("Set SUPABASE_URL and SUPABASE_SECRET_KEY. See .env.example.");
}

const model = ANTHROPIC_API_KEY ? anthropicModel(BITTY_MODEL || undefined) : mockModel();
if (!ANTHROPIC_API_KEY)
  console.log("ANTHROPIC_API_KEY is not set. Replies come from a mock model.");

/** Tools the model provider runs. They need a real model. */
const providers = ANTHROPIC_API_KEY
  ? [
      {
        key: "web",
        title: "The web",
        description: "Search the web and read pages",
        specs: [
          { type: "web_search_20260318", name: "web_search" },
          // A cap on each page keeps one long document from filling the context.
          { type: "web_fetch_20260318", name: "web_fetch", max_content_tokens: 15_000 },
        ],
      },
      {
        key: "code",
        title: "Code",
        description: "Run code in a private sandbox",
        specs: [{ type: "code_execution_20260521", name: "code_execution" }],
      },
    ]
  : [];

const deps = newDeps({
  store: supabaseStore(SUPABASE_URL, SUPABASE_SECRET_KEY),
  model,
  hub: new Hub(),
  tools: new ToolRegistry(
    [calculator, ...fileTools, ...leadTools],
    [
      { key: "files", title: "Files", description: "Read and write workspace files" },
      { key: "calculate", title: "Calculator", description: "Do exact arithmetic" },
    ],
    providers,
  ),
});
if (BITTY_DAILY_TOKENS) deps.limits.dailyTokens = Number(BITTY_DAILY_TOKENS);

const port = Number(process.env.API_PORT ?? 8787);
serve({ fetch: createApp(deps).fetch, port }, () => {
  console.log(`server listening on :${port}`);
  // Pick up any work that was in progress when the service last stopped.
  recover(deps).catch((error) => console.error("recovering runs failed:", error));
});
