import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { type Deps, LimitReached, postMessage, stopRun, stopSession } from "./runs.ts";

const MAX_BODY_LENGTH = 40_000;
const PING_MS = 5_000;

/** The HTTP API. Every route lives under /api so the web client can proxy one prefix. */
export function createApp(deps: Deps) {
  const { store } = deps;
  const app = new Hono<{ Variables: { userId: string } }>().basePath("/api");

  app.get("/health", (c) => c.json({ ok: true }));

  // Everything else needs a signed-in user.
  app.use(async (c, next) => {
    const token = c.req.header("authorization")?.replace(/^Bearer /, "");
    const userId = token ? await store.userIdFromToken(token) : null;
    if (!userId) return c.json({ error: "Sign in to do that." }, 401);
    c.set("userId", userId);
    await next();
  });

  const workspace = async (userId: string) => {
    const id = await store.workspaceForUser(userId);
    if (!id) throw new Error("The user has no workspace.");
    return id;
  };

  /** Everything happening in the user's workspace, live, as server-sent events. */
  app.get("/events", async (c) => {
    const workspaceId = await workspace(c.get("userId"));
    return streamSSE(c, async (stream) => {
      const gone = new AbortController();
      stream.onAbort(() => gone.abort());
      // Proxies drop a quiet connection, so say something now and then.
      const ping = setInterval(() => void stream.writeSSE({ event: "ping", data: "{}" }), PING_MS);
      try {
        for await (const event of deps.hub.subscribe(workspaceId, gone.signal)) {
          await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
        }
      } finally {
        clearInterval(ping);
      }
    });
  });

  /** What an agent can be allowed to use. */
  app.get("/capabilities", async (c) => {
    const connections = await store.connections(await workspace(c.get("userId")));
    return c.json(deps.tools.choices(connections));
  });

  /** How much of today's allowance the workspace has used. */
  app.get("/usage", async (c) => {
    const used = await store.tokensToday(await workspace(c.get("userId")));
    return c.json({ used, limit: deps.limits.dailyTokens });
  });

  /** Send a message to a chat. The reply arrives on the event stream. */
  app.post("/sessions/:sessionId/messages", async (c) => {
    const session = await store.sessionForUser(c.req.param("sessionId"), c.get("userId"));
    if (!session) return c.json({ error: "We couldn't find that chat." }, 404);

    const input: unknown = await c.req.json().catch(() => null);
    const body = (input as { body?: unknown } | null)?.body;
    if (typeof body !== "string" || !body.trim() || body.length > MAX_BODY_LENGTH) {
      return c.json({ error: "That message is empty or too long." }, 400);
    }

    try {
      return c.json(await postMessage(deps, session, c.get("userId"), body.trim()));
    } catch (error) {
      if (!(error instanceof LimitReached)) throw error;
      return c.json({ error: "You've used today's allowance. It resets at midnight UTC." }, 429);
    }
  });

  /** Stop everything working in a chat. Whatever was written so far is kept. */
  app.post("/sessions/:sessionId/stop", async (c) => {
    const session = await store.sessionForUser(c.req.param("sessionId"), c.get("userId"));
    if (!session) return c.json({ error: "We couldn't find that chat." }, 404);
    await stopSession(deps, session.id);
    return c.json({ ok: true });
  });

  /** Stop one run. */
  app.post("/runs/:runId/stop", async (c) => {
    const run = await store.runForUser(c.req.param("runId"), c.get("userId"));
    if (!run) return c.json({ error: "We couldn't find that." }, 404);
    await stopRun(deps, run);
    return c.json({ ok: true });
  });

  /** The workspace's connections. Tokens never leave the service. */
  app.get("/connections", async (c) => {
    const connections = await store.connections(await workspace(c.get("userId")));
    return c.json(connections.map(({ id, name, url }) => ({ id, name, url })));
  });

  app.post("/connections", async (c) => {
    const input = (await c.req.json().catch(() => null)) as Record<string, unknown> | null;
    const name = String(input?.name ?? "")
      .trim()
      .toLowerCase();
    const url = String(input?.url ?? "").trim();
    const token = String(input?.token ?? "").trim() || null;
    if (!/^[a-z0-9][a-z0-9_-]{0,31}$/.test(name)) {
      return c.json({ error: "Use a short name with letters, numbers and dashes." }, 400);
    }
    if (!URL.canParse(url) || new URL(url).protocol !== "https:" || url.length > 500) {
      return c.json({ error: "That address needs to start with https://." }, 400);
    }
    const workspace_id = await workspace(c.get("userId"));
    const saved = await store.addConnection({ workspace_id, name, url, token });
    if (saved === "taken") {
      return c.json({ error: "You already have a connection with that name." }, 409);
    }
    return c.json({ id: saved.id, name: saved.name, url: saved.url });
  });

  app.delete("/connections/:id", async (c) => {
    await store.removeConnection(await workspace(c.get("userId")), c.req.param("id"));
    return c.json({ ok: true });
  });

  app.onError((error, c) => {
    console.error(error);
    return c.json({ error: "Something went wrong on our side. Try that again." }, 500);
  });

  return app;
}
