-- Scheduler: hourly + weekly jobs call the "cron" Edge Function.
-- The shared secret is generated here and stored in app_secrets (no policies →
-- only the service role can read it). Nobody has to type or copy it.

create table if not exists app_secrets (
  key    text primary key,
  value  text not null,
  created_at timestamptz not null default now()
);
alter table app_secrets enable row level security;
revoke all on app_secrets from anon, authenticated;

insert into app_secrets (key, value)
values ('cron', encode(extensions.gen_random_bytes(24), 'hex'))
on conflict (key) do nothing;

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Every hour at :00 (Tashkent = UTC+5, also :00)
select cron.schedule('sparta-hourly', '0 * * * *', $$
  select net.http_post(
    url     := 'https://sofubxliyaorrordvssz.supabase.co/functions/v1/cron?task=hourly',
    headers := jsonb_build_object('content-type', 'application/json',
                                  'x-cron-secret', (select value from public.app_secrets where key = 'cron')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
$$);

-- Sundays 20:00 Tashkent = 15:00 UTC
select cron.schedule('sparta-weekly', '0 15 * * 0', $$
  select net.http_post(
    url     := 'https://sofubxliyaorrordvssz.supabase.co/functions/v1/cron?task=weekly',
    headers := jsonb_build_object('content-type', 'application/json',
                                  'x-cron-secret', (select value from public.app_secrets where key = 'cron')),
    body    := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
$$);
