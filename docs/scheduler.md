# Scheduler, Secrets and Runtime Flags

This runbook explains how `/api/tick` is triggered, how `CRON_SECRET` is stored, and what must be set in Vercel.

![Tick scheduling, secrets and gates](images/scheduling.svg)

## Why two schedulers?

| Trigger | Cadence | Role |
|---|---|---|
| **Supabase `pg_cron` + `pg_net`** | every minute (`* * * * *`) | Primary scheduler; calls the deployed `/api/tick` |
| **Vercel cron** (`vercel.json`) | daily (`0 6 * * *`) | Hobby-plan-compatible fallback |

Vercel Hobby only allows daily cron jobs. The product needs near-real-time sync, outbox retries, reminders, and keepalive, so Supabase `pg_cron` invokes `POST /api/tick` every minute.

## What `/api/tick` accepts and does

Authentication (fail closed):

- `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret: <CRON_SECRET>`
- Missing `CRON_SECRET` on the server, wrong secret, or query-string secret → `401`
- Both `GET` and `POST` are supported for schedulers

One bounded, repeat-safe call:

1. Syncs up to 2 pages × 50 NDRs into `shipments`.
2. Drains up to 25 outbox rows (pending or stale `processing`) using each row's tenant TMS client and the same idempotency key on retries.
3. Sends at most one due reminder per eligible conversation (atomic claim; skips opted-out, human-mode, done, locked, or recently-inbound conversations).
4. Inserts and deletes one `keepalive_pings` row to keep the free Supabase project active.
5. Returns counts only — no PII or secrets.

## Supabase `pg_cron` setup

The repository script is idempotent:

```bash
# Run from repo root. Reads .env.local, then process.env overrides.
node scripts/setup-tick-cron.mjs
```

Required/optional inputs:

| Env | Required | Default / notes |
|---|---|---|
| `DATABASE_URL` | Yes | Supabase Postgres connection string |
| `CRON_SECRET` | Yes | 32+ random bytes; must match Vercel Production `CRON_SECRET` |
| `TICK_URL` | No | Defaults to `https://acciojobs-fde-project.vercel.app/api/tick` |
| `TICK_SCHEDULE` | No | Defaults to `* * * * *` |
| `PG_FAMILY` | No | Set `4` if local DNS resolves Supabase IPv6 first and the connection hangs |

What the script sets up:

1. `create extension if not exists pg_cron` and `pg_net` (Supabase preloads them).
2. Creates private schema and revokes public access.
3. Stores/rotates `CRON_SECRET` in **Supabase Vault** as `dellivery_tick_cron_secret` (never in `cron.job` or SQL source).
4. Creates `private.run_tick()` (security definer, `search_path = ''`) which reads the Vault secret at call time and calls `net.http_post` to `TICK_URL` with `Authorization: Bearer <secret>` and a 55-second timeout.
5. Grants execute only to `postgres`; revokes `public`, `anon`, `authenticated`.
6. Schedules/replaces cron job `dellivery-tick` with `select private.run_tick();` at the schedule.

The current deployment was configured with this script on **24 Dec 2026**: job `dellivery-tick` is active every minute and `net._http_response` recorded HTTP `200` from `/api/tick`.

### Verify in Supabase SQL Editor

```sql
-- 1) Job exists and is active
select jobid, jobname, schedule, active
from cron.job
where jobname = 'dellivery-tick';

-- 2) Recent runs succeeded
select jobid, runid, status, return_message, start_time, end_time
from cron.job_run_details
order by runid desc
limit 5;

-- 3) The HTTP call from pg_net returned 200
select id, status_code, left(content::text, 200) as content_preview, created
from net._http_response
order by id desc
limit 5;

-- 4) Keepalive table stays empty/near-empty
select count(*) as pings from keepalive_pings;
```

Expected: active job, `succeeded` runs, `status_code = 200`, `pings = 0`.

Never run `select * from vault.secrets` or print decrypted secrets in logs/screenshots.

## Vercel setup checklist

### Required for tick (already working)

- `CRON_SECRET` exists in **Production** env and equals the value used by `setup-tick-cron.mjs`
- `DATABASE_URL`, `ENCRYPTION_KEY`, `TMS_BASE_URL`, `TMS_API_KEY` exist in Production
- `OPS_PASSWORD` exists in Production for the ops console

Vercel automatically sends `Authorization: Bearer <CRON_SECRET>` for its own cron requests when `CRON_SECRET` is set. The daily Vercel cron in `vercel.json` needs no code change; leave it as a fallback.

### Enable or disable eval hooks (current live value is `true`)

Live `/api/health` reports `ENABLE_EVAL_HOOKS: true` (verified 26 Dec 2026); `/api/eval/conversations` rejects `{}` with `400`. To turn hooks off after a demo window:

1. Vercel Dashboard → Project → **Settings → Environment Variables** → **Production**
2. Set `ENABLE_EVAL_HOOKS=false` (or remove it; default is `false`)
3. Save, then **Deployments → latest → Redeploy** (existing deployments keep old env values)
4. Verify:

```bash
curl -i -X POST https://acciojobs-fde-project.vercel.app/api/eval/conversations \
  -H "Content-Type: application/json" -d '{}'
```

- `400 {"ok":false,"error":"invalid_request"}` → hooks enabled (empty body rejected)
- `404 {"ok":false,"error":"not_found"}` → hooks disabled

To re-enable, set `ENABLE_EVAL_HOOKS=true` and redeploy; confirm with the same curl. Do **not** leave `ENABLE_EVAL_HOOKS=true` on untrusted/long-lived public environments without monitoring; eval routes are rate-limited and never echo `tms_api_key`, but they are not separately secret-authenticated.

### Rotating `CRON_SECRET` or changing the tick URL

1. Generate a new secret (`openssl rand -hex 32`) and update `.env.local`.
2. Update `CRON_SECRET` in Vercel Production and redeploy.
3. Set optional `TICK_URL` / `TICK_SCHEDULE` if changing those.
4. Re-run:
   ```bash
   node scripts/setup-tick-cron.mjs
   ```
   This updates the Vault secret and reschedules the job.
5. Check `cron.job_run_details` and `net._http_response` again.

If Vercel and Vault secrets differ, pg_cron calls receive `401` and outbox/reminders stop advancing until fixed.

### Disable the minute scheduler

```sql
select cron.unschedule('dellivery-tick');
```

The daily Vercel cron fallback remains. To re-enable, run `node scripts/setup-tick-cron.mjs` again.

## Related environment variables

| Variable | Effect |
|---|---|
| `ENABLE_EVAL_HOOKS=true` | Exposes `POST /api/eval/conversations` and `POST /api/eval/conversations/[id]/messages`; off → `404` (live: `true`) |
| `CRON_SECRET` | Protects `/api/tick` and `/api/webhooks/tms` (header/bearer only; query-secret rejected on tick, legacy fallback on webhook only) |
| `OPS_PASSWORD` | Shared ops login fallback (named agents via `OPS_AGENT_USERS` / `ops_users` sessions preferred) |
| `ENCRYPTION_KEY` | Required for fail-closed encryption/hash of tenant keys, PII, and outbox payloads; do not rotate without a data migration plan |
| `LLM_*` | Optional fallback provider; rules-only works with these unset |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET` | Optional; both enable `POST /api/webhooks/telegram` (404 otherwise). Telegram send helper is mock/quiet without the token |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM_NUMBER` | Optional; all three enable real Twilio voice calls, otherwise `/api/voice` returns mock `MOCK…` results |
| `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Optional; all four enable `/api/webhooks/whatsapp` |
