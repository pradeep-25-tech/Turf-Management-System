/**
 * TurfGrid Real-Time EventSource Client (SSE)
 * Subscribes to /api/v1/events when connected to the Node 24 Cloud SQLite backend
 * so multi-tab / multi-device slot holds, bookings, matches, and waitlist alerts sync live.
 */
(function (root) {
  'use strict';

  var TurfGrid = (root.TurfGrid = root.TurfGrid || {});
  var source = null;
  var listeners = new Set();
  var reconnectTimer = null;

  function emit(eventName, payload) {
    listeners.forEach(function (fn) {
      try {
        fn(eventName, payload);
      } catch (_err) {
        // Ignore individual listener errors
      }
    });
  }

  function disconnect() {
    if (reconnectTimer) {
      root.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (source) {
      try {
        source.close();
      } catch (_err) {
        // ignore
      }
      source = null;
    }
  }

  function connect() {
    var config = TurfGrid.config;
    if (!config || config.getActiveMode() !== 'api') {
      disconnect();
      return;
    }
    if (typeof root.EventSource === 'undefined') {
      return;
    }
    if (source && source.readyState !== 2) {
      return;
    }

    var base = config.getApiBaseUrl();
    var url = base + '/api/v1/events';

    try {
      source = new root.EventSource(url);
    } catch (_err) {
      return;
    }

    ['connected', 'slots:changed', 'matches:changed', 'notifications:changed'].forEach(function (evtName) {
      source.addEventListener(evtName, function (ev) {
        var data = null;
        try {
          data = ev && ev.data ? JSON.parse(ev.data) : null;
        } catch (_err) {
          data = null;
        }
        emit(evtName, data);
      });
    });

    source.onerror = function () {
      if (config.getActiveMode() !== 'api') {
        disconnect();
      }
    };
  }

  function subscribe(fn) {
    if (typeof fn === 'function') {
      listeners.add(fn);
    }
    return function () {
      listeners.delete(fn);
    };
  }

  TurfGrid.realtime = {
    connect: connect,
    disconnect: disconnect,
    subscribe: subscribe,
    isConnected: function () {
      return Boolean(source && source.readyState === 1);
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = TurfGrid.realtime;
  }
})(typeof window !== 'undefined' ? window : globalThis);
