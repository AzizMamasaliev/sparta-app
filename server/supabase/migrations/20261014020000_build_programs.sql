-- Builds programs (all weeks/days/exercises) from a compact JSON spec. Existing programs keep their days.
-- Progression: weeks 1–2 → 3 sets, from week 3 → 4 sets; timed holds +10 s every 2 weeks (max 60 s).
create or replace function build_programs(spec jsonb) returns integer
language plpgsql set search_path = public as $$
declare
  p jsonb; d jsonb; e text; w int; di int; pos int;
  v_prog uuid; v_day uuid; v_ex record; v_gym boolean;
  v_sets int; v_rmin int; v_rmax int; v_dur int; v_rest int; n int := 0;
begin
  for p in select * from jsonb_array_elements(spec) loop
    insert into programs (slug,title_ru,title_uz,description_ru,description_uz,goal,level,place,gender_focus,weeks,days_per_week,minutes_per_day,is_premium,is_published,sort)
    values (p->>'s', p->>'ru', p->>'uz', p->>'dru', p->>'duz', (p->>'g')::goal_type, (p->>'l')::level_type, (p->>'pl')::place_type,
            p->>'gf', (p->>'w')::int, (p->>'dpw')::int, (p->>'mins')::int, (p->>'pr')::boolean, true, (p->>'o')::int)
    on conflict (slug) do update set title_ru=excluded.title_ru, title_uz=excluded.title_uz, description_ru=excluded.description_ru,
      description_uz=excluded.description_uz, goal=excluded.goal, level=excluded.level, place=excluded.place, gender_focus=excluded.gender_focus,
      weeks=excluded.weeks, days_per_week=excluded.days_per_week, minutes_per_day=excluded.minutes_per_day, is_premium=excluded.is_premium,
      is_published=true, sort=excluded.sort
    returning id into v_prog;
    -- days are built once; to rebuild a program, remove its days manually first
    if exists (select 1 from program_days where program_id = v_prog) then continue; end if;
    v_gym := p->>'pl' = 'gym';
    for w in 1 .. (p->>'w')::int loop
      di := 0;
      for d in select * from jsonb_array_elements(p->'days') loop
        di := di + 1;
        insert into program_days (program_id, week, day, title_ru, title_uz)
        values (v_prog, w, di, d->>'ru', d->>'uz') returning id into v_day;
        pos := 0;
        for e in select * from jsonb_array_elements_text(d->'ex') loop
          pos := pos + 1;
          select id, unit, mechanics into v_ex from exercises where slug = e;
          if not found then raise exception 'exercise % not found', e; end if;
          v_sets := case when w <= 2 then 3 else 4 end;
          v_rmin := null; v_rmax := null; v_dur := null;
          if v_ex.unit = 'time' then
            v_dur := least(30 + 10 * ((w - 1) / 2), 60);
          elsif v_ex.mechanics = 'cardio' then
            v_dur := 40;
          elsif v_gym and v_ex.mechanics = 'compound' then
            if p->>'g' = 'strength' then v_rmin := 5; v_rmax := 8; else v_rmin := 8; v_rmax := 12; end if;
          elsif v_ex.mechanics = 'isolation' then
            v_rmin := 12; v_rmax := 15;
          else
            if w <= 2 then v_rmin := 10; v_rmax := 15; else v_rmin := 12; v_rmax := 20; end if;
          end if;
          if p->>'s' = 'street-workout' and e in ('pull-up', 'chin-up', 'dips') then v_rmin := 5; v_rmax := 10; end if;
          v_rest := case when v_gym then 90 when d->>'k' = 'circuit' then 45 else 60 end;
          if p->>'g' = 'gain' and v_ex.mechanics = 'compound' then v_rest := 120; end if;
          insert into program_day_exercises (program_day_id, exercise_id, position, sets, reps_min, reps_max, duration_sec, rest_sec)
          values (v_day, v_ex.id, pos, v_sets, v_rmin, v_rmax, v_dur, v_rest);
        end loop;
        update program_days set focus = (
          select array_agg(distinct ex.primary_muscle) from program_day_exercises x join exercises ex on ex.id = x.exercise_id
          where x.program_day_id = v_day) where id = v_day;
        n := n + 1;
      end loop;
    end loop;
  end loop;
  return n;
end $$;
revoke execute on function build_programs(jsonb) from public, anon, authenticated;
