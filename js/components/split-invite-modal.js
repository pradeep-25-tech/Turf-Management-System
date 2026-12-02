/**
 * Squad Split-Pay & WhatsApp Invite Modal Component.
 * Calculates live per-player split, copies formatted invite text, opens WhatsApp Web,
 * and lets captains publish unused spots directly to the Open Matchmaking Lobby.
 */
(function (root) {
  'use strict';

  const { format, dom, icons, store } = root.TurfGrid;

  function parseBookingHours(booking) {
    const hours = Array.isArray(booking.hours) ? booking.hours : [];
    if (!hours.length) return 'Scheduled Slot';
    const first = hours[0];
    const last = hours[hours.length - 1];
    return `${format.formatHourLabel(first)} – ${format.formatHourLabel(last + 1)}`;
  }

  function copyText(text) {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      return navigator.clipboard.writeText(text).catch(() => {
        fallbackCopy(text);
      });
    }
    fallbackCopy(text);
    return Promise.resolve();
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch (_err) {
      // ignore
    }
    ta.remove();
  }

  function openSplitInviteModal({ booking, turf, existingMatch, onPublished }) {
    if (!booking) return;
    const defaultCount = Number(booking.playerCount || turf?.defaultPlayers || 10);
    let players = Math.max(2, Math.min(30, defaultCount));

    const buildShareText = (count) => {
      const share = Math.ceil(Number(booking.grandTotal || 0) / Math.max(2, count));
      const baseOrigin =
        typeof window !== 'undefined' && window.location && window.location.protocol.startsWith('http')
          ? `${window.location.origin}${window.location.pathname}`
          : 'https://turfgrid.app/';
      const matchLink = existingMatch
        ? `${baseOrigin}#/matches`
        : `${baseOrigin}#/turf/${booking.turfId}`;

      return {
        perPlayer: share,
        whatsappUrl:
          'https://wa.me/?text=' +
          encodeURIComponent(
            `Match Locked on TurfGrid!\n` +
              `Arena: ${booking.turfName} (${booking.sport})\n` +
              `Date: ${format.formatDateShort(booking.date)} · ${parseBookingHours(booking)}\n` +
              `Split Share: ${format.formatINR(share)} / player (${count} players)\n` +
              `Booking Ref: ${booking.id}\n` +
              `View Details: ${matchLink}`
          ),
        plainText:
          `TurfGrid Match Invite — ${booking.turfName} (${booking.sport})\n` +
          `When: ${format.formatDateShort(booking.date)} · ${parseBookingHours(booking)}\n` +
          `Booking ID: ${booking.id} | Gate PIN: ${booking.checkInPin}\n` +
          `Split Cost: ${format.formatINR(share)} per player (${count} players · Total ${format.formatINR(booking.grandTotal)})\n` +
          `Venue Link: ${matchLink}`,
      };
    };

    const initial = buildShareText(players);

    const html = `
      <div class="split-invite-box">
        <p class="auth-subtitle" style="margin-bottom:0.85rem;">
          Share match coordinates and exact UPI / split share with your squad.
        </p>

        <div class="summary-breakdown" style="margin-bottom:0.9rem;">
          <div class="summary-row"><span>Arena</span><strong>${dom.escapeHtml(booking.turfName)}</strong></div>
          <div class="summary-row"><span>Kickoff</span><span>${dom.escapeHtml(format.formatDateShort(booking.date))} · ${dom.escapeHtml(parseBookingHours(booking))}</span></div>
          <div class="summary-row"><span>Total Booking</span><strong>${format.formatINR(booking.grandTotal)}</strong></div>
          <div class="summary-row">
            <span>Squad Headcount</span>
            <span class="split-stepper">
              <button type="button" class="btn btn-secondary btn-xs" id="split-dec-btn">-</button>
              <strong id="split-count-val">${players} players</strong>
              <button type="button" class="btn btn-secondary btn-xs" id="split-inc-btn">+</button>
            </span>
          </div>
          <div class="summary-row is-total">
            <span>Per-Player Split</span>
            <span id="split-share-val" style="color:var(--accent-emerald);">${format.formatINR(initial.perPlayer)}</span>
          </div>
        </div>

        <label class="field-label" for="split-preview-text">Squad Message Preview</label>
        <textarea class="input" id="split-preview-text" rows="4" readonly style="resize:none; font-size:0.8rem; line-height:1.45; margin-bottom:0.85rem;">${dom.escapeHtml(initial.plainText)}</textarea>

        <div class="modal-actions-row" style="margin-bottom:0.75rem;">
          <button type="button" class="btn btn-secondary" id="copy-split-btn">
            ${icons.ui('share', 14)} Copy Invite
          </button>
          <a class="btn btn-primary" id="wa-split-link" href="${dom.escapeHtml(initial.whatsappUrl)}" target="_blank" rel="noopener noreferrer">
            WhatsApp Squad
          </a>
        </div>

        ${
          !existingMatch && booking.status === 'confirmed'
            ? `
          <div class="surface-divider" style="margin:0.85rem 0; border-top:1px solid var(--border-subtle); padding-top:0.85rem;">
            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; margin-bottom:0.5rem;">
              <strong style="font-size:0.84rem;">Short on players?</strong>
              <span class="badge badge-lime">Open Lobby</span>
            </div>
            <div class="two-col-grid" style="margin-bottom:0.65rem;">
              <div>
                <label class="field-label" for="lobby-open-spots">Open Spots</label>
                <input class="input" id="lobby-open-spots" type="number" min="1" max="${Math.max(1, players - 1)}" value="${Math.min(4, Math.max(1, Math.floor(players / 2)))}" />
              </div>
              <div>
                <label class="field-label" for="lobby-skill-select">Skill Level</label>
                <select class="select" id="lobby-skill-select">
                  <option value="All Levels">All Levels</option>
                  <option value="Casual">Casual</option>
                  <option value="Intermediate" selected>Intermediate</option>
                  <option value="Competitive">Competitive</option>
                </select>
              </div>
            </div>
            <button type="button" class="btn btn-secondary btn-block" id="publish-lobby-btn">
              ${icons.ui('users', 14)} Publish Open Match to Lobby
            </button>
          </div>
        `
            : existingMatch
              ? `<div class="badge badge-emerald" style="width:100%; justify-content:center; padding:0.5rem;">Listed on Open Matchmaking Lobby (${existingMatch.spotsFilled}/${existingMatch.totalSpots} spots filled)</div>`
              : ''
        }
      </div>
    `;

    dom.openModal({
      title: 'Split-Pay & Squad Invite',
      subtitle: 'Copy your squad pass split or publish remaining seats to the lobby.',
      compact: true,
      contentHtml: html,
      onMount: (dialog) => {
        const countEl = dialog.querySelector('#split-count-val');
        const shareEl = dialog.querySelector('#split-share-val');
        const previewEl = dialog.querySelector('#split-preview-text');
        const waLink = dialog.querySelector('#wa-split-link');

        function syncCount() {
          const next = buildShareText(players);
          if (countEl) countEl.textContent = `${players} players`;
          if (shareEl) shareEl.textContent = format.formatINR(next.perPlayer);
          if (previewEl) previewEl.value = next.plainText;
          if (waLink) waLink.setAttribute('href', next.whatsappUrl);
        }

        dialog.querySelector('#split-dec-btn')?.addEventListener('click', () => {
          if (players > 2) {
            players -= 1;
            syncCount();
          }
        });
        dialog.querySelector('#split-inc-btn')?.addEventListener('click', () => {
          if (players < 30) {
            players += 1;
            syncCount();
          }
        });

        dialog.querySelector('#copy-split-btn')?.addEventListener('click', async () => {
          await copyText(previewEl ? previewEl.value : initial.plainText);
          dom.showToast('Squad split invite copied to clipboard.', 'success');
        });

        dialog.querySelector('#publish-lobby-btn')?.addEventListener('click', async () => {
          const openSpots = Number(dialog.querySelector('#lobby-open-spots')?.value || 2);
          const skillLevel = dialog.querySelector('#lobby-skill-select')?.value || 'Intermediate';
          const { MatchmakingService } = root.TurfGrid.api;
          if (!MatchmakingService) return;
          try {
            const totalSpots = Math.max(2, players);
            const spotsFilled = Math.max(1, totalSpots - Math.max(1, Math.min(totalSpots - 1, openSpots)));
            await MatchmakingService.createOpenMatch(
              {
                bookingId: booking.id,
                totalSpots,
                spotsFilled,
                skillLevel,
                notes: `${booking.turfName} pickup squad — bring turf shoes!`,
              },
              store.getState().currentUser
            );
            dom.showToast('Match published to the Open Matchmaking Lobby!', 'success');
            store.bumpRevision();
            dom.closeModal();
            if (typeof onPublished === 'function') onPublished();
          } catch (err) {
            dom.showToast(err.message, 'error');
          }
        });
      },
    });
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.components = root.TurfGrid.components || {};
  root.TurfGrid.components.splitInviteModal = { openSplitInviteModal };
})(window);
