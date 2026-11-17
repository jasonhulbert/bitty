-- Agents, and which agents are in which chat.
--
-- An agent is a named set of instructions and allowed tools. It belongs to a workspace and can be
-- added to any of that workspace's sessions. Members manage both tables directly.

create table public.agents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- No "@", because a message mentions an agent as @name.
  name text not null check (char_length(btrim(name)) between 1 and 40 and position('@' in name) = 0),
  instructions text not null default '' check (char_length(instructions) <= 8000),
  -- The agent's colour, as a hue in degrees.
  hue smallint not null default 190 check (hue between 0 and 359),
  -- Names of the tools the agent may call.
  tools text[] not null default '{}',
  created_at timestamptz not null default now(),
  -- Lets other rows prove they are in the same workspace as their agent.
  unique (id, workspace_id)
);

-- A mention has to pick out one agent, so names are unique within a workspace.
create unique index agents_workspace_id_name_idx on public.agents (workspace_id, lower(name));

create table public.session_agents (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  session_id uuid not null,
  agent_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (session_id, agent_id),
  foreign key (session_id, workspace_id)
    references public.sessions (id, workspace_id) on delete cascade,
  foreign key (agent_id, workspace_id)
    references public.agents (id, workspace_id) on delete cascade
);

create index session_agents_agent_id_idx on public.session_agents (agent_id);

-- The agent that wrote a message. Null for people and for the default assistant.
alter table public.messages
  add column agent_id uuid references public.agents (id) on delete set null;

-- The agent a run works as, and what started it. A null agent is the default assistant.
alter table public.runs
  add column agent_id uuid references public.agents (id) on delete set null,
  add column trigger text not null default 'message'
    check (trigger in ('message', 'mention'));

alter table public.agents enable row level security;
alter table public.session_agents enable row level security;

create policy "Members read agents" on public.agents
  for select to authenticated using ((select private.is_member(workspace_id)));
create policy "Members create agents" on public.agents
  for insert to authenticated with check ((select private.is_member(workspace_id)));
create policy "Members update agents" on public.agents
  for update to authenticated using ((select private.is_member(workspace_id))) with check ((select private.is_member(workspace_id)));
create policy "Members delete agents" on public.agents
  for delete to authenticated using ((select private.is_member(workspace_id)));

create policy "Members read session agents" on public.session_agents
  for select to authenticated using ((select private.is_member(workspace_id)));
create policy "Members add session agents" on public.session_agents
  for insert to authenticated with check ((select private.is_member(workspace_id)));
create policy "Members remove session agents" on public.session_agents
  for delete to authenticated using ((select private.is_member(workspace_id)));
