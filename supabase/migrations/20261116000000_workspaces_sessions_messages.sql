-- The first tables: workspaces, their members, chat sessions and messages.
-- Every row belongs to a workspace, and row-level security limits each user to their own.

-- Helpers that must not be callable through the API live here.
create schema private;
grant usage on schema private to authenticated;

create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_id_idx on public.workspace_members (user_id);

create table public.sessions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Lets messages prove they are in the same workspace as their session.
  unique (id, workspace_id)
);
create index sessions_workspace_id_updated_at_idx on public.sessions (workspace_id, updated_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  session_id uuid not null,
  author text not null check (author in ('user', 'assistant', 'agent', 'system')),
  -- The person who wrote it, for author = 'user'.
  user_id uuid references auth.users (id) on delete set null,
  body text not null,
  created_at timestamptz not null default now(),
  foreign key (session_id, workspace_id) references public.sessions (id, workspace_id) on delete cascade
);
create index messages_session_id_created_at_idx on public.messages (session_id, created_at);

-- True when the signed-in user belongs to the workspace. Runs as its owner so that policies on
-- other tables can ask without tripping over the policy on workspace_members.
create function private.is_member(workspace uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.workspace_members m
    where m.workspace_id = workspace and m.user_id = (select auth.uid())
  );
$$;
revoke all on function private.is_member(uuid) from public;
grant execute on function private.is_member(uuid) to authenticated;

alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.sessions enable row level security;
alter table public.messages enable row level security;

-- Workspaces: members can read and rename theirs. They are created on sign-up, below.
create policy "Members read their workspaces" on public.workspaces
  for select to authenticated using ((select private.is_member(id)));
create policy "Members rename their workspaces" on public.workspaces
  for update to authenticated using ((select private.is_member(id))) with check ((select private.is_member(id)));

create policy "Users read their own memberships" on public.workspace_members
  for select to authenticated using (user_id = (select auth.uid()));

-- Sessions: members manage them directly.
create policy "Members read sessions" on public.sessions
  for select to authenticated using ((select private.is_member(workspace_id)));
create policy "Members create sessions" on public.sessions
  for insert to authenticated with check ((select private.is_member(workspace_id)));
create policy "Members update sessions" on public.sessions
  for update to authenticated using ((select private.is_member(workspace_id))) with check ((select private.is_member(workspace_id)));
create policy "Members delete sessions" on public.sessions
  for delete to authenticated using ((select private.is_member(workspace_id)));

-- Messages: members read them. Only the server writes them, because a new message starts a run.
create policy "Members read messages" on public.messages
  for select to authenticated using ((select private.is_member(workspace_id)));

-- Each new user gets a workspace of their own.
create function private.create_workspace_for_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  workspace_id uuid;
begin
  insert into public.workspaces (name) values ('My workspace') returning id into workspace_id;
  insert into public.workspace_members (workspace_id, user_id) values (workspace_id, new.id);
  return new;
end;
$$;
revoke all on function private.create_workspace_for_user() from public;

create trigger create_workspace_for_user
  after insert on auth.users
  for each row execute function private.create_workspace_for_user();
