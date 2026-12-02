/**
 * Optional Zero-Dependency Cloud SQLite Snapshot Backup & Restore.
 * Uses Supabase Storage REST API via Node 24 built-in fetch when
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided, preventing
 * data loss on free stateless PaaS tiers (e.g. Render Free Web Service).
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

function getCloudBackupConfig() {
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = String(process.env.SUPABASE_BACKUP_BUCKET || 'turfgrid-db').trim();
  const objectName = String(process.env.SUPABASE_BACKUP_OBJECT || 'turfgrid.db').trim();
  return {
    enabled: Boolean(url && serviceKey),
    url,
    serviceKey,
    bucket,
    objectName,
  };
}

async function ensureBucketExists(cfg) {
  const res = await fetch(`${cfg.url}/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id: cfg.bucket, name: cfg.bucket, public: false }),
  });
  // 200 created or 409 already exists are both fine
  return res.ok || res.status === 409;
}

async function restoreDatabaseIfAvailable(dbPath) {
  const cfg = getCloudBackupConfig();
  if (!cfg.enabled || !dbPath || dbPath === ':memory:') return false;
  if (fs.existsSync(dbPath)) return false;

  try {
    const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${cfg.objectName}`;
    const res = await fetch(endpoint, {
      method: 'GET',
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
      },
    });
    if (!res.ok) return false;
    const arrBuf = await res.arrayBuffer();
    if (!arrBuf || arrBuf.byteLength < 1024) return false;
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    fs.writeFileSync(dbPath, Buffer.from(arrBuf));
    console.info(`[CloudBackup] Restored SQLite snapshot (${arrBuf.byteLength} bytes) from ${cfg.bucket}/${cfg.objectName}.`);
    return true;
  } catch (err) {
    console.warn(`[CloudBackup] Restore skipped: ${err.message}`);
    return false;
  }
}

function createBackupScheduler(turfDb) {
  const cfg = getCloudBackupConfig();
  let timer = null;
  let running = false;
  let pending = false;

  async function uploadSnapshotNow() {
    if (!cfg.enabled || !turfDb || turfDb.dbPath === ':memory:') return false;
    if (running) {
      pending = true;
      return false;
    }
    running = true;
    const tmpPath = `${turfDb.dbPath}.snapshot.tmp`;
    try {
      await ensureBucketExists(cfg);
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      const safeSqlPath = tmpPath.replace(/'/g, "''");
      turfDb.db.exec(`VACUUM INTO '${safeSqlPath}';`);
      const bytes = fs.readFileSync(tmpPath);
      const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${cfg.objectName}`;
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          apikey: cfg.serviceKey,
          Authorization: `Bearer ${cfg.serviceKey}`,
          'Content-Type': 'application/octet-stream',
          'x-upsert': 'true',
        },
        body: bytes,
      });
      if (!res.ok) {
        console.warn(`[CloudBackup] Upload failed (${res.status})`);
        return false;
      }
      return true;
    } catch (err) {
      console.warn(`[CloudBackup] Upload warning: ${err.message}`);
      return false;
    } finally {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch (_err) {
        // ignore cleanup failure
      }
      running = false;
      if (pending) {
        pending = false;
        scheduleBackup(500);
      }
    }
  }

  function scheduleBackup(delayMs = 2000) {
    if (!cfg.enabled || !turfDb || turfDb.dbPath === ':memory:') return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      uploadSnapshotNow();
    }, delayMs);
  }

  return {
    enabled: cfg.enabled,
    scheduleBackup,
    uploadSnapshotNow,
  };
}

module.exports = {
  getCloudBackupConfig,
  restoreDatabaseIfAvailable,
  createBackupScheduler,
};
