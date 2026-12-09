-- Real work: delegated and listening runs, queued runs with usage, plans, files and connections.

-- Runs: a queue, a parent for delegated work, and token use.
alter table public.runs drop constraint runs_status_check;
alter table public.runs add constraint runs_status_check
  check (status in ('queued', 'running', 'completed', 'failed', 'stopped'));
alter table public.runs alter column status set default 'queued';

alter table public.runs drop constraint runs_trigger_check;
alter table public.runs add constraint runs_trigger_check
  check (trigger in ('message', 'mention', 'delegation', 'listen'));

alter table public.runs
  -- The run that delegated this one, and the tool call it came from.
  add column parent_run_id uuid references public.runs (id) on delete cascade,
  add column parent_call_id text,
  -- What a delegated run was asked to do.
  add column task text,
  add column input_tokens bigint not null default 0,
  add column output_tokens bigint not null default 0;

create index runs_status_idx on public.runs (status) where status in ('queued', 'running');
create index runs_workspace_id_created_at_idx on public.runs (workspace_id, created_at);

-- Agents: a short role for the team list, and whether the agent listens to its chats.
alter table public.agents
  add column role text not null default '' check (char_length(role) <= 120),
  add column listens boolean not null default false;

-- A session's plan. The service writes it. Members read it.
create table public.plan_steps (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  session_id uuid not null,
  position smallint not null,
  title text not null,
  status text not null default 'pending' check (status in ('pending', 'active', 'done', 'skipped')),
  -- The agent doing the step. Null is the default assistant.
  agent_id uuid references public.agents (id) on delete set null,
  note text not null default '',
  updated_at timestamptz not null default now(),
  foreign key (session_id, workspace_id)
    references public.sessions (id, workspace_id) on delete cascade
);
create index plan_steps_session_id_idx on public.plan_steps (session_id, position);

alter table public.plan_steps enable row level security;
create policy "Members read plan steps" on public.plan_steps
  for select to authenticated using ((select private.is_member(workspace_id)));

-- Workspace files: text documents that agents and members read and write.
create table public.files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  path text not null check (
    char_length(path) between 1 and 200
    and path !~ '(^/|/$|//|\.\.|[[:cntrl:]])'
  ),
  content text not null default '' check (char_length(content) <= 400000),
  -- The agent that last wrote it. Null is a member or the default assistant.
  agent_id uuid references public.agents (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, path)
);

alter table public.files enable row level security;
create policy "Members read files" on public.files
  for select to authenticated using ((select private.is_member(workspace_id)));
create policy "Members create files" on public.files
  for insert to authenticated with check ((select private.is_member(workspace_id)));
create policy "Members update files" on public.files
  for update to authenticated using ((select private.is_member(workspace_id))) with check ((select private.is_member(workspace_id)));
create policy "Members delete files" on public.files
  for delete to authenticated using ((select private.is_member(workspace_id)));

-- Connections to remote MCP servers. They hold tokens, so only the service can read them.
create table public.connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (name ~ '^[a-z0-9][a-z0-9_-]{0,31}$'),
  url text not null check (url ~ '^https://' and char_length(url) <= 500),
  token text,
  created_at timestamptz not null default now(),
  unique (workspace_id, name)
);

alter table public.connections enable row level security;
