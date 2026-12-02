/**
 * Reactive Lightweight Pub/Sub Application Store (With Authenticated User Session).
 */
(function (root) {
  'use strict';

  const format = root.TurfGrid && root.TurfGrid.format
    ? root.TurfGrid.format
    : require('../utils/format.js');

  const THEME_STORAGE_KEY = 'turfgrid_v1_theme';
  const VIP_STORAGE_KEY = 'turfgrid_v1_vip';

  function loadInitialTheme() {
    if (typeof window !== 'undefined' && window.localStorage) {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    }
    return 'dark';
  }

  function loadInitialVip() {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(VIP_STORAGE_KEY) === 'true';
    }
    return false;
  }

  const state = {
    theme: loadInitialTheme(),
    vipMember: loadInitialVip(),
    currentUser: null,
    route: { name: 'explore', params: {}, query: {} },
    selectedDate: format.getTodayIso(),
    filters: {
      search: '',
      sport: 'All',
      city: 'All',
      sortBy: 'recommended',
    },
    compareIds: [],
    revision: 0,
  };

  const listeners = new Set();

  function applyThemeToDom(theme) {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(THEME_STORAGE_KEY, theme);
    }
  }

  applyThemeToDom(state.theme);

  function getState() {
    return state;
  }

  function subscribe(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  function notify(reason) {
    listeners.forEach((fn) => fn(state, reason));
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    applyThemeToDom(state.theme);
    notify('theme');
  }

  function setVipMember(flag) {
    state.vipMember = Boolean(flag);
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(VIP_STORAGE_KEY, String(state.vipMember));
    }
    notify('vip');
  }

  function toggleVipMember() {
    setVipMember(!state.vipMember);
  }

  function setCurrentUser(user) {
    state.currentUser = user || null;
    if (user) {
      state.vipMember = Boolean(user.vipMember);
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(VIP_STORAGE_KEY, String(state.vipMember));
      }
    }
    notify('auth');
  }

  function setRoute(route) {
    state.route = route;
    notify('route');
  }

  function setSelectedDate(isoDate) {
    state.selectedDate = isoDate;
    notify('date');
  }

  function updateFilters(patch) {
    state.filters = Object.assign({}, state.filters, patch);
    notify('filters');
  }

  function resetFilters() {
    state.filters = {
      search: '',
      sport: 'All',
      city: 'All',
      sortBy: 'recommended',
    };
    notify('filters');
  }

  function toggleCompare(turfId) {
    const idx = state.compareIds.indexOf(turfId);
    if (idx >= 0) {
      state.compareIds.splice(idx, 1);
      notify('compare');
      return { added: false, limitReached: false };
    }
    if (state.compareIds.length >= 3) {
      return { added: false, limitReached: true };
    }
    state.compareIds.push(turfId);
    notify('compare');
    return { added: true, limitReached: false };
  }

  function clearCompare() {
    state.compareIds = [];
    notify('compare');
  }

  function bumpRevision() {
    state.revision += 1;
    notify('data');
  }

  const exported = {
    getState,
    subscribe,
    toggleTheme,
    setVipMember,
    toggleVipMember,
    setCurrentUser,
    setRoute,
    setSelectedDate,
    updateFilters,
    resetFilters,
    toggleCompare,
    clearCompare,
    bumpRevision,
  };

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.store = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
