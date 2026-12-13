-- =====================================================================
-- SPARTA — initial schema
-- Postgres 15+ (Supabase). All user data is accessed ONLY through Edge
-- Functions with the service role (BFF pattern). RLS is enabled on every
-- table; anon may read published catalog data (exercises, programs, foods)
-- so the Mini App can cache it via CDN. No other policies exist.
-- =====================================================================

create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;
create extension if not exists pg_trgm with schema extensions;

-- ---------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------
create type lang_code        as enum ('uz', 'ru');
create type sex_type         as enum ('male', 'female');
create type goal_type        as enum ('lose', 'gain', 'tone', 'health', 'strength');
create type level_type       as enum ('beginner', 'intermediate', 'advanced');
create type place_type       as enum ('home', 'gym', 'outdoor', 'any');
create type meal_type        as enum ('breakfast', 'lunch', 'dinner', 'snack');
create type sub_status       as enum ('trial', 'active', 'past_due', 'canceled', 'expired');
create type pay_provider     as enum ('stars', 'click', 'payme', 'manual', 'promo');
create type pay_status       as enum ('pending', 'paid', 'failed', 'canceled', 'refunded');
create type program_status   as enum ('active', 'completed', 'abandoned');

-- ---------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------
create or replace function set_updated_at() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  return new;
end $$;

-- ---------------------------------------------------------------------
-- Users & profiles
-- ---------------------------------------------------------------------
create table users (
  id              uuid primary key default gen_random_uuid(),
  tg_id           bigint not null unique,
  username        text,
  first_name      text,
  last_name       text,
  photo_url       text,
  lang            lang_code not null default 'uz',
  tz              text not null default 'Asia/Tashkent',
  is_admin        boolean not null default false,
  is_premium_tg   boolean not null default false,        -- Telegram Premium (for analytics only)
  ref_code        text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 8),
  referrer_id     uuid references users(id) on delete set null,
  partner_id      uuid,                                   -- trainer who brought the user (fk added below)
  blocked_bot     boolean not null default false,
  notify          boolean not null default true,
  created_at      timestamptz not null default now(),
  last_seen_at    timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create index users_referrer_idx on users(referrer_id);
create trigger users_updated before update on users for each row execute function set_updated_at();

create table profiles (
  user_id           uuid primary key references users(id) on delete cascade,
  sex               sex_type,
  birth_year        smallint check (birth_year between 1930 and 2020),
  height_cm         numeric(5,1) check (height_cm between 100 and 250),
  weight_kg         numeric(5,1) check (weight_kg between 30 and 300),
  target_weight_kg  numeric(5,1) check (target_weight_kg between 30 and 300),
  goal              goal_type,
  level             level_type,
  place             place_type,
  days_per_week     smallint check (days_per_week between 1 and 7),
  workout_days      smallint[] not null default '{}',     -- ISO weekday 1..7
  remind_time       time default '19:00',
  equipment         text[] not null default '{}',         -- equipment ids
  health_flags      text[] not null default '{}',         -- knees, back, shoulders, pressure, heart, pregnancy, diabetes
  ramadan_mode      boolean not null default false,
  -- calculated targets (recomputed by the API on every profile change)
  bmi               numeric(4,1),
  bmr               integer,
  tdee              integer,
  kcal_target       integer,
  protein_g         integer,
  fat_g             integer,
  carbs_g           integer,
  water_ml          integer,
  onboarding_done_at timestamptz,
  updated_at        timestamptz not null default now()
);
create trigger profiles_updated before update on profiles for each row execute function set_updated_at();

-- ---------------------------------------------------------------------
-- Catalog: muscles, equipment, exercises
-- ---------------------------------------------------------------------
create table muscle_groups (
  id        text primary key,                 -- chest, back, shoulders ...
  name_uz   text not null,
  name_ru   text not null,
  region    text not null check (region in ('upper', 'core', 'lower')),
  sort      smallint not null default 0
);

create table equipment (
  id        text primary key,                 -- none, dumbbells, barbell, pullup_bar ...
  name_uz   text not null,
  name_ru   text not null,
  place     place_type not null default 'any',
  sort      smallint not null default 0
);

create table exercises (
  id                 uuid primary key default gen_random_uuid(),
  slug               text not null unique,
  name_uz            text not null,
  name_ru            text not null,
  primary_muscle     text not null references muscle_groups(id),
  secondary_muscles  text[] not null default '{}',
  equipment          text[] not null default '{none}',
  place              place_type not null default 'any',
  level              level_type not null default 'beginner',
  mechanics          text not null default 'compound' check (mechanics in ('compound', 'isolation', 'cardio', 'stretch')),
  unit               text not null default 'reps' check (unit in ('reps', 'time')),
  met                numeric(4,1) not null default 5.0,  -- for kcal estimate
  media_url          text,                               -- animation (webp/mp4)
  thumb_url          text,
  video_url          text,                               -- trainer video
  steps_uz           jsonb not null default '[]',        -- ["...", "..."]
  steps_ru           jsonb not null default '[]',
  mistakes_uz        jsonb not null default '[]',
  mistakes_ru        jsonb not null default '[]',
  tip_uz             text,
  tip_ru             text,
  contraindications  text[] not null default '{}',       -- health flags that exclude it
  is_premium         boolean not null default false,
  is_published       boolean not null default false,
  sort               smallint not null default 0,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index exercises_muscle_idx on exercises(primary_muscle) where is_published;
create index exercises_secondary_idx on exercises using gin(secondary_muscles);
create index exercises_equipment_idx on exercises using gin(equipment);
create trigger exercises_updated before update on exercises for each row execute function set_updated_at();

-- ---------------------------------------------------------------------
-- Programs
-- ---------------------------------------------------------------------
create table programs (
  id               uuid primary key default gen_random_uuid(),
  slug             text not null unique,
  title_uz         text not null,
  title_ru         text not null,
  description_uz   text,
  description_ru   text,
  goal             goal_type not null,
  level            level_type not null,
  place            place_type not null,
  gender_focus     text not null default 'any' check (gender_focus in ('any', 'female', 'male')),
  weeks            smallint not null check (weeks between 1 and 16),
  days_per_week    smallint not null check (days_per_week between 1 and 7),
  minutes_per_day  smallint,
  cover_url        text,
  is_premium       boolean not null default true,
  is_published     boolean not null default false,
  sort             smallint not null default 0,
  created_at       timestamptz not null default now()
);

create table program_days (
  id          uuid primary key default gen_random_uuid(),
  program_id  uuid not null references programs(id) on delete cascade,
  week        smallint not null,
  day         smallint not null,
  title_uz    text not null,
  title_ru    text not null,
  focus       text[] not null default '{}',     -- muscle ids
  is_rest     boolean not null default false,
  unique (program_id, week, day)
);

create table program_day_exercises (
  id              uuid primary key default gen_random_uuid(),
  program_day_id  uuid not null references program_days(id) on delete cascade,
  exercise_id     uuid not null references exercises(id),
  position        smallint not null,
  sets            smallint not null default 3,
  reps_min        smallint,
  reps_max        smallint,
  duration_sec    smallint,
  rest_sec        smallint not null default 90,
  note_uz         text,
  note_ru         text,
  unique (program_day_id, position)
);

create table user_programs (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id) on delete cascade,
  program_id    uuid not null references programs(id),
  status        program_status not null default 'active',
  current_week  smallint not null default 1,
  current_day   smallint not null default 1,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz
);
create unique index user_programs_one_active on user_programs(user_id) where status = 'active';

-- ---------------------------------------------------------------------
-- Workouts
-- ---------------------------------------------------------------------
create table workouts (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references users(id) on delete cascade,
  program_day_id   uuid references program_days(id) on delete set null,
  title            text,
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  duration_sec     integer,
  total_volume_kg  numeric(10,1) not null default 0,
  kcal             integer,
  muscles_worked   text[] not null default '{}',
  rating           smallint check (rating between 1 and 5),
  note             text
);
create index workouts_user_idx on workouts(user_id, started_at desc);

create table workout_sets (
  id            uuid primary key default gen_random_uuid(),
  workout_id    uuid not null references workouts(id) on delete cascade,
  exercise_id   uuid not null references exercises(id),
  set_no        smallint not null,
  weight_kg     numeric(6,2),
  reps          smallint,
  duration_sec  smallint,
  rir           smallint check (rir between 0 and 5),   -- reps in reserve
  done          boolean not null default true,
  created_at    timestamptz not null default now(),
  unique (workout_id, exercise_id, set_no)
);
create index workout_sets_ex_idx on workout_sets(exercise_id);

create table personal_records (
  user_id      uuid not null references users(id) on delete cascade,
  exercise_id  uuid not null references exercises(id),
  best_weight  numeric(6,2),
  best_reps    smallint,
  best_e1rm    numeric(6,2),       -- Epley estimate
  achieved_at  timestamptz not null default now(),
  primary key (user_id, exercise_id)
);

-- ---------------------------------------------------------------------
-- Nutrition
-- ---------------------------------------------------------------------
create or replace function food_search_doc(n_uz text, n_ru text, al text[]) returns tsvector
language sql immutable set search_path = public as $$
  select to_tsvector('simple', coalesce(n_uz,'') || ' ' || coalesce(n_ru,'') || ' ' || coalesce(array_to_string(al, ' '), ''));
$$;

create table foods (
  id            uuid primary key default gen_random_uuid(),
  slug          text not null unique,
  name_uz       text not null,
  name_ru       text not null,
  aliases       text[] not null default '{}',     -- osh, palov, плов...
  category      text not null,                    -- national, bread, meat, dairy, fruit, drink, fastfood ...
  kcal_100g     numeric(6,1) not null,
  protein_100g  numeric(5,1) not null,
  fat_100g      numeric(5,1) not null,
  carbs_100g    numeric(5,1) not null,
  portions      jsonb not null default '[]',      -- [{"key":"plate","uz":"tarelka","ru":"тарелка","g":350}]
  photo_url     text,
  is_local      boolean not null default false,
  verified      boolean not null default false,   -- checked by nutritionist
  is_published  boolean not null default true,
  search        tsvector generated always as (food_search_doc(name_uz, name_ru, aliases)) stored,
  created_at    timestamptz not null default now()
);
create index foods_search_idx on foods using gin(search);
create index foods_trgm_uz_idx on foods using gin(name_uz extensions.gin_trgm_ops);
create index foods_trgm_ru_idx on foods using gin(name_ru extensions.gin_trgm_ops);

create table food_logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  food_id    uuid references foods(id) on delete set null,
  custom_name text,
  meal       meal_type not null,
  grams      numeric(6,1) not null check (grams > 0 and grams <= 5000),
  kcal       integer not null,
  protein_g  numeric(6,1) not null,
  fat_g      numeric(6,1) not null,
  carbs_g    numeric(6,1) not null,
  logged_on  date not null,
  created_at timestamptz not null default now()
);
create index food_logs_user_day_idx on food_logs(user_id, logged_on);

create table water_logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references users(id) on delete cascade,
  ml         smallint not null check (ml between 50 and 2000),
  logged_on  date not null,
  created_at timestamptz not null default now()
);
create index water_logs_user_day_idx on water_logs(user_id, logged_on);

create table body_metrics (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references users(id) on delete cascade,
  measured_on   date not null,
  weight_kg     numeric(5,1),
  waist_cm      numeric(5,1),
  chest_cm      numeric(5,1),
  hips_cm       numeric(5,1),
  arm_cm        numeric(5,1),
  thigh_cm      numeric(5,1),
  photo_path    text,                              -- private storage bucket "progress"
  created_at    timestamptz not null default now(),
  unique (user_id, measured_on)
);

-- ---------------------------------------------------------------------
-- Gamification: XP, ranks, streaks, achievements, challenges, squads
-- ---------------------------------------------------------------------
create table user_stats (
  user_id          uuid primary key references users(id) on delete cascade,
  xp               integer not null default 0,
  rank             text not null default 'recruit',   -- recruit, warrior, veteran, champion, legend
  current_streak   smallint not null default 0,       -- consecutive planned workout days hit
  best_streak      smallint not null default 0,
  last_active_on   date,
  workouts_total   integer not null default 0,
  volume_total_kg  numeric(12,1) not null default 0,
  updated_at       timestamptz not null default now()
);

create table xp_events (
  id          bigint generated always as identity primary key,
  user_id     uuid not null references users(id) on delete cascade,
  kind        text not null,      -- workout, pr, food_day, water_day, streak, challenge, referral
  amount      integer not null,
  ref_id      uuid,
  created_at  timestamptz not null default now()
);
create index xp_events_user_time_idx on xp_events(user_id, created_at);

create table achievements (
  id        text primary key,
  title_uz  text not null,
  title_ru  text not null,
  desc_uz   text,
  desc_ru   text,
  icon      text,
  xp        integer not null default 0,
  sort      smallint not null default 0
);

create table user_achievements (
  user_id         uuid not null references users(id) on delete cascade,
  achievement_id  text not null references achievements(id),
  earned_at       timestamptz not null default now(),
  primary key (user_id, achievement_id)
);

create table challenges (
  id           uuid primary key default gen_random_uuid(),
  slug         text not null unique,
  title_uz     text not null,
  title_ru     text not null,
  description_uz text,
  description_ru text,
  starts_on    date not null,
  ends_on      date not null,
  rule         jsonb not null,      -- {"metric":"workouts","target":30}
  is_premium   boolean not null default false,
  prize_text   text,
  check (ends_on >= starts_on)
);

create table challenge_participants (
  challenge_id  uuid not null references challenges(id) on delete cascade,
  user_id       uuid not null references users(id) on delete cascade,
  score         integer not null default 0,
  completed_at  timestamptz,
  joined_at     timestamptz not null default now(),
  primary key (challenge_id, user_id)
);

create table squads (
  id           uuid primary key default gen_random_uuid(),
  name         text not null check (char_length(name) between 2 and 40),
  invite_code  text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 6),
  owner_id     uuid not null references users(id) on delete cascade,
  tg_chat_id   bigint unique,            -- linked Telegram group (bot posts weekly results)
  created_at   timestamptz not null default now()
);

create table squad_members (
  squad_id   uuid not null references squads(id) on delete cascade,
  user_id    uuid not null references users(id) on delete cascade,
  role       text not null default 'member' check (role in ('owner', 'member')),
  joined_at  timestamptz not null default now(),
  primary key (squad_id, user_id)
);
create index squad_members_user_idx on squad_members(user_id);

-- ---------------------------------------------------------------------
-- Billing
-- ---------------------------------------------------------------------
create table subscription_plans (
  id           text primary key,          -- premium_month, premium_year
  title_uz     text not null,
  title_ru     text not null,
  period_days  smallint not null,
  price_uzs    integer not null,          -- Click / Payme
  price_stars  integer not null,          -- Telegram Stars (XTR)
  is_recurring_stars boolean not null default false,  -- Stars subscriptions support only 30-day periods
  is_active    boolean not null default true,
  sort         smallint not null default 0
);

create table subscriptions (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid not null references users(id) on delete cascade,
  plan_id               text references subscription_plans(id),
  provider              pay_provider not null,
  status                sub_status not null,
  started_at            timestamptz not null default now(),
  current_period_end    timestamptz not null,
  cancel_at_period_end  boolean not null default false,
  provider_ref          text,              -- telegram_payment_charge_id of the first payment, etc.
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index subscriptions_user_idx on subscriptions(user_id, current_period_end desc);
create trigger subscriptions_updated before update on subscriptions for each row execute function set_updated_at();

create table payments (
  id                     uuid primary key default gen_random_uuid(),
  user_id                uuid not null references users(id) on delete cascade,
  plan_id                text references subscription_plans(id),
  provider               pay_provider not null,
  status                 pay_status not null default 'pending',
  amount                 integer not null,                 -- stars or tiyin (UZS * 100)
  currency               text not null check (currency in ('XTR', 'UZS')),
  provider_tx_id         text,                             -- telegram charge id / click_trans_id / payme id
  -- Payme state machine (JSON-RPC) fields
  provider_state         smallint,
  provider_create_time   bigint,
  provider_perform_time  bigint,
  provider_cancel_time   bigint,
  cancel_reason          smallint,
  promo_code             text,
  partner_id             uuid,
  payload                jsonb not null default '{}',
  created_at             timestamptz not null default now(),
  paid_at                timestamptz
);
create unique index payments_provider_tx_uidx on payments(provider, provider_tx_id) where provider_tx_id is not null;
create index payments_user_idx on payments(user_id, created_at desc);
create index payments_status_idx on payments(status, created_at desc);

-- ---------------------------------------------------------------------
-- Partners (trainers), promo codes, referrals
-- ---------------------------------------------------------------------
create table partners (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid unique references users(id) on delete set null,
  name            text not null,
  instagram       text,
  phone           text,
  code            text not null unique,              -- promo / ref code, e.g. SARDOR
  commission_pct  numeric(4,1) not null default 25.0,
  trial_days      smallint not null default 7,       -- extended trial for their audience
  payout_details  text,
  is_active       boolean not null default true,
  created_at      timestamptz not null default now()
);
alter table users add constraint users_partner_fk foreign key (partner_id) references partners(id) on delete set null;
alter table payments add constraint payments_partner_fk foreign key (partner_id) references partners(id) on delete set null;

create table promo_codes (
  code        text primary key,
  kind        text not null check (kind in ('trial_days', 'discount_pct', 'free_days')),
  value       integer not null,
  max_uses    integer,
  used_count  integer not null default 0,
  expires_at  timestamptz,
  partner_id  uuid references partners(id) on delete set null,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table promo_redemptions (
  code        text not null references promo_codes(code),
  user_id     uuid not null references users(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  primary key (code, user_id)
);

-- ---------------------------------------------------------------------
-- Notifications & audit
-- ---------------------------------------------------------------------
create table notification_log (
  id        bigint generated always as identity primary key,
  user_id   uuid not null references users(id) on delete cascade,
  kind      text not null,          -- workout_reminder, trial_ending, streak_risk, weekly_report ...
  sent_on   date not null default (now() at time zone 'Asia/Tashkent')::date,
  ok        boolean not null default true,
  error     text,
  created_at timestamptz not null default now(),
  unique (user_id, kind, sent_on)   -- never send the same reminder twice a day
);

create table admin_audit (
  id         bigint generated always as identity primary key,
  admin_id   uuid references users(id) on delete set null,
  action     text not null,
  target     text,
  details    jsonb not null default '{}',
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Business functions
-- ---------------------------------------------------------------------

-- Is the user premium right now?
create or replace function has_premium(p_user uuid) returns boolean
language sql stable set search_path = public as $$
  select exists (
    select 1 from subscriptions
    where user_id = p_user
      and status in ('trial', 'active', 'past_due')
      and current_period_end > now()
  );
$$;

-- Premium end date (null if none)
create or replace function premium_until(p_user uuid) returns timestamptz
language sql stable set search_path = public as $$
  select max(current_period_end) from subscriptions
  where user_id = p_user and status in ('trial', 'active', 'past_due');
$$;

-- Extend (or start) premium after a successful payment. Idempotent per payment id.
create or replace function grant_premium(
  p_user uuid, p_plan text, p_provider pay_provider, p_days integer, p_ref text, p_period_end timestamptz default null
) returns timestamptz
language plpgsql set search_path = public as $$
declare
  v_base timestamptz;
  v_end  timestamptz;
begin
  v_base := greatest(now(), coalesce(premium_until(p_user), now()));
  v_end  := coalesce(p_period_end, v_base + make_interval(days => p_days));
  -- close previous trial so it does not overlap
  update subscriptions set status = 'expired'
   where user_id = p_user and status = 'trial';
  insert into subscriptions(user_id, plan_id, provider, status, current_period_end, provider_ref)
  values (p_user, p_plan, p_provider, 'active', v_end, p_ref);
  return v_end;
end $$;

-- Award XP and recompute rank
create or replace function award_xp(p_user uuid, p_kind text, p_amount integer, p_ref uuid default null)
returns integer
language plpgsql set search_path = public as $$
declare v_xp integer;
begin
  insert into xp_events(user_id, kind, amount, ref_id) values (p_user, p_kind, p_amount, p_ref);
  insert into user_stats(user_id, xp) values (p_user, p_amount)
  on conflict (user_id) do update set xp = user_stats.xp + excluded.xp, updated_at = now()
  returning xp into v_xp;
  update user_stats set rank = case
      when v_xp >= 20000 then 'legend'
      when v_xp >= 8000  then 'champion'
      when v_xp >= 3000  then 'veteran'
      when v_xp >= 800   then 'warrior'
      else 'recruit' end
  where user_id = p_user;
  return v_xp;
end $$;

-- Muscle recovery map: hours since each muscle was last trained (last 7 days)
create or replace function muscle_recovery(p_user uuid)
returns table(muscle text, last_trained timestamptz, hours_since numeric, sets_7d integer)
language sql stable set search_path = public as $$
  with s as (
    select w.finished_at, e.primary_muscle as m, 1.0 as weight
      from workout_sets ws join workouts w on w.id = ws.workout_id join exercises e on e.id = ws.exercise_id
     where w.user_id = p_user and w.finished_at > now() - interval '7 days' and ws.done
    union all
    select w.finished_at, unnest(e.secondary_muscles), 0.5
      from workout_sets ws join workouts w on w.id = ws.workout_id join exercises e on e.id = ws.exercise_id
     where w.user_id = p_user and w.finished_at > now() - interval '7 days' and ws.done
  )
  select mg.id,
         max(s.finished_at),
         round(extract(epoch from (now() - max(s.finished_at))) / 3600, 1),
         coalesce(round(sum(s.weight))::int, 0)
    from muscle_groups mg left join s on s.m = mg.id
   group by mg.id;
$$;

-- Weekly league table for a squad (XP earned since Monday, Tashkent time)
create or replace function squad_week_board(p_squad uuid)
returns table(user_id uuid, first_name text, xp_week integer, rank text)
language sql stable set search_path = public as $$
  select u.id, u.first_name,
         coalesce(sum(x.amount), 0)::int as xp_week,
         coalesce(st.rank, 'recruit')
    from squad_members sm
    join users u on u.id = sm.user_id
    left join user_stats st on st.user_id = u.id
    left join xp_events x on x.user_id = u.id
         and x.created_at >= (date_trunc('week', now() at time zone 'Asia/Tashkent') at time zone 'Asia/Tashkent')
   where sm.squad_id = p_squad
   group by u.id, u.first_name, st.rank
   order by xp_week desc;
$$;

-- Mark expired subscriptions (run hourly by cron)
create or replace function expire_subscriptions() returns integer
language sql set search_path = public as $$
  with upd as (
    update subscriptions set status = 'expired'
     where status in ('trial', 'active', 'past_due') and current_period_end < now()
    returning 1
  ) select count(*)::int from upd;
$$;

-- ---------------------------------------------------------------------
-- Admin KPI views
-- ---------------------------------------------------------------------
create or replace view v_daily_kpis with (security_invoker = on) as
select d::date as day,
  (select count(*) from users u where u.created_at::date = d::date)                                  as new_users,
  (select count(*) from profiles p where p.onboarding_done_at::date = d::date)                       as onboarded,
  (select count(distinct w.user_id) from workouts w where w.started_at::date = d::date)              as active_trainers,
  (select count(*) from payments p where p.status = 'paid' and p.paid_at::date = d::date)            as payments,
  (select coalesce(sum(case when currency = 'UZS' then amount / 100 else 0 end), 0)
     from payments p where p.status = 'paid' and p.paid_at::date = d::date)                          as revenue_uzs,
  (select coalesce(sum(case when currency = 'XTR' then amount else 0 end), 0)
     from payments p where p.status = 'paid' and p.paid_at::date = d::date)                          as revenue_stars
from generate_series(current_date - 29, current_date, interval '1 day') d;

create or replace view v_partner_earnings with (security_invoker = on) as
select pa.id as partner_id, pa.name, pa.code, pa.commission_pct,
  count(distinct u.id)                                           as users,
  count(p.id) filter (where p.status = 'paid')                   as paid_payments,
  coalesce(sum(p.amount) filter (where p.status = 'paid' and p.currency = 'UZS'), 0) / 100 as revenue_uzs,
  round(coalesce(sum(p.amount) filter (where p.status = 'paid' and p.currency = 'UZS'), 0) / 100 * pa.commission_pct / 100) as commission_uzs
from partners pa
left join users u on u.partner_id = pa.id
left join payments p on p.user_id = u.id
group by pa.id;

-- ---------------------------------------------------------------------
-- Row Level Security
-- ---------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'users','profiles','muscle_groups','equipment','exercises','programs','program_days',
    'program_day_exercises','user_programs','workouts','workout_sets','personal_records','foods',
    'food_logs','water_logs','body_metrics','user_stats','xp_events','achievements','user_achievements',
    'challenges','challenge_participants','squads','squad_members','subscription_plans','subscriptions',
    'payments','partners','promo_codes','promo_redemptions','notification_log','admin_audit']
  loop
    execute format('alter table %I enable row level security', t);
  end loop;
end $$;

-- Public, cacheable catalog (read-only, published rows only)
create policy catalog_muscles_read   on muscle_groups        for select to anon, authenticated using (true);
create policy catalog_equipment_read on equipment            for select to anon, authenticated using (true);
create policy catalog_exercises_read on exercises            for select to anon, authenticated using (is_published);
create policy catalog_programs_read  on programs             for select to anon, authenticated using (is_published);
create policy catalog_pdays_read     on program_days         for select to anon, authenticated
  using (exists (select 1 from programs p where p.id = program_id and p.is_published));
create policy catalog_pdex_read      on program_day_exercises for select to anon, authenticated
  using (exists (select 1 from program_days d join programs p on p.id = d.program_id where d.id = program_day_id and p.is_published));
create policy catalog_foods_read     on foods                for select to anon, authenticated using (is_published);
create policy catalog_ach_read       on achievements         for select to anon, authenticated using (true);
create policy catalog_plans_read     on subscription_plans   for select to anon, authenticated using (is_active);

-- Business functions are for the service role only
revoke execute on function grant_premium(uuid, text, pay_provider, integer, text, timestamptz) from public, anon, authenticated;
revoke execute on function award_xp(uuid, text, integer, uuid) from public, anon, authenticated;
revoke execute on function expire_subscriptions() from public, anon, authenticated;
revoke execute on function has_premium(uuid) from public, anon, authenticated;
revoke execute on function premium_until(uuid) from public, anon, authenticated;
revoke execute on function muscle_recovery(uuid) from public, anon, authenticated;
revoke execute on function squad_week_board(uuid) from public, anon, authenticated;
revoke all on v_daily_kpis, v_partner_earnings from anon, authenticated;
grant execute on function grant_premium(uuid, text, pay_provider, integer, text, timestamptz) to service_role;
grant execute on function award_xp(uuid, text, integer, uuid) to service_role;
grant execute on function expire_subscriptions() to service_role;
grant execute on function has_premium(uuid), premium_until(uuid), muscle_recovery(uuid), squad_week_board(uuid) to service_role;
grant select on v_daily_kpis, v_partner_earnings to service_role;
