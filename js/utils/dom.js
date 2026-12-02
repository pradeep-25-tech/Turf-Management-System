/**
 * DOM helpers: XSS sanitization, Toast notifications, Modal dialog manager, SVG QR & Pitch diagrams.
 */
(function (root) {
  'use strict';

  let lastFocusedElement = null;
  let activeModalCloseCb = null;

  function escapeHtml(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message, type) {
    if (typeof document === 'undefined') return;
    const stack = document.getElementById('toast-root');
    if (!stack) return;

    const variant = type || 'info';
    const toast = document.createElement('div');
    toast.className = `toast toast-${variant}`;
    toast.setAttribute('role', 'status');

    const iconMap = {
      success: '✓',
      error: '!',
      info: 'i',
    };

    toast.innerHTML = `
      <span class="badge badge-${variant === 'error' ? 'danger' : variant === 'success' ? 'emerald' : 'neutral'}" aria-hidden="true">${iconMap[variant] || 'i'}</span>
      <span>${escapeHtml(message)}</span>
    `;

    stack.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(8px)';
      toast.style.transition = 'opacity 180ms ease, transform 180ms ease';
      setTimeout(() => toast.remove(), 200);
    }, 3400);
  }

  function closeModal() {
    if (typeof document === 'undefined') return;
    const modalRoot = document.getElementById('modal-root');
    if (!modalRoot) return;
    const closeCb = activeModalCloseCb;
    activeModalCloseCb = null;
    modalRoot.innerHTML = '';
    document.body.style.overflow = '';
    if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
      lastFocusedElement.focus();
      lastFocusedElement = null;
    }
    if (typeof closeCb === 'function') {
      closeCb();
    }
  }

  function openModal({ title, subtitle, contentHtml, wide, compact, onMount, onClose }) {
    if (typeof document === 'undefined') return;
    const modalRoot = document.getElementById('modal-root');
    if (!modalRoot) return;

    lastFocusedElement = document.activeElement;
    activeModalCloseCb = typeof onClose === 'function' ? onClose : null;

    modalRoot.innerHTML = `
      <div class="modal-backdrop" data-modal-backdrop="true">
        <div class="modal-dialog ${wide ? 'modal-wide' : ''} ${compact ? 'modal-compact' : ''}" role="dialog" aria-modal="true" aria-labelledby="modal-title-heading">
          <div class="modal-header">
            <div>
              <h2 id="modal-title-heading" style="font-size: 1.28rem;">${escapeHtml(title)}</h2>
              ${subtitle ? `<p style="font-size:0.84rem; color:var(--text-secondary); margin-top:0.2rem;">${escapeHtml(subtitle)}</p>` : ''}
            </div>
            <button type="button" class="btn btn-ghost btn-icon" id="modal-close-btn" aria-label="Close dialog">✕</button>
          </div>
          <div class="modal-body" id="modal-body-slot">${contentHtml}</div>
        </div>
      </div>
    `;

    document.body.style.overflow = 'hidden';

    const backdrop = modalRoot.querySelector('[data-modal-backdrop="true"]');
    const closeBtn = modalRoot.querySelector('#modal-close-btn');

    closeBtn.addEventListener('click', closeModal);
    backdrop.addEventListener('click', (event) => {
      if (event.target === backdrop) {
        closeModal();
      }
    });

    if (typeof onMount === 'function') {
      onMount(modalRoot.querySelector('.modal-dialog'));
    }

    closeBtn.focus();
  }

  /**
   * Generates a real ISO/IEC 18004 QR SVG for digital check-in passes when js/utils/qr.js
   * is loaded, falling back gracefully to a deterministic matrix in isolated tests.
   */
  function renderTicketQrSvg(seedCode) {
    if (root.TurfGrid && root.TurfGrid.qr && typeof root.TurfGrid.qr.renderQrSvg === 'function') {
      return root.TurfGrid.qr.renderQrSvg(seedCode, 112);
    }
    const size = 21;
    const text = String(seedCode || 'TURFGRID');
    let hash = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
      hash ^= text.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }

    const isFinderCell = (r, c, fr, fc) => {
      const dr = r - fr;
      const dc = c - fc;
      if (dr < 0 || dr > 6 || dc < 0 || dc > 6) return false;
      if (dr === 0 || dr === 6 || dc === 0 || dc === 6) return true;
      if (dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4) return true;
      return false;
    };

    const inFinderZone = (r, c) =>
      (r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8);

    const rects = [];
    for (let r = 0; r < size; r += 1) {
      for (let c = 0; c < size; c += 1) {
        let filled = false;
        if (isFinderCell(r, c, 0, 0) || isFinderCell(r, c, 0, size - 7) || isFinderCell(r, c, size - 7, 0)) {
          filled = true;
        } else if (!inFinderZone(r, c)) {
          const mix = Math.imul(hash ^ (r * 31 + c * 17), 2654435761) >>> 0;
          filled = (mix & 3) === 0 || ((r + c) % 7 === 0 && (mix & 1) === 1);
        }
        if (filled) {
          rects.push(`<rect x="${c + 1}" y="${r + 1}" width="1" height="1" fill="#070b09" />`);
        }
      }
    }

    return `
      <svg viewBox="0 0 ${size + 2} ${size + 2}" width="104" height="104" role="img" aria-label="QR Check-in Pass for ${escapeHtml(text)}">
        <rect width="${size + 2}" height="${size + 2}" fill="#ffffff" />
        ${rects.join('')}
      </svg>
    `;
  }

  /**
   * Renders a sport-specific architectural blueprint SVG diagram for all 7 supported sports.
   */
  function renderPitchSvg(turf) {
    const sport = String(turf.sport || '').toLowerCase();
    const footerText = `${escapeHtml(turf.dimensions)} · ${escapeHtml(turf.surface)}`;

    if (sport.includes('cricket')) {
      return `
        <svg viewBox="0 0 320 185" width="100%" aria-label="Cricket Turf Blueprint">
          <rect x="8" y="8" width="304" height="162" rx="14" fill="rgba(16,185,129,0.12)" stroke="var(--accent-primary)" stroke-width="2" />
          <rect x="20" y="20" width="280" height="138" rx="8" fill="none" stroke="rgba(229,193,88,0.35)" stroke-dasharray="4 4" />
          <rect x="78" y="68" width="164" height="42" rx="3" fill="rgba(163,230,53,0.16)" stroke="var(--accent-lime)" stroke-width="1.5" />
          <line x1="94" y1="68" x2="94" y2="110" stroke="var(--text-primary)" stroke-width="1.5" />
          <line x1="226" y1="68" x2="226" y2="110" stroke="var(--text-primary)" stroke-width="1.5" />
          <circle cx="84" cy="89" r="3" fill="var(--accent-gold)" />
          <circle cx="236" cy="89" r="3" fill="var(--accent-gold)" />
          <text x="160" y="180" text-anchor="middle" fill="var(--text-secondary)" font-size="10.5" font-family="monospace">${footerText}</text>
        </svg>
      `;
    }

    if (sport.includes('badminton')) {
      return `
        <svg viewBox="0 0 320 185" width="100%" aria-label="Badminton BWF Court Blueprint">
          <rect x="22" y="16" width="276" height="146" rx="6" fill="rgba(16,185,129,0.14)" stroke="var(--accent-primary)" stroke-width="2" />
          <rect x="22" y="28" width="276" height="122" fill="none" stroke="var(--text-secondary)" stroke-width="1.2" />
          <line x1="40" y1="16" x2="40" y2="162" stroke="var(--text-secondary)" stroke-width="1.2" />
          <line x1="280" y1="16" x2="280" y2="162" stroke="var(--text-secondary)" stroke-width="1.2" />
          <line x1="122" y1="16" x2="122" y2="162" stroke="var(--text-secondary)" stroke-width="1.3" />
          <line x1="198" y1="16" x2="198" y2="162" stroke="var(--text-secondary)" stroke-width="1.3" />
          <line x1="160" y1="12" x2="160" y2="166" stroke="var(--accent-gold)" stroke-width="2.4" stroke-dasharray="4 3" />
          <line x1="22" y1="89" x2="122" y2="89" stroke="var(--text-secondary)" stroke-width="1.2" />
          <line x1="198" y1="89" x2="298" y2="89" stroke="var(--text-secondary)" stroke-width="1.2" />
          <text x="160" y="180" text-anchor="middle" fill="var(--text-secondary)" font-size="10.5" font-family="monospace">${footerText}</text>
        </svg>
      `;
    }

    if (sport.includes('tennis')) {
      return `
        <svg viewBox="0 0 320 185" width="100%" aria-label="Tennis Court Blueprint">
          <rect x="18" y="16" width="284" height="146" rx="8" fill="rgba(16,185,129,0.13)" stroke="var(--accent-primary)" stroke-width="2.2" />
          <line x1="18" y1="32" x2="302" y2="32" stroke="var(--text-secondary)" stroke-width="1.3" />
          <line x1="18" y1="146" x2="302" y2="146" stroke="var(--text-secondary)" stroke-width="1.3" />
          <line x1="88" y1="32" x2="88" y2="146" stroke="var(--text-secondary)" stroke-width="1.4" />
          <line x1="232" y1="32" x2="232" y2="146" stroke="var(--text-secondary)" stroke-width="1.4" />
          <line x1="88" y1="89" x2="232" y2="89" stroke="var(--text-secondary)" stroke-width="1.4" />
          <line x1="160" y1="12" x2="160" y2="166" stroke="var(--accent-gold)" stroke-width="2.6" stroke-dasharray="5 3" />
          <text x="160" y="180" text-anchor="middle" fill="var(--text-secondary)" font-size="10.5" font-family="monospace">${footerText}</text>
        </svg>
      `;
    }

    if (sport.includes('basketball')) {
      return `
        <svg viewBox="0 0 320 185" width="100%" aria-label="Basketball Court Blueprint">
          <rect x="18" y="16" width="284" height="146" rx="10" fill="rgba(16,185,129,0.1)" stroke="var(--accent-primary)" stroke-width="2.2" />
          <line x1="160" y1="16" x2="160" y2="162" stroke="var(--text-secondary)" stroke-width="1.4" />
          <circle cx="160" cy="89" r="22" fill="none" stroke="var(--text-secondary)" stroke-width="1.4" />
          <rect x="18" y="57" width="48" height="64" fill="rgba(229,193,88,0.14)" stroke="var(--accent-gold)" stroke-width="1.5" />
          <rect x="254" y="57" width="48" height="64" fill="rgba(229,193,88,0.14)" stroke="var(--accent-gold)" stroke-width="1.5" />
          <path d="M 18 32 A 64 64 0 0 1 18 146" fill="none" stroke="var(--accent-lime)" stroke-width="1.6" />
          <path d="M 302 32 A 64 64 0 0 0 302 146" fill="none" stroke="var(--accent-lime)" stroke-width="1.6" />
          <circle cx="28" cy="89" r="4.5" fill="var(--accent-gold)" />
          <circle cx="292" cy="89" r="4.5" fill="var(--accent-gold)" />
          <text x="160" y="180" text-anchor="middle" fill="var(--text-secondary)" font-size="10.5" font-family="monospace">${footerText}</text>
        </svg>
      `;
    }

    if (sport.includes('volleyball')) {
      return `
        <svg viewBox="0 0 320 185" width="100%" aria-label="Volleyball FIVB Court Blueprint">
          <rect x="22" y="18" width="276" height="142" rx="8" fill="rgba(16,185,129,0.12)" stroke="var(--accent-primary)" stroke-width="2.2" />
          <rect x="114" y="18" width="92" height="142" fill="rgba(229,193,88,0.1)" />
          <line x1="114" y1="18" x2="114" y2="160" stroke="var(--text-secondary)" stroke-width="1.5" stroke-dasharray="4 3" />
          <line x1="206" y1="18" x2="206" y2="160" stroke="var(--text-secondary)" stroke-width="1.5" stroke-dasharray="4 3" />
          <line x1="160" y1="12" x2="160" y2="166" stroke="var(--accent-gold)" stroke-width="3" />
          <circle cx="160" cy="12" r="3.5" fill="var(--accent-gold)" />
          <circle cx="160" cy="166" r="3.5" fill="var(--accent-gold)" />
          <text x="160" y="180" text-anchor="middle" fill="var(--text-secondary)" font-size="10.5" font-family="monospace">${footerText}</text>
        </svg>
      `;
    }

    if (sport.includes('kabaddi')) {
      return `
        <svg viewBox="0 0 320 185" width="100%" aria-label="Kabaddi AKFI Mat Blueprint">
          <rect x="24" y="16" width="272" height="146" rx="8" fill="rgba(56,189,248,0.12)" stroke="var(--accent-primary)" stroke-width="2.2" />
          <rect x="24" y="16" width="272" height="22" fill="rgba(229,193,88,0.14)" stroke="var(--text-secondary)" stroke-width="1.1" />
          <rect x="24" y="140" width="272" height="22" fill="rgba(229,193,88,0.14)" stroke="var(--text-secondary)" stroke-width="1.1" />
          <line x1="160" y1="16" x2="160" y2="162" stroke="var(--accent-gold)" stroke-width="2.4" />
          <line x1="92" y1="38" x2="92" y2="140" stroke="var(--text-primary)" stroke-width="1.5" />
          <line x1="228" y1="38" x2="228" y2="140" stroke="var(--text-primary)" stroke-width="1.5" />
          <line x1="62" y1="38" x2="62" y2="140" stroke="var(--accent-lime)" stroke-width="1.4" stroke-dasharray="4 3" />
          <line x1="258" y1="38" x2="258" y2="140" stroke="var(--accent-lime)" stroke-width="1.4" stroke-dasharray="4 3" />
          <text x="160" y="180" text-anchor="middle" fill="var(--text-secondary)" font-size="10.5" font-family="monospace">${footerText}</text>
        </svg>
      `;
    }

    return `
      <svg viewBox="0 0 320 185" width="100%" aria-label="Football Pitch Blueprint">
        <rect x="12" y="14" width="296" height="148" rx="10" fill="rgba(16,185,129,0.12)" stroke="var(--accent-primary)" stroke-width="2" />
        <line x1="160" y1="14" x2="160" y2="162" stroke="var(--text-secondary)" stroke-width="1.5" />
        <circle cx="160" cy="88" r="24" fill="none" stroke="var(--text-secondary)" stroke-width="1.5" />
        <circle cx="160" cy="88" r="3" fill="var(--accent-gold)" />
        <rect x="12" y="48" width="44" height="80" fill="none" stroke="var(--text-secondary)" stroke-width="1.5" />
        <rect x="264" y="48" width="44" height="80" fill="none" stroke="var(--text-secondary)" stroke-width="1.5" />
        <rect x="4" y="70" width="8" height="36" fill="var(--accent-gold)" opacity="0.88" />
        <rect x="308" y="70" width="8" height="36" fill="var(--accent-gold)" opacity="0.88" />
        <text x="160" y="180" text-anchor="middle" fill="var(--text-secondary)" font-size="10.5" font-family="monospace">${footerText}</text>
      </svg>
    `;
  }

  const exported = {
    escapeHtml,
    showToast,
    openModal,
    closeModal,
    renderTicketQrSvg,
    renderPitchSvg,
  };

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.dom = exported;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = exported;
  }
})(typeof window !== 'undefined' ? window : globalThis);
