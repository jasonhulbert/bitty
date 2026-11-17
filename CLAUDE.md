# Bitty: guide for working in this codebase

Bitty is a chat workspace where configurable agents, shown as small 3D characters, work alongside the user. Read `README.md` for setup and layout. Read `docs/rebuild-brief.md` for the decisions behind the architecture and the build order.

The proof of concept is in the sibling `bitty-poc` repository. It is reference material. Port the pieces the brief names; do not copy its structure.

## Commands

- `npm run lint`, `npm run typecheck`, `npm test` and `npm run build` must pass before a change is done.
- After adding a migration, run `npm run db:reset` and `npm run db:types`, and commit the regenerated types.

## Architecture rules

- **The web client runs no agent work.** It renders state and sends user actions.
- **The Node service runs all agent work** and is the only writer of messages, runs, steps and run events.
- **Supabase is the source of truth.** The client reads through row-level security.
- **Every table has a `workspace_id`** and row-level security policies that use `private.is_member`.
- **The service key bypasses row-level security.** Every server route must check that the caller belongs to the workspace it touches.
- **The client may write simple user-owned records directly**, such as sessions. It never writes run data.
- **A run is an append-only event log.** Each model round is a checkpoint so a run can resume after a restart.
- **All agent work is one kind of run.** A run takes a participant, a session and a trigger. The default assistant is the participant when no agent is named. New ways for agents to act are new triggers, not new code paths.
- **A tool is one definition** in `apps/server/src/tools`, registered in `apps/server/src/index.ts`. It holds the schema, description, permission rule, code and result summary.
- **Model output is untrusted.** Validate it against a schema before storing it. Never render it as HTML.
- **Secrets stay on the server.** Only the Supabase URL and publishable key may reach the browser.

## Conventions

- The server's TypeScript runs directly on Node. Use only erasable syntax, and import local files with the `.ts` extension.
- Schema changes go in a new migration file. Never edit a migration that has been applied.
- Interface copy is casual and straightforward. Write for a user of the product, never for a developer running it.
