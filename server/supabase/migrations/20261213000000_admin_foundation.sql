-- Admin foundation: trainers, traffic sources, event log, feedback, churn reasons,
-- error log, revenue split, workout-day defaults, admin overview.

-- 1. Trainers / partners -------------------------------------------------
alter table partners add column if not exists kind text not null default 'trainer'
  check (kind in ('trainer', 'blogger', 'gym', 'other'));
alter table partners add column if not exists tier text
  check (tier in ('gym_trainer', 'blogger', 'big_blogger', 'vip'));
alter table partners add column if not exists share_pct numeric(4,1) not null default 50.0
  check (share_pct between 0 and 100);   -- trainer's share of net revenue

-- 2. Traffic source of each user -------------------------------------------
alter table users add column if not exists first_source  text;   -- trainer code / own channel
alter table users add column if not exists first_channel text;   -- reels, stories, bio, gym, ads ...
alter table users add column if not exists last_source   text;
alter table users add column if not exists last_channel  text;
alter table users add column if not exists last_source_at timestamptz;
create index if not exists users_first_source_idx on users(first_source);
create index if not exists users_partner_idx on users(partner_id);

-- 3. Event log (append-only) -----------------------------------------------
create table if not exists app_events (
  id          bigint generated always as identity primary key,
  user_id     uuid references users(id) on delete cascade,
  partner_id  uuid,
  kind        text not null,
  props       jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index if not exists app_events_kind_time_idx on app_events(kind, created_at);
create index if not exists app_events_user_time_idx on app_events(user_id, created_at);

-- 4. Feedback: ideas, bugs, inconveniences ---------------------------------
create table if not exists feedback (
  id          bigint generated always as identity primary key,
  user_id     uuid references users(id) on delete set null,
  partner_id  uuid,
  kind        text not null default 'other' check (kind in ('idea', 'bug', 'inconvenience', 'trainer', 'praise', 'other')),
  screen      text,
  rating      smallint check (rating between 1 and 5),
  text        text check (char_length(text) <= 2000),
  status      text not null default 'new' check (status in ('new', 'in_progress', 'done', 'rejected')),
  admin_note  text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index if not exists feedback_status_idx on feedback(status, created_at desc);

-- 5. Why people leave ---------------------------------------------------------
create table if not exists churn_reasons (
  id              bigint generated always as identity primary key,
  user_id         uuid references users(id) on delete cascade,
  partner_id      uuid,
  subscription_id uuid,
  was_trial       boolean not null default false,
  reason          text not null check (reason in ('bug', 'payment_access', 'trainer', 'price', 'no_result', 'no_time', 'other_app', 'other')),
  comment         text check (char_length(comment) <= 2000),
  created_at      timestamptz not null default now()
);
create index if not exists churn_reasons_time_idx on churn_reasons(created_at desc);

-- 6. Errors -------------------------------------------------------------------
create table if not exists error_log (
  id          bigint generated always as identity primary key,
  user_id     uuid references users(id) on delete set null,
  source      text not null check (source in ('api', 'bot', 'cron', 'app')),
  code        text,
  message     text,
  path        text,
  props       jsonb not null default '{}',
  created_at  timestamptz not null default now()
);
create index if not exists error_log_time_idx on error_log(created_at desc);

-- 7. Revenue split per payment ------------------------------------------------
alter table payments add column if not exists net_amount     integer;  -- after provider fees, same unit as amount
alter table payments add column if not exists trainer_share  integer;
alter table payments add column if not exists platform_share integer;

-- 8. Security: new tables are reachable only through Edge Functions ------------
alter table app_events    enable row level security;
alter table feedback      enable row level security;
alter table churn_reasons enable row level security;
alter table error_log     enable row level security;
revoke all on app_events, feedback, churn_reasons, error_log from anon, authenticated;

-- 9. Workout days: reminders need concrete weekdays ----------------------------
create or replace function default_workout_days(n integer) returns smallint[]
language sql immutable as $$
  select case greatest(1, least(coalesce(n, 3), 7))
    when 1 then '{3}'::smallint[]
    when 2 then '{2,5}'::smallint[]
    when 3 then '{1,3,5}'::smallint[]
    when 4 then '{1,2,4,5}'::smallint[]
    when 5 then '{1,2,3,4,5}'::smallint[]
    when 6 then '{1,2,3,4,5,6}'::smallint[]
    else '{1,2,3,4,5,6,7}'::smallint[] end;
$$;
update profiles set workout_days = default_workout_days(days_per_week)
 where workout_days = '{}' and days_per_week is not null;

-- 10. Subscriptions that ended, for the churn survey --------------------------
create or replace function expire_subscriptions_list()
returns table (subscription_id uuid, user_id uuid, was_trial boolean)
language sql set search_path = public as $$
  update subscriptions s set status = 'expired', updated_at = now()
   where s.status in ('trial', 'active', 'past_due') and s.current_period_end < now()
     and not exists (select 1 from subscriptions o where o.user_id = s.user_id and o.id <> s.id
                     and o.status in ('trial', 'active') and o.current_period_end > now())
  returning s.id, s.user_id, s.status = 'trial';
$$;
revoke execute on function expire_subscriptions_list() from public, anon, authenticated;
grant execute on function expire_subscriptions_list() to service_role;

-- 11. Admin overview: everything the owner dashboard needs in one call ---------
create or replace function admin_overview(p_days integer default 7)
returns jsonb language sql stable set search_path = public as $$
with
  since as (select now() - make_interval(days => greatest(1, least(p_days, 365))) as t),
  prem as (select distinct user_id from subscriptions where status in ('trial', 'active') and current_period_end > now()),
  paid_users as (select distinct user_id from payments where status = 'paid'),
  firstw as (select user_id, min(started_at) t from workouts group by user_id),
  pw as (select distinct user_id from app_events where kind = 'paywall_view')
select jsonb_build_object(
  'days', p_days,
  'totals', (select jsonb_build_object(
      'users', count(*),
      'onboarded', count(p.onboarding_done_at),
      'premium_now', (select count(*) from prem),
      'paid_ever', (select count(*) from paid_users),
      'active_1d', count(*) filter (where u.last_seen_at > now() - interval '1 day'),
      'active_7d', count(*) filter (where u.last_seen_at > now() - interval '7 days'),
      'active_30d', count(*) filter (where u.last_seen_at > now() - interval '30 days'),
      'inactive_14d', count(*) filter (where u.last_seen_at < now() - interval '14 days'),
      'blocked_bot', count(*) filter (where u.blocked_bot),
      'avg_age', round(avg(extract(year from now()) - p.birth_year)::numeric, 1),
      'male', count(*) filter (where p.sex = 'male'),
      'female', count(*) filter (where p.sex = 'female'),
      'lang_uz', count(*) filter (where u.lang = 'uz'),
      'lang_ru', count(*) filter (where u.lang = 'ru'))
    from users u left join profiles p on p.user_id = u.id),
  'goals', (select coalesce(jsonb_object_agg(goal, n), '{}') from
      (select goal::text, count(*) n from profiles where goal is not null group by goal) g),
  'ages', (select coalesce(jsonb_object_agg(b, n), '{}') from
      (select case when a < 18 then '<18' when a < 25 then '18-24' when a < 35 then '25-34' when a < 45 then '35-44' else '45+' end b, count(*) n
         from (select extract(year from now()) - birth_year a from profiles where birth_year is not null) x group by 1) g),
  'period', (select jsonb_build_object(
      'new_users', (select count(*) from users where created_at > s.t),
      'onboarded', (select count(*) from profiles where onboarding_done_at > s.t),
      'workouts', (select count(*) from workouts where finished_at > s.t),
      'trainers', (select count(distinct user_id) from workouts where started_at > s.t),
      'food_logs', (select count(*) from food_logs where created_at > s.t),
      'paywall_views', (select count(*) from app_events where kind = 'paywall_view' and created_at > s.t),
      'trials', (select count(*) from app_events where kind = 'trial_start' and created_at > s.t),
      'payments', (select count(*) from payments where status = 'paid' and paid_at > s.t),
      'revenue_stars', (select coalesce(sum(amount), 0) from payments where status = 'paid' and currency = 'XTR' and paid_at > s.t),
      'revenue_uzs', (select coalesce(sum(amount), 0) / 100 from payments where status = 'paid' and currency = 'UZS' and paid_at > s.t),
      'churned', (select count(*) from app_events where kind = 'sub_expired' and created_at > s.t),
      'feedback', (select count(*) from feedback where created_at > s.t),
      'errors', (select count(*) from error_log where created_at > s.t))
    from since s),
  'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'new', nu, 'active', ac, 'paid', pa) order by d), '[]') from (
      select d::date d,
        (select count(*) from users where (created_at at time zone 'Asia/Tashkent')::date = d::date) nu,
        (select count(distinct user_id) from app_events where (created_at at time zone 'Asia/Tashkent')::date = d::date) ac,
        (select count(*) from payments where status = 'paid' and (paid_at at time zone 'Asia/Tashkent')::date = d::date) pa
      from generate_series((now() at time zone 'Asia/Tashkent')::date - (least(p_days, 60) - 1), (now() at time zone 'Asia/Tashkent')::date, interval '1 day') d) x),
  'funnel', (select jsonb_build_object(
      'started', count(*),
      'onboarded', count(p.onboarding_done_at),
      'first_workout', count(f.user_id),
      'paywall', count(pw.user_id),
      'paid', count(pu.user_id))
    from users u cross join since s
    left join profiles p on p.user_id = u.id left join firstw f on f.user_id = u.id
    left join pw on pw.user_id = u.id left join paid_users pu on pu.user_id = u.id
    where u.created_at > s.t),
  'sources', (select coalesce(jsonb_agg(x order by x.users desc), '[]') from (
      select coalesce(u.first_source, 'organic') source, coalesce(u.first_channel, '—') channel,
        count(*) users, count(p.onboarding_done_at) onboarded,
        count(*) filter (where u.last_seen_at > now() - interval '7 days') active_7d,
        count(pu.user_id) paid
      from users u cross join since s left join profiles p on p.user_id = u.id left join paid_users pu on pu.user_id = u.id
      where u.created_at > s.t group by 1, 2) x),
  'trainers', (select coalesce(jsonb_agg(x order by x.users desc), '[]') from (
      select pa.id, pa.name, pa.code, pa.kind, pa.tier, pa.share_pct, pa.is_active,
        count(u.id) users,
        count(u.id) filter (where u.last_seen_at > now() - interval '7 days') active_7d,
        count(distinct pr.user_id) premium_now,
        (select coalesce(sum(amount), 0) from payments py where py.partner_id = pa.id and py.status = 'paid' and py.currency = 'XTR') revenue_stars,
        (select coalesce(sum(amount), 0) / 100 from payments py where py.partner_id = pa.id and py.status = 'paid' and py.currency = 'UZS') revenue_uzs,
        (select count(*) from churn_reasons c where c.partner_id = pa.id) churned
      from partners pa left join users u on u.partner_id = pa.id left join prem pr on pr.user_id = u.id
      group by pa.id) x),
  'feedback', (select coalesce(jsonb_object_agg(status, n), '{}') from (select status, count(*) n from feedback group by status) f),
  'churn', (select coalesce(jsonb_object_agg(reason, n), '{}') from
      (select reason, count(*) n from churn_reasons cross join since s where created_at > s.t group by reason) c)
);
$$;
revoke execute on function admin_overview(integer) from public, anon, authenticated;
grant execute on function admin_overview(integer) to service_role;
