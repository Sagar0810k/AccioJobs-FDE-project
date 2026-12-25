-- 007_ops_auth_rate_limits.sql
-- Additive: DB-backed shared rate limits, named ops agents/sessions, and login attempt audit.

create table if not exists rate_limit_buckets (
  bucket_key text primary key,
  window_start timestamptz not null,
  count int not null,
  expires_at timestamptz not null
);

create index if not exists rate_limit_buckets_expires_idx
  on rate_limit_buckets (expires_at);

create or replace function take_rate_limit(
  p_key text,
  p_limit int,
  p_window_ms int,
  p_now timestamptz
) returns table (allowed boolean, remaining int, retry_after_ms int)
language plpgsql as $$
declare
  v_expires timestamptz;
  v_count int;
  v_window interval;
begin
  perform pg_advisory_xact_lock(hashtext(p_key));
  delete from rate_limit_buckets where bucket_key = p_key and expires_at <= p_now;

  v_window := make_interval(secs => greatest(1000, p_window_ms) / 1000.0);

  select count, expires_at into v_count, v_expires
  from rate_limit_buckets
  where bucket_key = p_key
  for update;

  if not found then
    insert into rate_limit_buckets (bucket_key, window_start, count, expires_at)
    values (p_key, p_now, 1, p_now + v_window);
    return query select true, greatest(p_limit - 1, 0), 0;
    return;
  end if;

  if v_count >= p_limit then
    return query
      select false,
             0,
             greatest(1, ceil(extract(epoch from (v_expires - p_now)) * 1000)::int);
    return;
  end if;

  update rate_limit_buckets set count = count + 1 where bucket_key = p_key;
  return query select true, greatest(p_limit - (v_count + 1), 0), 0;
end $$;

create table if not exists ops_users (
  id uuid primary key default gen_random_uuid(),
  username text not null unique,
  display_name text not null,
  password_hash text not null,
  role text not null default 'agent' check (role in ('agent', 'admin')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists ops_sessions (
  token_hash text primary key,
  user_id uuid not null references ops_users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  last_seen_at timestamptz not null default now()
);

create index if not exists ops_sessions_user_idx on ops_sessions (user_id);
create index if not exists ops_sessions_expires_idx on ops_sessions (expires_at);

create table if not exists ops_login_attempts (
  id bigserial primary key,
  username text not null,
  ip_hash text not null,
  success boolean not null default false,
  attempted_at timestamptz not null default now()
);

create index if not exists ops_login_attempts_lookup_idx
  on ops_login_attempts (username, attempted_at desc);

create index if not exists ops_login_attempts_ip_idx
  on ops_login_attempts (ip_hash, attempted_at desc);
