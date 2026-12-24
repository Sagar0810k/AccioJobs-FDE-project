-- Dummy keepalive table to prevent idle-database pause (Supabase/free-tier inactivity).
-- Rows are inserted and deleted by scheduled jobs; no PII.

create table if not exists keepalive_pings (
  id bigint generated always as identity primary key,
  source text not null default 'tick',
  created_at timestamptz not null default now()
);

create index if not exists keepalive_pings_created_at_idx on keepalive_pings (created_at desc);
