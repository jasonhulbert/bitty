-- A user can stop a run while it is working.

alter table public.runs drop constraint runs_status_check;
alter table public.runs add constraint runs_status_check
  check (status in ('running', 'completed', 'failed', 'stopped'));
