-- Live column added outside the original migrations (display name shown in the app)
alter table profiles add column if not exists display_name text;
