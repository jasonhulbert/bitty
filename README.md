# Bitty

A workspace where a team of agents, shown as small 3D characters, does real work with you. You describe an outcome. Bitty plans the work, hands tasks to your agents, and brings the results together.

This repository is the hosted product. The earlier proof of concept lives in `bitty-poc`. What the product is for and how it is built are in [docs/rebuild-brief.md](docs/rebuild-brief.md).

## Setup

You need Node 26 and Docker.

```bash
npm install
npm run db:start
npm run dev
```

`npm run db:start` runs Supabase locally in Docker and applies the migrations. It prints the local URLs and keys. `npm run dev` starts the web client on <http://localhost:5173> and the Node service on <http://localhost:8787>.

Copy `.env.example` to `.env` and fill in the two keys that `npm run db:start` printed. Set `ANTHROPIC_API_KEY` to use Claude. Without it, replies come from a mock model, and the web and code capabilities are not offered. Set `API_PORT` to move the Node service off port 8787.

## How it works

- **Bitty** is the lead. A plain message goes to Bitty. It answers, or it plans the work and hands tasks to agents in the chat. Several agents can work at the same time.
- **Agents** have a name, a role, instructions, a look and a set of capabilities. Create one from the sidebar, from a starter or from scratch. A new chat starts with your whole team in it.
- **Mentions.** A message that mentions an agent, such as `@Scout`, gets a reply from that agent. Typing `@` suggests the agents in the chat.
- **Listening.** An agent set to listen reads each exchange in its chats and adds a note when it has something useful to say.
- **Capabilities** are what an agent may use: workspace files, the calculator, the web, code execution, and each connection.
- **Files** are text documents that agents write and that last across chats. The panel beside the chat shows them, next to the plan.
- **Connections** are remote MCP servers, added in Settings. Their tokens stay on the server.
- **Work keeps going.** A run continues when the browser closes. After a restart, the service resumes runs from their event logs.
- **Usage.** Each workspace has a daily token allowance, set with `BITTY_DAILY_TOKENS`.

## Character lab

While `npm run dev` is running, <http://localhost:5173/#lab> shows every character shape, with controls for its activity and color. It needs no sign-in. The production app never loads it.

## Layout

- `apps/web` is the web client: React, Vite and TypeScript. It renders state and sends user actions.
- `apps/server` is the Node service: Hono. It runs all agent work and streams it to the client. Node runs its TypeScript directly, so it has no build step.
- `packages/shared` holds types used by both. `database.ts` is generated from the database schema.
- `supabase` holds the local stack config and the migrations.

## Commands

- `npm run dev` starts the web client and the Node service.
- `npm run lint` checks formatting and lint rules. `npm run format` fixes what it can.
- `npm run typecheck`, `npm test` and `npm run build` check each workspace.
- `npm run db:start` and `npm run db:stop` start and stop local Supabase.
- `npm run db:reset` rebuilds the local database from the migrations.
- `npm run db:types` regenerates `packages/shared/src/database.ts`. Run it after every migration.
