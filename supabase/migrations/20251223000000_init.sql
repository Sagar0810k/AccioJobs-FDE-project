-- Dellivery NDR Rescue initial schema (PLAN.md §4, starting point)

create table if not exists tenants (
  id text primary key,              -- sha256 of the TMS key
  key_encrypted text not null,
  created_at timestamptz default now()
);

create table if not exists shipments (
  tenant_id text references tenants(id),
  awb text,
  ndr_id text not null,
  brand text,
  reason_code text,
  attempt_no int,
  payment_mode text,
  cod_amount int,
  city text,
  pincode text,
  customer_encrypted text,          -- name, phone, address line
  phone_hash text,
  attempted_at timestamptz,
  primary key (tenant_id, awb)
);

create table if not exists conversations (
  id uuid primary key default gen_random_uuid(),
  public_token text unique not null,
  tenant_id text,
  awb text,
  ndr_id text,
  language text,
  state text not null,
  mode text not null default 'bot',  -- bot | human
  context jsonb not null default '{}', -- slots collected so far
  attempts int not null default 0,   -- failed understandings
  handoff_reason text,
  reminded_at timestamptz,
  last_inbound_at timestamptz,
  contacted_at timestamptz default now(),
  resolved_at timestamptz,
  locked_until timestamptz,
  unique (tenant_id, ndr_id)
);

create table if not exists messages (
  id bigserial primary key,
  conversation_id uuid references conversations(id),
  sender text not null,             -- customer | bot | agent
  body text not null,
  meta jsonb,                       -- intent, source, confidence
  client_id text,
  created_at timestamptz default now(),
  unique (conversation_id, client_id)
);

create table if not exists outbox (
  id bigserial primary key,
  tenant_id text,
  ndr_id text,
  awb text,
  conversation_id uuid,
  kind text not null,               -- outcome | opt_out
  action text not null,             -- reattempt | address | prepaid | rto | opt_out
  payload jsonb not null,
  idempotency_key text not null unique,
  status text not null default 'pending', -- pending | done | failed
  tries int not null default 0,
  last_error text,
  created_at timestamptz default now(),
  unique (tenant_id, ndr_id, kind)  -- one outcome per NDR
);

create table if not exists events (               -- the timeline
  id bigserial primary key,
  tenant_id text,
  awb text,
  type text,
  detail jsonb,
  created_at timestamptz default now()
);

create table if not exists opt_outs (
  tenant_id text,
  phone_hash text,
  created_at timestamptz default now(),
  primary key (tenant_id, phone_hash)
);

create table if not exists llm_usage (
  id bigserial primary key,
  conversation_id uuid,
  input_tokens int,
  output_tokens int,
  created_at timestamptz default now()
);

create table if not exists tms_calls (
  tenant_id text,
  at timestamptz default now()
);
create index if not exists tms_calls_tenant_at_idx on tms_calls (tenant_id, at);
create index if not exists conversations_tenant_state_contacted_idx on conversations (tenant_id, state, contacted_at desc);
create index if not exists events_tenant_awb_id_idx on events (tenant_id, awb, id);

create or replace function take_tms_token(t text) returns int
language plpgsql as $$
declare n int; oldest timestamptz;
begin
  perform pg_advisory_xact_lock(hashtext(t));
  delete from tms_calls where tenant_id = t and at < now() - interval '60 seconds';
  select count(*), min(at) into n, oldest from tms_calls where tenant_id = t;
  if n < 28 then insert into tms_calls(tenant_id) values (t); return 0; end if;
  return ceil(extract(epoch from oldest + interval '60 seconds' - now()) * 1000);
end $$;
