import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { type Deps, startReply, stopRun } from "./runs.ts";

const MAX_BODY_LENGTH = 20_000;

/** The HTTP API. Every route lives under /api so the web client can proxy one prefix. */
export function createApp(deps: Deps) {
  const app = new Hono().basePath("/api");

  app.get("/health", (c) => c.json({ ok: true }));

  const signedInUser = async (header: string | undefined) => {
    const token = header?.replace(/^Bearer /, "");
    return token ? deps.store.userIdFromToken(token) : null;
  };

  /** The tools an agent can be given. */
  app.get("/tools", (c) => c.json(deps.tools.list()));

  /** Send a message to a session. The response streams the reply as server-sent events. */
  app.post("/sessions/:sessionId/messages", async (c) => {
    const userId = await signedInUser(c.req.header("authorization"));
    if (!userId) return c.json({ error: "Sign in to send messages." }, 401);

    const session = await deps.store.sessionForUser(c.req.param("sessionId"), userId);
    if (!session) return c.json({ error: "We couldn't find that chat." }, 404);

    const input: unknown = await c.req.json().catch(() => null);
    const body = (input as { body?: unknown } | null)?.body;
    if (typeof body !== "string" || !body.trim() || body.length > MAX_BODY_LENGTH) {
      return c.json({ error: "That message is empty or too long." }, 400);
    }

    const run = await startReply(deps, session, userId, body.trim());
    return streamSSE(c, async (stream) => {
      for await (const event of deps.live.subscribe(run.id)) {
        await stream.writeSSE({ event: event.type, data: JSON.stringify(event) });
      }
    });
  });

  /** Stop a run that is still working. Whatever it has written so far is kept. */
  app.post("/runs/:runId/stop", async (c) => {
    const userId = await signedInUser(c.req.header("authorization"));
    if (!userId) return c.json({ error: "Sign in to do that." }, 401);

    const run = await deps.store.runForUser(c.req.param("runId"), userId);
    if (!run) return c.json({ error: "We couldn't find that reply." }, 404);

    stopRun(deps, run.id);
    return c.json({ ok: true });
  });

  return app;
}
