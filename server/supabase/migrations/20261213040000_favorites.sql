-- Favorites: exercises a user saved for quick access ("Мой комплекс").
create table if not exists favorites (
  user_id     uuid not null references users(id) on delete cascade,
  exercise_id uuid not null references exercises(id) on delete cascade,
  position    smallint not null default 0,
  created_at  timestamptz not null default now(),
  primary key (user_id, exercise_id)
);
alter table favorites enable row level security;
revoke all on favorites from anon, authenticated;
