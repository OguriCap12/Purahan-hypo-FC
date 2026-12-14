// Runs on every Vercel deploy (the build step): applies db/*.sql in order.
// Every SQL file is written to be safe to run again. If a file fails, the build fails and the
// live site stays on the previous working version.
import fs from 'node:fs';
import pg from 'pg';

const strip = u => { try { const x = new URL(u); x.searchParams.delete('sslmode'); x.searchParams.delete('supa'); return x.toString(); } catch { return u; } };
const urls = [process.env.POSTGRES_URL_NON_POOLING, process.env.POSTGRES_URL].filter(Boolean);
if (!urls.length) { console.log('migrate: no database settings in this environment, skipping'); process.exit(0); }

const files = fs.readdirSync('db').filter(f => /^\d+_.*\.sql$/.test(f)).sort();
let client, lastErr;
for (const u of urls) {
  try {
    client = new pg.Client({ connectionString: strip(u), ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 15000 });
    await client.connect();
    console.log('migrate: connected via', u === process.env.POSTGRES_URL ? 'pooler' : 'direct connection');
    break;
  } catch (e) { lastErr = e; client = null; console.log('migrate: connection attempt failed:', e.code || e.message); }
}
if (!client) { console.error('migrate: could not reach the database', lastErr && lastErr.message); process.exit(1); }
try {
  for (const f of files) {
    const sql = fs.readFileSync('db/' + f, 'utf8');
    await client.query('begin');
    await client.query(sql);
    await client.query('commit');
    console.log('migrate: applied', f);
  }
} catch (e) {
  await client.query('rollback').catch(() => {});
  console.error('migrate: failed:', e.message);
  process.exit(1);
} finally { await client.end().catch(() => {}); }
