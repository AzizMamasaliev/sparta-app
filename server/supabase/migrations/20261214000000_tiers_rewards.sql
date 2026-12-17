-- Tiers (Free / Standard / Premium / Individual), rewards with progress, Uzbek muscle name fix.

-- 1) Uzbek name for "Спина"
update muscle_groups set name_uz = 'Bel' where id = 'back';

-- 2) Plan tiers: 1 = Standard, 2 = Premium, 3 = Individual
alter table subscription_plans add column if not exists tier smallint not null default 2 check (tier between 1 and 3);
update subscription_plans set tier = 2, title_ru = 'Премиум — 1 месяц', title_uz = 'Premium — 1 oy', sort = 3 where id = 'premium_month';
update subscription_plans set tier = 2, title_ru = 'Премиум — 1 год', title_uz = 'Premium — 1 yil', sort = 4 where id = 'premium_year';
insert into subscription_plans (id, title_uz, title_ru, period_days, price_uzs, price_stars, is_recurring_stars, is_active, sort, tier) values
  ('standard_month', 'Standart — 1 oy', 'Стандарт — 1 месяц', 30, 29000, 120, true, true, 1, 1),
  ('standard_year', 'Standart — 1 yil', 'Стандарт — 1 год', 365, 239000, 960, false, true, 2, 1),
  ('individual_month', 'Individual — 1 oy', 'Индивидуальный — 1 месяц', 30, 149000, 600, true, true, 5, 3)
on conflict (id) do nothing;

-- Highest active tier of a user (0 = free). Trial / promo / admin grants without a plan count as Premium.
create or replace function user_tier(p_user uuid) returns smallint
language sql stable set search_path = public as $$
  select coalesce(max(coalesce(sp.tier, 2)), 0)::smallint
  from subscriptions s left join subscription_plans sp on sp.id = s.plan_id
  where s.user_id = p_user and s.status in ('trial', 'active', 'past_due') and s.current_period_end > now();
$$;
revoke execute on function user_tier(uuid) from public, anon, authenticated;
grant execute on function user_tier(uuid) to service_role;

-- 3) Free tier gets one basic exercise per muscle group; the rest becomes paid
update exercises set is_premium = true where id in (
  select id from (
    select id, row_number() over (partition by primary_muscle order by (level = 'beginner') desc, slug) rn
    from exercises where not is_premium
  ) x where rn > 1
);

-- 4) Rewards: each achievement has a metric and a goal, so the app can show progress
alter table achievements add column if not exists metric text;
alter table achievements add column if not exists goal integer;
alter table achievements add column if not exists tier_min smallint not null default 0;
alter table achievements add column if not exists grp text not null default 'train';

update achievements set metric = 'workouts', goal = 1, grp = 'train' where id = 'first_workout';
update achievements set metric = 'streak', goal = 7, grp = 'streak' where id = 'streak_7';
update achievements set metric = 'streak', goal = 30, grp = 'streak' where id = 'streak_30';
update achievements set metric = 'prs', goal = 1, grp = 'train' where id = 'first_pr';
update achievements set metric = 'food_days', goal = 7, grp = 'food' where id = 'food_week';
update achievements set grp = 'friends' where id = 'squad_founder';
update achievements set metric = 'invites', goal = 3, grp = 'friends' where id = 'invite_3';
update achievements set metric = 'volume', goal = 10000, grp = 'train' where id = 'volume_10t';

insert into achievements (id, title_uz, title_ru, desc_uz, desc_ru, icon, xp, sort, metric, goal, tier_min, grp) values
  ('streak_3', 'Uchqun', 'Искра', '3 kun ketma-ket mashq', '3 дня подряд', 'fire', 50, 10, 'streak', 3, 0, 'streak'),
  ('streak_14', 'Temir iroda', 'Железная воля', '14 kunlik seriya', 'Серия 14 дней', 'fire', 300, 11, 'streak', 14, 0, 'streak'),
  ('streak_60', 'Legion', 'Легион', '60 kunlik seriya', 'Серия 60 дней', 'shield', 1000, 12, 'streak', 60, 0, 'streak'),
  ('streak_100', 'Afsona', 'Легенда', '100 kunlik seriya', 'Серия 100 дней', 'crown', 2000, 13, 'streak', 100, 0, 'streak'),
  ('workouts_10', 'Jangchi', 'Воин', '10 ta mashgʻulot', '10 тренировок', 'helmet', 150, 20, 'workouts', 10, 0, 'train'),
  ('workouts_50', 'Gladiator', 'Гладиатор', '50 ta mashgʻulot', '50 тренировок', 'helmet', 500, 21, 'workouts', 50, 0, 'train'),
  ('workouts_100', 'Haqiqiy spartalik', 'Настоящий спартанец', '100 ta mashgʻulot', '100 тренировок', 'crown', 1000, 22, 'workouts', 100, 2, 'train'),
  ('volume_50t', '50 tonna', '50 тонн', 'Jami 50 000 kg', 'Суммарно 50 000 кг', 'weight', 600, 23, 'volume', 50000, 0, 'train'),
  ('volume_100t', '100 tonna', '100 тонн', 'Jami 100 000 kg', 'Суммарно 100 000 кг', 'weight', 1200, 24, 'volume', 100000, 2, 'train'),
  ('food_30', 'Ovqat ustasi', 'Мастер питания', '30 kun ovqat kundaligi', '30 дней дневника питания', 'bowl', 500, 30, 'food_days', 30, 0, 'food'),
  ('invite_1', 'Birinchi safdosh', 'Первый соратник', '1 doʻstni taklif qildingiz', 'Пригласили 1 друга', 'spears', 100, 40, 'invites', 1, 0, 'friends'),
  ('invite_10', 'Lashkarboshi', 'Полководец', '10 doʻstni taklif qildingiz', 'Пригласили 10 друзей', 'banner', 1000, 41, 'invites', 10, 0, 'friends'),
  ('paid_1', 'Tarafdor', 'Сторонник', 'Birinchi obuna', 'Первая подписка', 'star', 200, 50, 'paid_months', 1, 0, 'loyal'),
  ('paid_3', 'Sadoqat', 'Верность', '3 oy uzluksiz obuna', '3 месяца подписки без перерыва', 'star', 500, 51, 'paid_months', 3, 0, 'loyal'),
  ('paid_6', 'Oltin qalqon', 'Золотой щит', '6 oy uzluksiz obuna', '6 месяцев без перерыва', 'shield', 1000, 52, 'paid_months', 6, 0, 'loyal'),
  ('paid_12', 'SPARTA bilan bir yil', 'Год со SPARTA', '12 oy uzluksiz obuna', '12 месяцев без перерыва', 'crown', 2000, 53, 'paid_months', 12, 0, 'loyal')
on conflict (id) do nothing;

-- Current values of every reward metric
create or replace function reward_metrics(p_user uuid) returns jsonb
language sql stable set search_path = public as $$
  with st as (select * from user_stats where user_id = p_user),
  subs as (
    select s.started_at, least(s.current_period_end, now()) as e
    from subscriptions s
    where s.user_id = p_user and s.plan_id is not null and s.status <> 'trial' and s.provider not in ('promo', 'manual')
  ),
  marked as (
    select started_at, e,
      case when started_at > max(e) over (order by started_at rows between unbounded preceding and 1 preceding) + interval '3 days'
           then 1 else 0 end as brk
    from subs
  ),
  isl as (select started_at, e, sum(brk) over (order by started_at) g from marked),
  chain as (
    select g, min(started_at) s0, max(e) e1 from isl group by g
  ),
  cur as (select * from chain order by e1 desc limit 1)
  select jsonb_build_object(
    'streak', coalesce((select greatest(current_streak, best_streak) from st), 0),
    'workouts', coalesce((select workouts_total from st), 0),
    'volume', coalesce((select volume_total_kg::int from st), 0),
    'prs', (select count(*) from personal_records where user_id = p_user),
    'food_days', (select count(distinct logged_on) from food_logs where user_id = p_user),
    'invites', (select count(*) from users where referrer_id = p_user),
    'paid_months', coalesce((select case when e1 > now() - interval '3 days' then floor(extract(epoch from (e1 - s0)) / 2592000)::int + 1 else 0 end from cur), 0),
    'current_streak', coalesce((select current_streak from st), 0)
  );
$$;

-- Gives every reward whose goal is reached; returns ids earned right now
create or replace function check_rewards(p_user uuid) returns text[]
language plpgsql set search_path = public as $$
declare
  m jsonb := reward_metrics(p_user);
  v_tier smallint := user_tier(p_user);
  v_new text[];
  r record;
begin
  with ins as (
    insert into user_achievements (user_id, achievement_id)
    select p_user, a.id from achievements a
    where a.metric is not null and a.goal is not null and a.tier_min <= v_tier
      and coalesce((m ->> a.metric)::numeric, 0) >= a.goal
    on conflict do nothing
    returning achievement_id
  ) select coalesce(array_agg(achievement_id), '{}') into v_new from ins;
  for r in select id, xp from achievements where id = any (v_new) loop
    perform award_xp(p_user, 'achievement', r.xp, null);
  end loop;
  return v_new;
end;
$$;
revoke execute on function reward_metrics(uuid), check_rewards(uuid) from public, anon, authenticated;
grant execute on function reward_metrics(uuid), check_rewards(uuid) to service_role;

-- 5) Daily motivation
alter table users add column if not exists motivation boolean not null default true;
create table if not exists motivation_quotes (
  id serial primary key,
  kind text not null default 'kick' check (kind in ('kick', 'compliment', 'quote', 'tip')),
  text_uz text not null,
  text_ru text not null,
  is_active boolean not null default true
);
alter table motivation_quotes enable row level security;
revoke all on motivation_quotes from anon, authenticated;

-- 17.12: prices and VIP name
update subscription_plans set price_uzs = 39000, price_stars = 160 where id = 'standard_month';
update subscription_plans set price_uzs = 312000, price_stars = 1280 where id = 'standard_year';
update subscription_plans set price_uzs = 69000, price_stars = 280 where id = 'premium_month';
update subscription_plans set price_uzs = 552000, price_stars = 2250 where id = 'premium_year';
update subscription_plans set title_uz = 'VIP — 1 oy', title_ru = 'VIP — 1 месяц' where id = 'individual_month';
