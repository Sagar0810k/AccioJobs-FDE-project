-- 004_layer5_outbox_lock.sql
-- Additive: outbox retry/claim fields + status guard, and indexes for orchestrator lookups.

alter table outbox add column if not exists next_retry_at timestamptz;
alter table outbox add column if not exists claimed_at timestamptz;
alter table outbox add column if not exists last_attempt_at timestamptz;
alter table outbox add column if not exists claim_token text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'outbox_status_check'
  ) then
    alter table outbox
      add constraint outbox_status_check
      check (status in ('pending', 'processing', 'done', 'failed'));
  end if;
end $$;

create index if not exists outbox_status_next_retry_idx
  on outbox (status, next_retry_at, created_at);

create index if not exists outbox_claimed_at_idx
  on outbox (claimed_at)
  where status = 'processing';

-- conversation lock / lease lookup
create index if not exists conversations_locked_until_idx
  on conversations (locked_until);

-- events: add conversation_id for timeline lookups (additive, nullable)
alter table events add column if not exists conversation_id uuid references conversations(id);

create index if not exists events_conversation_id_idx
  on events (conversation_id, id);

-- public_token already unique (indexed), but ensure a named index exists for explicit lookups.
create index if not exists conversations_public_token_idx
  on conversations (public_token);
