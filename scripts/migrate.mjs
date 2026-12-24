import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  console.error("DATABASE_URL is required");
  process.exit(1);
}

const dir = path.join(process.cwd(), "lib", "db", "migrations");
const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
const pool = new Pool({ connectionString: databaseUrl });
const advisoryLockId = 941_227;

try {
  await pool.query("select pg_advisory_lock($1)", [advisoryLockId]);
  await pool.query(`
    create table if not exists schema_migrations (
      filename text primary key,
      applied_at timestamptz not null default now()
    )
  `);

  for (const file of files) {
    const already = await pool.query("select 1 from schema_migrations where filename = $1 limit 1", [file]);
    if ((already.rowCount ?? 0) > 0) {
      console.log(`Skipping ${file} (already applied)`);
      continue;
    }
    const sql = readFileSync(path.join(dir, file), "utf8");
    console.log(`Applying ${file}...`);
    const client = await pool.connect();
    try {
      await client.query("begin");
      await client.query(sql);
      await client.query("insert into schema_migrations (filename) values ($1)", [file]);
      await client.query("commit");
    } catch (err) {
      try { await client.query("rollback"); } catch {}
      throw err;
    } finally {
      client.release();
    }
  }
  console.log("Migrations applied.");
} finally {
  try {
    await pool.query("select pg_advisory_unlock($1)", [advisoryLockId]);
  } finally {
    await pool.end();
  }
}
