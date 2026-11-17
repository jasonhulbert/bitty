-- Runs and their event logs.
--
-- A run is one piece of work the service does in a session, such as replying to a message.
-- Its history is an append-only list of events. Only the service writes these tables.

create table public.runs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  session_id uuid not null,
  status text not null default 'running'
    check (status in ('running', 'completed', 'failed')),
  error text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  foreign key (session_id, workspace_id)
    references public.sessions (id, workspace_id) on delete cascade
);

create index runs_session_id_idx on public.runs (session_id, created_at);

create table public.run_events (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  run_id uuid not null references public.runs (id) on delete cascade,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index run_events_run_id_idx on public.run_events (run_id, id);

-- The run that produced a message. Null for messages a user wrote.
alter table public.messages
  add column run_id uuid references public.runs (id) on delete set null;

alter table public.runs enable row level security;
alter table public.run_events enable row level security;

create policy "Members can read runs"
  on public.runs for select to authenticated
  using (private.is_member(workspace_id));

create policy "Members can read run events"
  on public.run_events for select to authenticated
  using (private.is_member(workspace_id));
