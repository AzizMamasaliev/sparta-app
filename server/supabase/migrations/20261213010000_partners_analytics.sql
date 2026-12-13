-- Partner analytics: explicit links to partners, shop partners, per-partner report.
alter table app_events    drop constraint if exists app_events_partner_fk;
alter table feedback      drop constraint if exists feedback_partner_fk;
alter table churn_reasons drop constraint if exists churn_reasons_partner_fk;
alter table app_events    add constraint app_events_partner_fk    foreign key (partner_id) references partners(id) on delete set null;
alter table feedback      add constraint feedback_partner_fk      foreign key (partner_id) references partners(id) on delete set null;
alter table churn_reasons add constraint churn_reasons_partner_fk foreign key (partner_id) references partners(id) on delete set null;

alter table partners drop constraint if exists partners_kind_check;
alter table partners add constraint partners_kind_check check (kind in ('trainer', 'blogger', 'gym', 'shop', 'other'));
alter table users add column if not exists blocked_at timestamptz;

create or replace function admin_partner(p_id uuid, p_days integer default 30)
returns jsonb language sql stable set search_path = public as $$
with
  pu as (select * from users where partner_id = p_id),
  prem as (select distinct s.user_id from subscriptions s join pu on pu.id = s.user_id
           where s.status in ('trial', 'active') and s.current_period_end > now()),
  pays as (select * from payments where partner_id = p_id and status = 'paid'),
  since as (select now() - make_interval(days => greatest(1, least(p_days, 365))) t)
select jsonb_build_object(
  'partner', (select to_jsonb(p) - 'payout_details' from partners p where p.id = p_id),
  'totals', (select jsonb_build_object(
      'users', count(*),
      'onboarded', count(pr.onboarding_done_at),
      'active_7d', count(*) filter (where pu.last_seen_at > now() - interval '7 days'),
      'inactive_14d', count(*) filter (where pu.last_seen_at < now() - interval '14 days'),
      'blocked', count(*) filter (where pu.blocked_bot),
      'premium_now', (select count(*) from prem),
      'paid_ever', (select count(distinct user_id) from pays),
      'new_period', count(*) filter (where pu.created_at > (select t from since)),
      'workouts_period', (select count(*) from workouts w join pu u2 on u2.id = w.user_id where w.finished_at > (select t from since)))
    from pu left join profiles pr on pr.user_id = pu.id),
  'money', (select jsonb_build_object(
      'stars', coalesce(sum(amount) filter (where currency = 'XTR'), 0),
      'uzs', coalesce(sum(amount) filter (where currency = 'UZS'), 0) / 100,
      'stars_period', coalesce(sum(amount) filter (where currency = 'XTR' and paid_at > (select t from since)), 0),
      'uzs_period', coalesce(sum(amount) filter (where currency = 'UZS' and paid_at > (select t from since)), 0) / 100,
      'trainer_share_stars', coalesce(sum(trainer_share) filter (where currency = 'XTR'), 0),
      'trainer_share_uzs', coalesce(sum(trainer_share) filter (where currency = 'UZS'), 0) / 100,
      'payments', count(*))
    from pays),
  'plans', (select coalesce(jsonb_object_agg(plan_id, n), '{}') from (select plan_id, count(*) n from pays group by plan_id) x),
  'channels', (select coalesce(jsonb_agg(x order by x.users desc), '[]') from (
      select coalesce(first_channel, '—') channel, count(*) users,
             count(*) filter (where last_seen_at > now() - interval '7 days') active_7d,
             count(distinct py.user_id) paid
      from pu left join pays py on py.user_id = pu.id group by 1) x),
  'churn', (select coalesce(jsonb_object_agg(reason, n), '{}') from
      (select reason, count(*) n from churn_reasons where partner_id = p_id group by reason) c),
  'feedback', (select coalesce(jsonb_agg(f order by f.created_at desc), '[]') from
      (select id, kind, rating, text, status, created_at from feedback where partner_id = p_id order by created_at desc limit 10) f),
  'daily', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'new', (select count(*) from pu where (created_at at time zone 'Asia/Tashkent')::date = d::date)) order by d), '[]')
      from generate_series((now() at time zone 'Asia/Tashkent')::date - (least(p_days, 60) - 1), (now() at time zone 'Asia/Tashkent')::date, interval '1 day') d)
);
$$;
revoke execute on function admin_partner(uuid, integer) from public, anon, authenticated;
grant execute on function admin_partner(uuid, integer) to service_role;
