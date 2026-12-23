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

try {
  for (const file of files) {
    const sql = readFileSync(path.join(dir, file), "utf8");
    console.log(`Applying ${file}...`);
    await pool.query(sql);
  }
  console.log("Migrations applied.");
} finally {
  await pool.end();
}
