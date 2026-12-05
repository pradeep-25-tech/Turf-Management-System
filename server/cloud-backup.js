/**
 * Optional Zero-Dependency Cloud SQLite Snapshot Backup & Public Object Media Storage.
 * Uses Supabase Storage REST API via Node 24 built-in fetch when
 * SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ensuredMediaBuckets = new Set();
const failedRestoreGuards = new Map();

function normalizeGuardPath(dbPath) {
  if (!dbPath || dbPath === ':memory:') return '';
  return path.resolve(String(dbPath));
}

function getRestoreGuard(dbPath) {
  const key = normalizeGuardPath(dbPath);
  return key ? failedRestoreGuards.get(key) || null : null;
}

function isOverwriteProtected(dbPath) {
  return Boolean(getRestoreGuard(dbPath));
}

function clearRestoreGuard(dbPath) {
  const key = normalizeGuardPath(dbPath);
  if (key) failedRestoreGuards.delete(key);
}

function isMissingSnapshotResponse(res, bodyText) {
  if (!res) return false;
  if (res.status === 404) return true;
  if (res.status === 400) {
    return /not_found|object not found|bucket not found|"statuscode":\s*"?404/i.test(String(bodyText || ''));
  }
  return false;
}

function getCloudBackupConfig() {
  const url = String(process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = String(process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = String(process.env.SUPABASE_BACKUP_BUCKET || 'turfgrid-db').trim();
  const mediaBucket = String(process.env.SUPABASE_MEDIA_BUCKET || 'turfgrid-media').trim();
  const objectName = String(process.env.SUPABASE_BACKUP_OBJECT || 'turfgrid.db').trim();
  return {
    enabled: Boolean(url && serviceKey),
    url,
    serviceKey,
    bucket,
    mediaBucket,
    objectName,
  };
}

async function ensureBucketExists(cfg, bucketName, options) {
  const opts = options || {};
  const targetBucket = bucketName || cfg.bucket;
  const fetchFn = opts.fetchFn || fetch;
  const res = await fetchFn(`${cfg.url}/storage/v1/bucket`, {
    method: 'POST',
    headers: {
      apikey: cfg.serviceKey,
      Authorization: `Bearer ${cfg.serviceKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ id: targetBucket, name: targetBucket, public: Boolean(opts.isPublic) }),
  });
  // 200 created or 409 already exists are both valid
  return res.ok || res.status === 409;
}

async function uploadMediaObject({ mediaId, mimeType, buffer, fetchFn }) {
  const cfg = getCloudBackupConfig();
  if (!cfg.enabled) return null;

  const activeFetch = fetchFn || fetch;
  const cacheKey = `${cfg.url}|${cfg.mediaBucket}`;
  if (!ensuredMediaBuckets.has(cacheKey)) {
    const okBucket = await ensureBucketExists(cfg, cfg.mediaBucket, { isPublic: true, fetchFn: activeFetch });
    if (okBucket) ensuredMediaBuckets.add(cacheKey);
  }

  const cleanId = encodeURIComponent(String(mediaId));
  const uploadEndpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.mediaBucket)}/${cleanId}`;
  const doUpload = () =>
    activeFetch(uploadEndpoint, {
      method: 'POST',
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
        'Content-Type': mimeType || 'application/octet-stream',
        'x-upsert': 'true',
      },
      body: buffer,
    });

  let res = await doUpload();
  if (res.status === 404) {
    ensuredMediaBuckets.delete(cacheKey);
    await ensureBucketExists(cfg, cfg.mediaBucket, { isPublic: true, fetchFn: activeFetch });
    res = await doUpload();
  }
  if (!res.ok) {
    throw new Error(`Cloud media storage upload failed (${res.status}).`);
  }

  return {
    storage: 'supabase',
    bucket: cfg.mediaBucket,
    url: `${cfg.url}/storage/v1/object/public/${encodeURIComponent(cfg.mediaBucket)}/${cleanId}`,
  };
}

async function restoreDatabaseIfAvailable(dbPath, options) {
  const opts = options || {};
  const cfg = getCloudBackupConfig();
  if (!cfg.enabled || !dbPath || dbPath === ':memory:') {
    return { restored: false, overwriteBlocked: false, reason: 'disabled' };
  }
  const normPath = normalizeGuardPath(dbPath);
  if (fs.existsSync(normPath)) {
    failedRestoreGuards.delete(normPath);
    return { restored: false, overwriteBlocked: false, reason: 'local_exists' };
  }

  const activeFetch = opts.fetchFn || fetch;
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 10000;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  if (timer && typeof timer.unref === 'function') timer.unref();

  try {
    const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodeURIComponent(cfg.objectName)}`;
    const res = await activeFetch(endpoint, {
      method: 'GET',
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
      },
      signal: ctrl ? ctrl.signal : undefined,
    });

    if (!res.ok) {
      let errText = '';
      if (res.status === 400 && typeof res.text === 'function') {
        try {
          errText = await res.text();
        } catch (_err) {
          errText = '';
        }
      }
      if (isMissingSnapshotResponse(res, errText)) {
        failedRestoreGuards.delete(normPath);
        console.info(`[CloudBackup] No prior remote snapshot (${cfg.bucket}/${cfg.objectName}); initial backup upload allowed.`);
        return { restored: false, overwriteBlocked: false, status: res.status, reason: 'not_found' };
      }
      const reason = `upstream_http_${res.status}`;
      failedRestoreGuards.set(normPath, {
        reason,
        status: res.status,
        at: new Date().toISOString(),
      });
      console.error(
        `[CloudBackup] Restore failed (HTTP ${res.status}). Overwrite protection ACTIVE — blocking backup uploads to protect remote ${cfg.objectName}.`
      );
      return { restored: false, overwriteBlocked: true, status: res.status, reason };
    }

    const arrBuf = await res.arrayBuffer();
    if (!arrBuf || arrBuf.byteLength < 1024) {
      failedRestoreGuards.set(normPath, {
        reason: 'corrupt_snapshot',
        status: res.status,
        at: new Date().toISOString(),
      });
      console.error(
        `[CloudBackup] Restore returned invalid snapshot (${arrBuf ? arrBuf.byteLength : 0} bytes). Overwrite protection ACTIVE — blocking backup uploads.`
      );
      return { restored: false, overwriteBlocked: true, status: res.status, reason: 'corrupt_snapshot' };
    }

    fs.mkdirSync(path.dirname(normPath), { recursive: true });
    fs.writeFileSync(normPath, Buffer.from(arrBuf));
    failedRestoreGuards.delete(normPath);
    console.info(`[CloudBackup] Restored SQLite snapshot (${arrBuf.byteLength} bytes) from ${cfg.bucket}/${cfg.objectName}.`);
    return { restored: true, overwriteBlocked: false, status: res.status, reason: 'restored', bytes: arrBuf.byteLength };
  } catch (err) {
    const isTimeout = Boolean(err && err.name === 'AbortError');
    const reason = isTimeout ? 'timeout' : 'network_error';
    failedRestoreGuards.set(normPath, {
      reason,
      message: err ? err.message : 'Restore failed',
      at: new Date().toISOString(),
    });
    console.error(
      `[CloudBackup] Restore error (${err ? err.message : reason}). Overwrite protection ACTIVE — blocking backup uploads to protect remote ${cfg.objectName}.`
    );
    return { restored: false, overwriteBlocked: true, reason, error: err ? err.message : reason };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function pingSupabaseKeepAlive(options) {
  const opts = options || {};
  const cfg = getCloudBackupConfig();
  if (!cfg.enabled) {
    return {
      configured: false,
      ok: false,
      skipped: true,
      status: 0,
      message: 'Supabase credentials not configured; local SQLite mode active.',
    };
  }

  const activeFetch = opts.fetchFn || fetch;
  const timeoutMs = Number(opts.timeoutMs) > 0 ? Number(opts.timeoutMs) : 8000;
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
  if (timer && typeof timer.unref === 'function') timer.unref();

  try {
    const res = await activeFetch(`${cfg.url}/rest/v1/`, {
      method: 'GET',
      headers: {
        apikey: cfg.serviceKey,
        Authorization: `Bearer ${cfg.serviceKey}`,
        Accept: 'application/openapi+json',
      },
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        skipped: false,
        status: res.status,
        error: `Supabase PostgREST keepalive returned HTTP ${res.status}.`,
      };
    }
    return {
      configured: true,
      ok: true,
      skipped: false,
      status: res.status,
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      skipped: false,
      status: err && err.name === 'AbortError' ? 504 : 503,
      error: err && err.message ? err.message : 'Supabase PostgREST keepalive failed.',
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function createBackupScheduler(turfDb, options) {
  const opts = options || {};
  const cfg = getCloudBackupConfig();
  const activeFetch = opts.fetchFn || fetch;
  let timer = null;
  let running = false;
  let pending = false;

  async function uploadSnapshotNow() {
    if (!cfg.enabled || !turfDb || turfDb.dbPath === ':memory:') return false;
    const guard = getRestoreGuard(turfDb.dbPath);
    if (guard) {
      console.warn(`[CloudBackup] Upload skipped: overwrite protection active after failed restore (${guard.reason}).`);
      return false;
    }
    if (running) {
      pending = true;
      return false;
    }
    running = true;
    const tmpPath = `${turfDb.dbPath}.snapshot.tmp`;
    try {
      await ensureBucketExists(cfg, cfg.bucket, { isPublic: false, fetchFn: activeFetch });
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      const safeSqlPath = tmpPath.replace(/'/g, "''");
      turfDb.db.exec(`VACUUM INTO '${safeSqlPath}';`);
      const bytes = fs.readFileSync(tmpPath);
      const endpoint = `${cfg.url}/storage/v1/object/${encodeURIComponent(cfg.bucket)}/${encodeURIComponent(cfg.objectName)}`;
      const res = await activeFetch(endpoint, {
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
    if (!cfg.enabled || !turfDb || turfDb.dbPath === ':memory:' || isOverwriteProtected(turfDb.dbPath)) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      uploadSnapshotNow();
    }, delayMs);
    if (timer && typeof timer.unref === 'function') timer.unref();
  }

  return {
    enabled: cfg.enabled,
    get overwriteProtected() {
      return isOverwriteProtected(turfDb && turfDb.dbPath);
    },
    getRestoreGuard: () => getRestoreGuard(turfDb && turfDb.dbPath),
    scheduleBackup,
    uploadSnapshotNow,
  };
}

module.exports = {
  getCloudBackupConfig,
  ensureBucketExists,
  uploadMediaObject,
  restoreDatabaseIfAvailable,
  pingSupabaseKeepAlive,
  isOverwriteProtected,
  getRestoreGuard,
  clearRestoreGuard,
  createBackupScheduler,
};
