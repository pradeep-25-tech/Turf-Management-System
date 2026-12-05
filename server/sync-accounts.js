/**
 * Standalone CLI tool to sync account credentials from demo-accounts.local.json
 * (or demo-accounts.example.json) into the live SQLite database without erasing bookings/arenas.
 * Usage: npm run sync-accounts
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { TurfDb } = require('./db.js');
const { seedDatabaseIfEmpty, syncStarterAccounts } = require('./seed.js');

const envPath = path.resolve(__dirname, '..', '.env');
if (typeof process.loadEnvFile === 'function' && fs.existsSync(envPath)) {
  try {
    process.loadEnvFile(envPath);
  } catch (_err) {
    // ignore malformed optional .env line
  }
}

const resolvedDbPath = process.env.DB_PATH || path.join(__dirname, 'turfgrid.db');
const turfDb = new TurfDb(resolvedDbPath);

try {
  seedDatabaseIfEmpty(turfDb);
  const res = syncStarterAccounts(turfDb, { force: true });
  console.log(`Synced ${res.syncedCount} account(s) from ${res.sourceLabel} into ${resolvedDbPath}:`);
  for (const row of res.summary) {
    console.log(` - [${row.role}] ${row.id} -> ${row.email} (${row.name})`);
  }
} finally {
  try {
    turfDb.db.close();
  } catch (_err) {
    // ignore
  }
}
