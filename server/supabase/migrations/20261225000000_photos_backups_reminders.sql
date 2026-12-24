-- Trainer photos (public), daily JSON backups (private), fast lookup of unanswered client messages
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('coach-photos', 'coach-photos', true, 1048576, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit)
values ('backups', 'backups', false, 52428800)
on conflict (id) do nothing;
create index if not exists coach_messages_unread_idx on coach_messages (sender, created_at) where read_at is null;
alter table coach_assignments add column if not exists last_reminded_at timestamptz;
