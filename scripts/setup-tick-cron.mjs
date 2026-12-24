#!/usr/bin/env node
/**
 * Configure a 1-minute Supabase pg_cron + pg_net job that calls POST /api/tick.
 *
 * Usage:
 *   node scripts/setup-tick-cron.mjs            # reads .env.local then process.env
 *   TICK_URL=https://your-app.vercel.app/api/tick TICK_SCHEDULE="* * * * *" node scripts/setup-tick-cron.mjs
 *
 * What it does (idempotent):
 *   1. Enables pg_cron and pg_net extensions (Supabase already preloads them).
 *   2. Stores CRON_SECRET in Supabase Vault as 'dellivery_tick_cron_secret'.
 *   3. Creates private.run_tick() (security definer) that reads the Vault secret
 *      and posts to TICK_URL with `Authorization: Bearer <CRON_SECRET>`.
 *   4. Verifies the endpoint accepts the request (2xx), then atomically replaces
 *      the pg_cron job 'dellivery-tick' with TICK_SCHEDULE (default every minute).
 *
 * The secret is never written to cron.job or printed.
 */
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { Client } from "pg";

function parseEnvValue(raw) {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed
      .slice(1, -1)
      .replace(/\\n/g, "\n")
      .replace(/\\r/g, "\r")
      .replace(/\\t/g, "\t")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }
  if (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2) {
    return trimmed.slice(1, -1);
  }
  // Unquoted value: strip an inline comment only when preceded by whitespace.
  return trimmed.replace(/\s+#.*$/, "").trim();
}

function loadEnvFile(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const rawLine of readFileSync(file, "utf8").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const withoutExport = line.startsWith("export ") ? line.slice(7).trim() : line;
    const eq = withoutExport.indexOf("=");
    if (eq <= 0) continue;
    const key = withoutExport.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    out[key] = parseEnvValue(withoutExport.slice(eq + 1));
  }
  return out;
}

const fileEnv = { ...loadEnvFile(path.join(process.cwd(), ".env")), ...loadEnvFile(path.join(process.cwd(), ".env.local")) };
const env = { ...fileEnv, ...process.env };

const databaseUrl = env.DATABASE_URL;
const cronSecret = env.CRON_SECRET;
const tickUrl = env.TICK_URL || "https://acciojobs-fde-project.vercel.app/api/tick";
const schedule = env.TICK_SCHEDULE || "* * * * *";
const verifyTick = env.TICK_VERIFY !== "0";
const secretName = "dellivery_tick_cron_secret";
const jobName = "dellivery-tick";

if (!databaseUrl) {
  console.error("DATABASE_URL is required (set env or .env.local)");
  process.exit(1);
}
if (!cronSecret || cronSecret.length < 32) {
  console.error("CRON_SECRET is required and must be at least 32 characters (set env or .env.local)");
  process.exit(1);
}

function validateTickUrl(raw) {
  if (/[\u0000-\u001f\u007f]/.test(raw) || raw.includes("$$")) {
    console.error("TICK_URL contains control characters or unsupported $$ sequence");
    process.exit(1);
  }
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    console.error("TICK_URL must be a valid absolute URL");
    process.exit(1);
  }
  if (parsed.username || parsed.password) {
    console.error("TICK_URL must not include embedded credentials");
    process.exit(1);
  }
  const isLocalhost = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalhost)) {
    console.error("TICK_URL must use https (http is allowed only for localhost testing)");
    process.exit(1);
  }
  if (parsed.pathname !== "/api/tick") {
    console.error("TICK_URL path must be /api/tick");
    process.exit(1);
  }
  return parsed.toString();
}

const validatedTickUrl = validateTickUrl(tickUrl);
if (!/^\S+\s+\S+\s+\S+\s+\S+\s+\S+$/.test(schedule.trim())) {
  console.error("TICK_SCHEDULE must be a 5-field cron expression");
  process.exit(1);
}
const normalizedSchedule = schedule.trim();

const client = new Client({
  connectionString: databaseUrl,
  // Supabase direct database host resolves to IPv6 first; force IPv4 when needed.
  family: env.PG_FAMILY ? Number(env.PG_FAMILY) : undefined,
  connectionTimeoutMillis: 15000,
});

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function smokeTestTick() {
  const started = await client.query("select private.run_tick() as req_id");
  const reqId = started.rows[0]?.req_id;
  if (reqId === undefined || reqId === null) {
    throw new Error("could not queue a verification tick request");
  }
  const timeoutMs = Math.max(3000, Number(env.TICK_VERIFY_TIMEOUT_MS || 20000));
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const res = await client.query(
      "select status_code, timed_out, error_msg from net._http_response where id = $1 limit 1",
      [reqId],
    );
    const row = res.rows[0];
    if (row) {
      if (row.timed_out) throw new Error("verification tick timed out");
      const code = Number(row.status_code);
      if (!Number.isFinite(code) || code < 200 || code >= 300) {
        throw new Error(`verification tick returned HTTP ${String(row.status_code)}${row.error_msg ? ` (${String(row.error_msg)})` : ""}`);
      }
      return { request_id: reqId, status_code: code };
    }
    await sleep(500);
  }
  throw new Error(`verification tick did not receive a response within ${timeoutMs}ms`);
}

try {
  await client.connect();

  // Supabase fresh projects need the extension created in pg_catalog plus grants.
  await client.query("create extension if not exists pg_cron with schema pg_catalog");
  await client.query("grant usage on schema cron to postgres");
  await client.query("grant all privileges on all tables in schema cron to postgres");
  await client.query("grant all privileges on all sequences in schema cron to postgres");
  await client.query("create extension if not exists pg_net with schema extensions");
  await client.query("create schema if not exists private");
  await client.query("revoke all on schema private from public");

  // Store/rotate the cron secret in Vault. Never put it in cron.job.
  const existing = await client.query(
    "select id from vault.secrets where name = $1 order by created_at desc limit 1",
    [secretName],
  );
  if ((existing.rowCount ?? 0) > 0) {
    await client.query(
      "select vault.update_secret($1, $2, $3, $4)",
      [existing.rows[0].id, cronSecret, secretName, "Bearer token for POST /api/tick (pg_cron)"],
    );
  } else {
    await client.query(
      "select vault.create_secret($1, $2, $3)",
      [cronSecret, secretName, "Bearer token for POST /api/tick (pg_cron)"],
    );
  }

  // Security-definer function keeps the secret out of cron.job and out of client roles.
  const fnSql = `
    create or replace function private.run_tick()
    returns bigint
    language plpgsql
    security definer
    set search_path = ''
    as $$
    declare
      secret text;
      req_id bigint;
    begin
      select decrypted_secret
        into secret
        from vault.decrypted_secrets
       where name = '${secretName}'
       order by created_at desc
       limit 1;

      if secret is null or secret = '' then
        raise exception 'vault secret ${secretName} is missing';
      end if;

      select net.http_post(
        url := '${validatedTickUrl.replace(/'/g, "''")}',
        body := '{}'::jsonb,
        headers := jsonb_build_object(
          'Content-Type', 'application/json',
          'Authorization', 'Bearer ' || secret
        ),
        timeout_milliseconds := 55000
      ) into req_id;

      return req_id;
    end;
    $$;
  `;
  await client.query(fnSql);
  await client.query("revoke all on function private.run_tick() from public, anon, authenticated");
  await client.query("grant usage on schema private to postgres");
  await client.query("grant execute on function private.run_tick() to postgres");

  // Verify the URL + secret actually get a 2xx before touching the existing schedule.
  let verified = null;
  if (verifyTick) {
    verified = await smokeTestTick();
  }

  // Atomic schedule replacement: a failure rolls back to the previous job.
  await client.query("begin");
  try {
    await client.query("select cron.unschedule($1)", [jobName]);
    await client.query("select cron.schedule($1, $2, $3)", [jobName, normalizedSchedule, "select private.run_tick();"]);
    await client.query("commit");
  } catch (err) {
    try {
      await client.query("rollback");
    } catch {
      // ignore rollback errors; original error is more useful
    }
    throw err;
  }

  const job = await client.query(
    "select jobid, jobname, schedule, active from cron.job where jobname = $1",
    [jobName],
  );
  const jobRow = job.rows[0];
  if (!jobRow || !jobRow.active || String(jobRow.schedule).trim() !== normalizedSchedule) {
    throw new Error("scheduled pg_cron job did not verify after update");
  }
  console.log(JSON.stringify({ ok: true, tick_url: validatedTickUrl, schedule: normalizedSchedule, job: jobRow, verified }));
} catch (err) {
  console.error("setup-tick-cron failed:", err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
