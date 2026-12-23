create table if not exists sync_state (
  tenant_id text primary key,
  ndr_page int not null default 1,
  updated_at timestamptz not null default now()
);
