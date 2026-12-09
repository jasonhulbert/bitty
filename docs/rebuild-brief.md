# Bitty brief

Status: current. First written 2026-11-16. Rewritten 2026-12-09 to state the product's ambition and to record what is built.

## Purpose

Bitty is a workspace where a team of agents does real work with you. You describe an outcome. Bitty, the lead assistant, plans the work, hands tasks to the right agents, and brings the results together. Each agent is a small 3D character with its own instructions and tools.

Bitty is meant for software engineering and other complex, long-horizon tasks. That sets the bar for every part of the product:

- **Work outlasts a reply.** A task can take many model rounds and many tool calls. It keeps going when the browser closes, and it resumes after the service restarts.
- **Work is done by a team.** Bitty delegates. Several agents can work at the same time. Agents can also listen and speak up without being asked.
- **Work produces things.** Agents write files in the workspace: specs, code, reports and notes. Files are the durable record, and every agent can read them.
- **Work reaches outside.** Agents search the web, read pages, run code in a sandbox, and use external services through connections.
- **Work is visible.** The plan, each step and each tool call are shown as they happen. The user can stop any of it.
- **The product feels made with care.** The interface is quiet and precise. The characters are the only thing that glows.

The proof of concept is in the sibling `bitty-poc` repository. It is reference material only.

## Decisions

1. **Hosted, multi-user product.** Not a local single-user tool.
2. **Supabase** for Postgres, auth and row-level security.
3. **A long-lived Node service runs all agent work.** Supabase Edge Functions are not used for runs.
4. **A workspace owns everything.** One member per workspace at first. Teams come later without a migration.
5. **The product pays for model calls**, with a daily usage limit per workspace.
6. **React, Vite, TypeScript and three.js** for the web client.
7. **Casual, straightforward interface copy.** No developer-facing language.
8. **Characters are luminous glass.** The interface around them is neutral and restrained.
9. **The service streams live output itself**, over one event stream per workspace. Supabase Realtime is not used.
10. **Web search, page reading and code execution run on the model provider's side.** The service hosts no sandbox.
11. **External services connect as remote MCP servers.** Local MCP servers are not supported in a hosted product.

## Architecture

### Parts

- **Web client.** Renders state and sends user actions. It runs no agent work.
- **Node service.** Runs every run, executes tools, and is the only writer of messages, runs, run events and plans.
- **Supabase.** The source of truth. The client reads through row-level security.

### Rules

- Every row carries a workspace id. Row-level security enforces ownership.
- The service uses the service key, which bypasses row-level security. Every route checks membership itself.
- The client may write simple user-owned records directly: sessions, agents, session membership and files. It never writes run data.
- A run is an append-only event log. Each model round and each tool result is stored. The same log feeds history and resume.
- Text deltas are streamed and never stored one by one.
- Model output is untrusted. Tool inputs are validated against a schema, and model text is never rendered as HTML.
- Secrets stay on the server. Connection tokens are never readable by the client.

### Data model

- **Workspace.** Owns everything below.
- **Agent.** A name, a role, instructions, a look, the capabilities it may use, and whether it listens.
- **Session.** One chat.
- **Session agent.** Links an agent to a session.
- **Message.** Belongs to a session. Written by a person, by Bitty or by an agent.
- **Run.** One piece of agent work. It records its trigger, its parent run when it was delegated, its task and its token use.
- **Run event.** One entry in a run's log.
- **Plan step.** One step of a session's plan, with a status and an owner.
- **File.** A text document in the workspace, addressed by path.
- **Connection.** A remote MCP server and its token.

## Agent system

### One kind of run

A run is a participant, a session and a trigger. Every way an agent acts goes through the same code. The triggers today:

- **message.** The user wrote to the chat. Bitty replies.
- **mention.** The user wrote `@name`. That agent replies.
- **delegation.** Bitty handed an agent a task. The agent's report goes back to Bitty and is shown in the chat inside Bitty's reply.
- **listen.** A listening agent read the latest exchange. It adds a note only when it has something useful.

A new way to act is a new trigger and a prompt preset. It is not a new code path.

### Tools and capabilities

- **A tool is one definition** in `apps/server/src/tools`: name, description, input schema, code and result summary.
- **A capability is what a user grants an agent.** It maps to one or more tools. The capabilities today are the calculator, workspace files, the web, code execution and each connection.
- **A tool receives a context.** It names the run and gives scoped access to data. Tools never read global state.
- **Bitty has every capability** and three tools of its own: delegate, set the plan, and read the team.
- **Tool calls in one round run at the same time.** This is how several agents work in parallel.

### Plans

A plan is an ordered list of steps for a session. Each step has a status and an optional owner. Bitty writes the whole plan through one tool and updates it as work proceeds. The plan is a shared view of progress. It does not drive execution. Bitty drives execution by delegating.

### Durability

- A run is stored as `queued`, then `running`, then a final status.
- The service limits how many top-level runs work at once. The rest wait in the queue.
- When the service starts, it resumes every run that was `running` and then drains the queue. A run is rebuilt from its event log. A tool call that was interrupted is reported to the model as interrupted, so it can decide whether to repeat it.
- One service instance is assumed. Several instances need a claim with a lease, which is not built.

### Usage

Token use is recorded per run. A workspace has a daily token limit. A new run is refused when the limit is reached.

## Experience

- **Sessions.** Create, rename, switch and delete. The list shows the agents in each chat and which chats have work in progress.
- **Thread.** Replies render Markdown with highlighted code. Tool calls appear in place and can be opened. Delegated work appears inside the reply that asked for it.
- **Work panel.** The plan and the workspace files sit beside the chat.
- **Agents.** Create from a starter or from scratch. Set a role, instructions, look, capabilities and listening.
- **Reload safe.** Work in progress reappears after a reload.
- **Copy.** Casual and straightforward, written for a user of the product.

### Visual direction

- The characters carry the light: translucent glass, moving inner light, one hue per agent.
- The interface is neutral, dark and typographic. It uses hairline borders, one type family, a small spacing scale and almost no colour.
- Colour appears only where it means something: an agent's hue, a status, a focus ring.
- Motion is short and functional.

## What is built

1. Foundation, first slice, agent core, agents in sessions and the first interface.
2. Delegation, parallel work and plans.
3. Listening agents.
4. Workspace files.
5. Web search, page reading and code execution.
6. Connections to remote MCP servers.
7. Queued, resumable runs and a daily usage limit.
8. The redesigned interface.

## Not built yet

- Teams and sharing.
- Billing.
- Scheduled runs and routines. They are a new trigger.
- Approval before an agent's first use of a connection. Today, adding a connection is the approval.
- Several service instances.
- Image and file uploads in chat.
- Compaction of very long chats.
- Evaluation fixtures.
