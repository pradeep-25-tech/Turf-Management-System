/**
 * Bespoke Vector SVG Icon System (Zero Generic Emojis).
 */
(function (root) {
  'use strict';

  function wrapSvg(body, size, filled) {
    const px = size || 16;
    return `<svg class="tg-icon" width="${px}" height="${px}" viewBox="0 0 24 24" fill="${filled ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
  }

  const UI_PATHS = {
    crown: '<path d="M3 18h18l-1.5-10-4.5 4-3-6-3 6-4.5-4z" /><path d="M4 21h16" />',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />',
    heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />',
    sun: '<circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />',
    moon: '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />',
    ticket: '<path d="M3 9a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v1a2 2 0 0 0 0 4v1a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1a2 2 0 0 0 0-4z" /><path d="M13 7v2m0 6v2m0-5v1" />',
    chart: '<path d="M3 3v18h18" /><path d="M7 14l4-4 4 3 5-6" />',
    mapPin: '<path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" /><circle cx="12" cy="10" r="3" />',
    sparkles: '<path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z" /><path d="M19 15l.9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9z" />',
    repeat: '<polyline points="17 1 21 5 17 9" /><path d="M3 11V9a4 4 0 0 1 4-4h14" /><polyline points="7 23 3 19 7 15" /><path d="M21 13v2a4 4 0 0 1-4 4H3" />',
    users: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M23 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" />',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" /><path d="m9 12 2 2 4-4" />',
    compass: '<circle cx="12" cy="12" r="10" /><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />',
    calendar: '<rect x="3" y="4" width="18" height="18" rx="2" /><line x1="16" y1="2" x2="16" y2="6" /><line x1="8" y1="2" x2="8" y2="6" /><line x1="3" y1="10" x2="21" y2="10" />',
    clock: '<circle cx="12" cy="12" r="10" /><polyline points="12 6 12 12 16 14" />',
    check: '<polyline points="20 6 9 17 4 12" />',
    award: '<circle cx="12" cy="8" r="6" /><path d="M15.477 12.89 17 22l-5-3-5 3 1.523-9.11" />',
    user: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />',
    lock: '<rect x="3" y="11" width="18" height="11" rx="2" /><path d="M7 11V7a5 5 0 0 1 10 0v4" />',
    eye: '<path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" /><circle cx="12" cy="12" r="3" />',
    eyeOff: '<path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" /><line x1="1" y1="1" x2="23" y2="23" />',
    logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" />',
    key: '<path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4" />',
    search: '<circle cx="11" cy="11" r="8" /><line x1="21" y1="21" x2="16.65" y2="16.65" />',
    bell: '<path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.73 21a2 2 0 0 1-3.46 0" />',
    share: '<circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><line x1="8.59" y1="13.51" x2="15.42" y2="17.49" /><line x1="15.41" y1="6.51" x2="8.59" y2="10.49" />',
    camera: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" /><circle cx="12" cy="13" r="4" />',
    qrScan: '<path d="M3 7V5a2 2 0 0 1 2-2h2" /><path d="M17 3h2a2 2 0 0 1 2 2v2" /><path d="M21 17v2a2 2 0 0 1-2 2h-2" /><path d="M7 21H5a2 2 0 0 1-2-2v-2" /><rect x="7" y="7" width="4" height="4" /><rect x="13" y="7" width="4" height="4" /><rect x="7" y="13" width="4" height="4" /><path d="M13 13h4v4h-4z" />',
    flame: '<path d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z" />',
    panelLeft: '<rect x="3" y="3" width="18" height="18" rx="2" /><line x1="9" y1="3" x2="9" y2="21" />',
    wrench: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z" />',
    download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" />',
    refresh: '<polyline points="23 4 23 10 17 10" /><polyline points="1 20 1 14 7 14" /><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />',
    arrowRight: '<line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />',
    verified: '<path d="M12 2l2.4 2.4L18 4l.4 3.6L21 10l-1.4 3.4L20 17l-3.6.4L14 20l-2-1.2L10 20l-2.4-2.6L4 17l.4-3.6L3 10l2.6-2.4L6 4l3.6.4z" /><polyline points="9 12 11 14 15 10" />',
    ban: '<circle cx="12" cy="12" r="9" /><line x1="5.6" y1="5.6" x2="18.4" y2="18.4" />',
    building: '<rect x="4" y="2" width="16" height="20" rx="2" /><line x1="9" y1="22" x2="9" y2="17" /><line x1="15" y1="22" x2="15" y2="17" /><line x1="9" y1="6" x2="9.01" y2="6" /><line x1="15" y1="6" x2="15.01" y2="6" /><line x1="9" y1="10" x2="9.01" y2="10" /><line x1="15" y1="10" x2="15.01" y2="10" /><line x1="9" y1="14" x2="9.01" y2="14" /><line x1="15" y1="14" x2="15.01" y2="14" />',
  };

  function ui(name, size, filled) {
    const body = UI_PATHS[name] || UI_PATHS.sparkles;
    return wrapSvg(body, size || 16, Boolean(filled));
  }

  function getSportIcon(sport, size) {
    const s = String(sport || '').toLowerCase();
    const px = size || 16;

    if (s.includes('cricket')) {
      return wrapSvg(
        '<path d="M19 4l-7.5 7.5" /><path d="M10.5 10.5L6 15l3 3 4.5-4.5z" /><line x1="4" y1="20" x2="10" y2="20" /><circle cx="18" cy="17" r="2.2" />',
        px
      );
    }
    if (s.includes('badminton')) {
      return wrapSvg(
        '<path d="M12 18a3 3 0 0 1-3-3l2-10h2l2 10a3 3 0 0 1-3 3z" /><path d="M9.5 11h5" /><path d="M9 18h6" />',
        px
      );
    }
    if (s.includes('tennis')) {
      return wrapSvg(
        '<circle cx="12" cy="12" r="9" /><path d="M5.6 5.6a9 9 0 0 0 0 12.8" /><path d="M18.4 5.6a9 9 0 0 1 0 12.8" />',
        px
      );
    }
    if (s.includes('basketball')) {
      return wrapSvg(
        '<circle cx="12" cy="12" r="9" /><path d="M3 12h18" /><path d="M12 3v18" /><path d="M5.6 5.6c2.5 2.5 2.5 10.3 0 12.8" /><path d="M18.4 5.6c-2.5 2.5-2.5 10.3 0 12.8" />',
        px
      );
    }
    if (s.includes('volleyball')) {
      return wrapSvg(
        '<circle cx="12" cy="12" r="9" /><path d="M12 12c2.5-3 5-5.5 7-6.5" /><path d="M12 12c-3.5-1.2-6.5-1-8.5.5" /><path d="M12 12c.8 3.6.2 6.8-1.5 8.8" />',
        px
      );
    }
    if (s.includes('kabaddi')) {
      return wrapSvg(
        '<rect x="3" y="5" width="18" height="14" rx="2" /><line x1="12" y1="5" x2="12" y2="19" /><line x1="7" y1="5" x2="7" y2="19" /><line x1="17" y1="5" x2="17" y2="19" /><circle cx="12" cy="12" r="1.8" />',
        px
      );
    }
    if (s.includes('football')) {
      return wrapSvg(
        '<circle cx="12" cy="12" r="9" /><polygon points="12 7 15.5 9.6 14.2 13.8 9.8 13.8 8.5 9.6" /><path d="M12 3v4M20.5 9.5l-5 .1M17.3 19.3l-3.1-5.5M6.7 19.3l3.1-5.5M3.5 9.5l5 .1" />',
        px
      );
    }
    return wrapSvg(UI_PATHS.compass, px);
  }

  const exported = {
    ui,
    getSportIcon,
  };

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.icons = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
