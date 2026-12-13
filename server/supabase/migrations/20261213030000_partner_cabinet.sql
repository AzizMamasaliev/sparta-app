-- Partner cabinet: one-time invite that links a partner record to the partner's own Telegram account.
alter table partners add column if not exists invite_token text unique;
alter table partners add column if not exists linked_at timestamptz;
