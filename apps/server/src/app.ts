import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { type Deps, startReply } from "./runs.ts";

const MAX_BODY_LENGTH = 20_000;

/** The HTTP API. Every route lives under /api so the web client can proxy one prefix. */
export function createApp(deps: Deps) {
  const app = new Hono().basePath("/api");

  app.get("/health", (c) => c.json({ ok: true }));

  /** Send a message to a session. The response streams the reply as server-sent events. */
  app.post("/sessions/:sessionId/messages", async (c) => {
    const token = c.req.header("authorization")?.replace(/^Bearer /, "");
    const userId = token ? await deps.store.userIdFromToken(token) : null;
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

  return app;
}
