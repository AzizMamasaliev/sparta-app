-- Owner outreach queue (5 ready messages per weekday at 13:00) and partner self-registration fields.
create table if not exists outreach_queue (
  id serial primary key,
  name text not null,
  kind text not null default 'trainer',
  contact text,
  city text,
  message text not null,
  status text not null default 'new' check (status in ('new', 'sent_to_owner', 'done', 'skipped', 'replied', 'joined')),
  sent_on date,
  updated_at timestamptz not null default now()
);
alter table outreach_queue enable row level security;
revoke all on outreach_queue from anon, authenticated;
alter table partners add column if not exists self_registered boolean not null default false;
alter table partners add column if not exists city text;
-- 39 personalised first messages were loaded from 01_Бизнес/SPARTA_partnery_trenery_zaly.xlsx (priority A first).
