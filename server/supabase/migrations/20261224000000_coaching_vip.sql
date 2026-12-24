-- Trainers & VIP: coach assignments, chat, plans
-- Trainers & VIP: coach profile fields, assignments, chat, plans (program / diet / task)
alter table partners add column if not exists bio text;
alter table partners add column if not exists specialization text[] not null default '{}';
alter table partners add column if not exists photo_url text;
alter table partners add column if not exists accepts_vip boolean not null default true;
alter table partners add column if not exists vip_capacity int not null default 15 check (vip_capacity between 0 and 200);

alter table profiles add column if not exists coach_diet boolean not null default false;

create table if not exists coach_assignments (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references users(id) on delete cascade,
  coach_id uuid not null references partners(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'ended')),
  source text not null default 'chosen' check (source in ('own', 'chosen', 'auto', 'admin')),
  created_at timestamptz not null default now(),
  ended_at timestamptz,
  end_reason text
);
create unique index if not exists coach_assignments_one_active on coach_assignments(client_id) where status = 'active';
create index if not exists coach_assignments_coach on coach_assignments(coach_id, status);

create table if not exists coach_messages (
  id bigserial primary key,
  assignment_id uuid not null references coach_assignments(id) on delete cascade,
  sender text not null check (sender in ('client', 'coach')),
  text text not null check (length(text) between 1 and 4000),
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists coach_messages_a on coach_messages(assignment_id, id);

create table if not exists coach_plans (
  id uuid primary key default gen_random_uuid(),
  assignment_id uuid not null references coach_assignments(id) on delete cascade,
  kind text not null check (kind in ('program', 'diet', 'task')),
  title text not null,
  body jsonb not null default '{}',
  due_on date,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists coach_plans_a on coach_plans(assignment_id, kind, created_at desc);

alter table coach_assignments enable row level security;
alter table coach_messages enable row level security;
alter table coach_plans enable row level security;
revoke all on coach_assignments, coach_messages, coach_plans from anon, authenticated;

-- Coaches with free VIP places, least loaded first (for the client catalog and auto-assignment)
create or replace function available_coaches() returns table (id uuid, name text, bio text, specialization text[], photo_url text, city text, instagram text, load int, capacity int)
language sql stable set search_path = public as $$
  select p.id, p.name, p.bio, p.specialization, p.photo_url, p.city, p.instagram,
    (select count(*) from coach_assignments a where a.coach_id = p.id and a.status = 'active')::int as load,
    p.vip_capacity
  from partners p
  where p.is_active and p.kind = 'trainer' and p.accepts_vip and p.user_id is not null
    and (select count(*) from coach_assignments a where a.coach_id = p.id and a.status = 'active') < p.vip_capacity
  order by 8 asc, p.created_at asc;
$$;
revoke execute on function available_coaches() from public, anon, authenticated;
grant execute on function available_coaches() to service_role;;
