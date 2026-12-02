/**
 * TurfGrid Environment & Backend Mode Configuration
 * Supports three execution modes transparently:
 *  - 'api':      Node 24 SQLite + SSE backend (/api/v1/*)
 *  - 'supabase': Hosted Supabase PostgREST + Auth free-tier cloud
 *  - 'local':    Offline browser localStorage demo engine (works over file://)
 */
(function (root) {
  'use strict';

  var TurfGrid = (root.TurfGrid = root.TurfGrid || {});

  var DEFAULT_CONFIG = {
    // 'auto' | 'api' | 'supabase' | 'local'
    mode: 'auto',
    // Leave empty to use same origin when served by server/server.js
    apiBaseUrl: '',
    // Optional: paste your Supabase Project URL and public anon key for static cloud hosting
    supabaseUrl: '',
    supabaseAnonKey: '',
    // Optional public Razorpay Key ID (actual secret stays strictly on backend / Edge Function)
    razorpayKeyId: ''
  };

  var userOverrides =
    typeof root.TURFGRID_CONFIG === 'object' && root.TURFGRID_CONFIG !== null
      ? root.TURFGRID_CONFIG
      : {};

  var runtimeConfig = Object.assign({}, DEFAULT_CONFIG, userOverrides);
  root.TURFGRID_CONFIG = runtimeConfig;

  function resolveInitialMode() {
    var mode = String(runtimeConfig.mode || 'auto').toLowerCase();
    if (mode === 'api' || mode === 'supabase' || mode === 'local') {
      return mode;
    }
    if (runtimeConfig.supabaseUrl && runtimeConfig.supabaseAnonKey) {
      return 'supabase';
    }
    if (
      typeof root.location === 'object' &&
      root.location &&
      (root.location.protocol === 'http:' || root.location.protocol === 'https:')
    ) {
      return 'api';
    }
    return 'local';
  }

  var activeMode = resolveInitialMode();

  TurfGrid.config = {
    get: function () {
      return runtimeConfig;
    },
    getApiBaseUrl: function () {
      var base = String(runtimeConfig.apiBaseUrl || '').trim();
      return base.replace(/\/+$/, '');
    },
    resolveInitialMode: resolveInitialMode,
    getActiveMode: function () {
      return activeMode;
    },
    setActiveMode: function (nextMode) {
      if (nextMode === 'api' || nextMode === 'supabase' || nextMode === 'local') {
        activeMode = nextMode;
      }
      return activeMode;
    },
    getModeLabel: function (modeOverride) {
      var m = modeOverride || activeMode;
      if (m === 'api') return 'Cloud SQLite Live';
      if (m === 'supabase') return 'Supabase Cloud';
      return 'Offline Local Mode';
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TurfGrid.config;
  }
})(typeof window !== 'undefined' ? window : globalThis);
