-- Additive: maps a Telegram chat to the conversation it was linked to.
create table if not exists telegram_links (
  chat_id text primary key,
  conversation_id uuid not null references conversations(id) on delete cascade
);
alter table telegram_links enable row level security;
