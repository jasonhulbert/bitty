# Bitty: guide for working in this codebase

Bitty is a workspace where a team of agents, shown as small 3D characters, does real work with the user. Read `README.md` for setup and layout. Read `docs/rebuild-brief.md` for what the product is for and the decisions behind the architecture.

The proof of concept is in the sibling `bitty-poc` repository. It is reference material. Port the pieces the brief names; do not copy its structure.

## Commands

- `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` must pass before a change is done.
- After adding a migration, run `npx supabase migration up` and `npm run db:types`, and commit the regenerated types. `npm run db:reset` also applies migrations, but it erases local data.

## Architecture rules

- **The web client runs no agent work.** It renders state and sends user actions.
- **The Node service runs all agent work** and is the only writer of messages, runs, steps and run events.
- **Supabase is the source of truth.** The client reads through row-level security.
- **Every table has a `workspace_id`** and row-level security policies that use `private.is_member`.
- **The service key bypasses row-level security.** Every server route must check that the caller belongs to the workspace it touches.
- **The client may write simple user-owned records directly**: sessions, agents, session membership and files. It never writes run data.
- **A run is an append-only event log.** Each model round and tool result is a checkpoint, so a run resumes after a restart. See `replay` in `apps/server/src/runs.ts`.
- **All agent work is one kind of run.** A run takes a participant, a session and a trigger. The default assistant is the participant when no agent is named. New ways for agents to act are new triggers and a prompt preset in `apps/server/src/agents.ts`, not new code paths.
- **Live output goes through the hub** in `apps/server/src/hub.ts`: one event stream per workspace. The client never polls, and Supabase Realtime is not used.
- **A tool is one definition** in `apps/server/src/tools`, registered in `apps/server/src/index.ts`. It holds the schema, description, capability, code and call summary. A capability is what a user grants an agent.
- **Tools the model provider runs**, such as web search and code execution, are declared in `apps/server/src/index.ts` and never executed by the service.
- **Connection tokens are server-only.** The `connections` table has no client policies.
- **Model output is untrusted.** Validate it against a schema before storing it. Never render it as HTML.
- **Secrets stay on the server.** Only the Supabase URL and publishable key may reach the browser.

## Conventions

- The server's TypeScript runs directly on Node. Use only erasable syntax, and import local files with the `.ts` extension.
- Schema changes go in a new migration file. Never edit a migration that has been applied.
- Interface copy is casual and straightforward. Write for a user of the product, never for a developer running it.
- The interface is neutral so the characters carry the light. Use the tokens at the top of `apps/web/src/styles.css`. Add colour only where it means something.
- Editing a server file restarts the service under `npm run dev`. Runs in progress resume, but delegated work starts again.
