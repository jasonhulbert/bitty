# Bitty rebuild brief

Status: draft for review. Written 2026-11-16.

## Purpose

Bitty is a chat workspace where configurable agents, shown as small 3D characters, work alongside the user. This repository is the proof of concept. It proved the experience and is now reference material. The product will be rebuilt in a new repository on a foundation chosen up front.

This brief records what was decided, what carries over, and what to build first.

## Decisions

1. **Decided: hosted, multi-user product.** Not a local single-user tool.
2. **Decided: ground-up rebuild in a new repository.** Infrastructure, tooling and architecture are set before features. Retained pieces are ported in, not rewritten from notes.
3. **Decided: Supabase for Postgres, auth, row-level security, Realtime and storage.**
4. **Decided: the agent system is redesigned.** The current implementation is reference only. See "Agent system" below.
5. **Decided: multiple chat sessions**, with navigation that shows which agents are in each session.
6. **Decided: casual, straightforward interface copy.** No prototype or developer-facing language.
7. **Decided: characters are kept and restyled** toward a luminous glass look. See "Visual direction" below.
8. **Decided: a long-lived Node service runs all agent work.** Each model round is a checkpoint in the run's event log, so a run can resume after a restart and can move to a durable-execution platform later. Supabase Edge Functions are not used for runs. Confirm their current limits before closing this.
9. **Decided: the product pays for model calls for now**, with per-user metering and limits.
10. **Decided: a workspace owns everything.** One member per workspace at first. Teams come later without a migration.
11. **Decided: React, Vite, TypeScript and three.js stay** as the front-end stack.

## Architecture

### Parts

- **Web client.** Renders state and sends user actions. It runs no agent work.
- **Node service.** Runs the tool loop, executes tools, and is the only writer of runs, steps and run events.
- **Supabase.** The source of truth. The client reads through row-level security and subscribes to changes.

### Rules

- Every row carries a workspace id. Row-level security enforces ownership.
- The Node service uses the service key, which bypasses row-level security. It must check ownership itself on every request.
- The client may write simple user-owned records directly, such as agent settings. It never writes run data.
- A run is an append-only event log. The same log feeds live display, resume after reload, and history.
- Coarse events are stored: tool calls, outputs, step results, finished messages. Text deltas are streamed over Realtime Broadcast or from the service and are not stored one by one.
- Model output is untrusted. It is validated against a schema before it is stored, and it is never rendered as HTML.
- The model API key stays on the server.

### Data model

- **Workspace.** Owns everything below.
- **Agent.** Belongs to a workspace. Holds its profile, look, routines and enabled tools.
- **Session.** One chat. Belongs to a workspace.
- **Session member.** Links an agent to a session. Holds presence and the agent's read position in that session.
- **Message.** Belongs to a session.
- **Run.** One piece of agent work. Belongs to a session and an agent. Records its trigger.
- **Run event.** One entry in a run's log.
- **Plan and plan step.** The assistant's layout of work across agents, belonging to a session.
- **Tool permission.** Records that a user allowed an agent to use an external tool.

## Agent system

The goal is a foundation that accepts new tools and new ways of assisting without changes to core code. The specific capabilities are not known yet, so the design favours open extension points.

### Problems in the proof of concept

- A tool is spread across four places: schema, code, label, and a dispatch `switch`.
- Run types are hard-coded branches inside one 300-line function.
- That function also writes to the store and drives the interface, so it cannot run on a server.
- Passive help has one trigger: every turn.
- Output types are fixed to notes, step reports and chat posts.
- Tools read global state. Stop and approval are global.

### Design

- **A tool is one definition.** It holds the name, description, input schema, where it runs, its permission rule, its code, and how its result is shown. A registry collects definitions. Adding a tool is adding one file.
- **A tool receives a context.** The context names the workspace, session, agent and run, and gives scoped access to data. Tools never read global state.
- **A run is generic.** It is an agent, a session, a trigger, instructions, and a tool set. Listening, answering a mention, following a routine and doing delegated work are presets of the same run.
- **Triggers are events.** Examples are a posted message, a mention, a delegation, a schedule, and something added to the workspace. Passive help is an agent subscribed to events. Active help is a direct request.
- **A run emits events and has no side effects of its own.** Storage, the interface and the character animations subscribe to them.
- **Output types are open.** A note and a step report are two kinds among many.
- **Each run can be stopped on its own.**
- **Tool inputs are checked strictly** against their schemas.

### Open questions

- How external tools work when hosted. The proof of concept runs them on the dev server from a local config file. A hosted product most likely allows remote servers only, with per-user credentials. Confirm how `server/mcp.ts` connects before designing this.
- Whether "workflow" and "plan" remain the right two concepts under the generic run model.
- How runs are queued and resumed. Start with a Postgres-backed queue.

## What carries over

### Ported as code or close to it

- The tool loop's shape (`src/ai/loop.ts`). Add usage tracking, context management and prompt caching.
- Evidence checking (`src/ai/evidence.ts`). Quotes are verified against messages. Web sources count only when a tool returned that URL in the same run.
- The safe Markdown renderer (`src/components/Markdown.tsx`).
- The calculator (`calculate` in `src/ai/tools.ts`).
- The character engine's techniques and forms (`src/avatars/engine.ts`): one shared renderer, phases integrated per frame, springs stepped at a fixed interval.

### Carried as ideas

- Agents hand in work through tools.
- An agent's first use of an external tool asks the user.
- Plan steps retry once, and a looping plan is judged by a separate check.

### Reference only

- The controllers: `session.ts`, `agents.ts`, `plans.ts`.
- The data types and both stores.
- The prompts. They are written around the current run kinds.
- The interface copy and the styles.
- The server proxy and the MCP bridge.

## Experience

### Sessions

- A user can create, rename, switch between and delete sessions.
- Session navigation lists sessions and shows the agents in each one.
- Agents belong to the workspace and can be in several sessions at once.

### Copy

- Casual and straightforward.
- Written for a user of the product, never for a developer running it.
- A short voice guide is written first. All copy is written against it.

### Visual direction

- Reference: <https://dribbble.com/shots/27216757-AI-Agent-Thinking-Mode-Visual-Motion-Design>. Only one still frame was reviewed for this brief.
- The feel is luminous, volumetric and dark. A translucent glass body holds moving light, with small drifting particles. The palette runs from near-black through deep blue to pale cyan.
- The five character forms and the per-agent hue stay. The materials and lighting change.
- Activity shows as light. Thinking makes the inner light move faster or brighter. Idle is a slow drift.
- The reference is offline CGI. The real-time version approximates it. Prefer a rim-glow shader with animated inner light over true refraction, which is costly with many agents on one renderer.
- Test whether per-agent hues still read as one style. One option is neutral glass with hue carried by the inner light.
- The look can be explored in this repository before the rebuild, since the engine carries over.

## Build order

1. **Foundation.** New repository, Supabase project and local stack, Node service, lint, formatting, CI, and test setup.
2. **First slice.** A user signs in, creates a session, sends a message, and a server-side run streams a reply that persists across a reload. No agents, tools or characters.
3. **Agent core.** The tool registry, the generic run, run events, and the first triggers. Port the loop and evidence checking.
4. **Agents in sessions.** Agent records, session membership, mentions, passive listening, and outputs.
5. **Interface.** Session navigation, the chat, the restyled characters, and the copy pass.
6. **Delegation and plans**, redesigned on the generic run.
7. **External tools**, usage limits, and durable queued runs.

Step 2 comes before any agent work on purpose. It keeps the product usable end to end from the first weeks.

## Not in scope yet

- Teams and sharing.
- Billing.
- Export and import of agents.
- Evaluation fixtures. These become worthwhile after step 3, once runs can be replayed on the server.
