-- 003_sync_runtime.sql
-- Additive indexes for outbox/messages/events access patterns (safe, idempotent).

create index if not exists outbox_status_created_at_idx
  on outbox (status, created_at);

create index if not exists messages_conversation_id_id_idx
  on messages (conversation_id, id);

create index if not exists events_tenant_awb_created_at_idx
  on events (tenant_id, awb, created_at);
