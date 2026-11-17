-- The shape of an agent's character.

alter table public.agents
  add column form text not null default 'bean'
    check (form in ('bean', 'drop', 'pebble', 'sprout', 'halo'));
