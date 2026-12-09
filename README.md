# Bitty

A chat workspace where configurable agents, shown as small 3D characters, work alongside you.

This repository is the hosted product. The earlier proof of concept lives in `bitty-poc`. The plan for this rebuild is in [docs/rebuild-brief.md](docs/rebuild-brief.md).

## Setup

You need Node 26 and Docker.

```bash
npm install
npm run db:start
npm run dev
```

`npm run db:start` runs Supabase locally in Docker and applies the migrations. It prints the local URLs and keys. `npm run dev` starts the web client on <http://localhost:5173> and the Node service on <http://localhost:8787>.

Copy `.env.example` to `.env` and fill in the two keys that `npm run db:start` printed. Replies come from a mock model until you set `ANTHROPIC_API_KEY`. Set `API_PORT` to move the Node service off port 8787.

## Agents

An agent has a name, instructions, a shape, a color and a set of allowed tools. Create one from the sidebar, then add it to a chat. A plain message gets a reply from Bitty, the default assistant. A message that mentions an agent, such as `@Sage`, gets a reply from that agent. Typing `@` in a chat suggests the agents in it.

## Character lab

While `npm run dev` is running, <http://localhost:5173/#lab> shows every character shape, with controls for its activity and color. It needs no sign-in. The production app never loads it.

## Layout

- `apps/web` is the web client: React, Vite and TypeScript. It renders state and sends user actions.
- `apps/server` is the Node service: Hono. It will run all agent work. Node runs its TypeScript directly, so it has no build step.
- `packages/shared` holds types used by both. `database.ts` is generated from the database schema.
- `supabase` holds the local stack config and the migrations.

## Commands

- `npm run dev` starts the web client and the Node service.
- `npm run lint` checks formatting and lint rules. `npm run format` fixes what it can.
- `npm run typecheck`, `npm test` and `npm run build` check each workspace.
- `npm run db:start` and `npm run db:stop` start and stop local Supabase.
- `npm run db:reset` rebuilds the local database from the migrations.
- `npm run db:types` regenerates `packages/shared/src/database.ts`. Run it after every migration.
