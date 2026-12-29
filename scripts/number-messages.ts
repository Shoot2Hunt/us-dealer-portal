/**
 * Give contact messages their numbers (#1001 and up). Run once, before deploying the version
 * that shows them. Safe to run again: it does nothing the second time.
 *   npm run number-messages
 */
import { existsSync } from "node:fs";
import { neon } from "@neondatabase/serverless";
import { NUMBER_MESSAGES_SQL } from "../src/lib/db/number-messages";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

async function main() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is missing from .env.local");
  const sql = neon(process.env.DATABASE_URL);
  const [has] = await sql`select 1 from information_schema.columns where table_schema = 'public' and table_name = 'contact_messages' and column_name = 'number'`;
  if (has) return console.log("Messages already have numbers. Nothing to do.");
  await sql.transaction(NUMBER_MESSAGES_SQL.map((q) => sql.query(q)));
  const [r] = await sql`select count(*)::int as n, min(number) as first, max(number) as last from contact_messages`;
  console.log(r!.n ? `Numbered ${r!.n} messages: #${r!.first} to #${r!.last}.` : "Ready. The first message will be #1001.");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
