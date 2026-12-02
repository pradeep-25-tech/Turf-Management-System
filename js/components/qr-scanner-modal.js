/**
 * Owner Live Camera QR Gate Scanner & Instant Check-In Component.
 * Uses getUserMedia + BarcodeDetector when available, with manual QR payload & Booking PIN fallback.
 */
(function (root) {
  'use strict';

  const { format, dom, icons, store } = root.TurfGrid;

  function parseQrPayload(rawValue) {
    const raw = String(rawValue || '').trim();
    if (!raw) return null;
    if (raw.startsWith('TURFGRID|')) {
      const parts = raw.split('|');
      return {
        bookingId: String(parts[1] || '').trim(),
        pin: String(parts[2] || '').trim(),
      };
    }
    return { bookingId: raw, pin: '' };
  }

  function openQrScannerModal({ onVerified } = {}) {
    let mediaStream = null;
    let scanTimer = null;
    let detector = null;
    let processing = false;

    function stopCamera() {
      if (scanTimer) {
        clearInterval(scanTimer);
        scanTimer = null;
      }
      if (mediaStream) {
        mediaStream.getTracks().forEach((track) => {
          try {
            track.stop();
          } catch (_err) {
            // ignore
          }
        });
        mediaStream = null;
      }
    }

    const bodyHtml = `
      <div class="qr-scanner-shell">
        <div class="qr-video-frame">
          <video id="qr-camera-video" playsinline muted style="display:none; width:100%; height:100%; object-fit:cover; border-radius:10px;"></video>
          <div id="qr-camera-placeholder" class="qr-camera-placeholder">
            <div style="color:var(--accent-emerald);">${icons.ui('qrScan', 36)}</div>
            <strong>Gate QR Verification Ready</strong>
            <span style="font-size:0.78rem; color:var(--text-secondary);">
              Point camera at a player's Digital Pass QR (` + '`TURFGRID|<BookingID>|<PIN>`' + `) or verify manually below.
            </span>
          </div>
          <div class="qr-reticle" aria-hidden="true"></div>
        </div>

        <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; margin:0.75rem 0;">
          <button type="button" class="btn btn-primary btn-sm" id="start-qr-cam-btn">
            ${icons.ui('camera', 14)} Start Camera Scan
          </button>
          <span id="qr-cam-status" class="badge badge-neutral">Standby</span>
        </div>

        <div id="qr-verify-result" style="display:none; margin-bottom:0.85rem;"></div>

        <form id="manual-qr-verify-form" class="qr-manual-form">
          <label class="field-label" for="qr-raw-input">Paste Scanned QR Payload or Booking ID</label>
          <input class="input" id="qr-raw-input" type="text" placeholder="e.g. TURFGRID|TG-2026-4108|4819 or TG-2026-4108" required />

          <div style="margin-top:0.65rem;">
            <label class="field-label" for="qr-pin-input">Gate Check-In PIN (optional if encoded in QR payload)</label>
            <input class="input" id="qr-pin-input" type="text" inputmode="numeric" maxlength="6" placeholder="4-digit PIN e.g. 4819" />
          </div>

          <button type="submit" class="btn btn-secondary btn-block" style="margin-top:0.75rem;">
            ${icons.ui('check', 14)} Verify & Check In Player
          </button>
        </form>
      </div>
    `;

    dom.openModal({
      title: 'Gate QR Scanner & Check-In',
      subtitle: 'Use camera detection or paste the TURFGRID QR string / PIN.',
      compact: true,
      contentHtml: bodyHtml,
      onClose: stopCamera,
      onMount: (dialog) => {
        const videoEl = dialog.querySelector('#qr-camera-video');
        const placeholderEl = dialog.querySelector('#qr-camera-placeholder');
        const statusEl = dialog.querySelector('#qr-cam-status');
        const resultEl = dialog.querySelector('#qr-verify-result');
        const startBtn = dialog.querySelector('#start-qr-cam-btn');
        const rawInput = dialog.querySelector('#qr-raw-input');
        const pinInput = dialog.querySelector('#qr-pin-input');
        const form = dialog.querySelector('#manual-qr-verify-form');

        async function runVerification(bookingId, pin) {
          if (processing) return;
          processing = true;
          try {
            const { AdminService } = root.TurfGrid.api;
            const currentUser = store.getState().currentUser;
            const checked = await AdminService.checkInBooking(bookingId, pin, currentUser);
            stopCamera();
            if (statusEl) {
              statusEl.className = 'badge badge-emerald';
              statusEl.textContent = 'Checked In';
            }
            if (resultEl) {
              resultEl.style.display = 'block';
              resultEl.innerHTML = `
                <div class="qr-verified-card">
                  <div style="display:flex; justify-content:space-between; align-items:center;">
                    <span class="badge badge-emerald">${icons.ui('check', 13)} ENTRY VERIFIED</span>
                    <span class="mono-code">${dom.escapeHtml(checked.id)}</span>
                  </div>
                  <strong style="display:block; margin-top:0.45rem;">${dom.escapeHtml(checked.turfName)}</strong>
                  <div style="font-size:0.82rem; color:var(--text-secondary);">
                    ${dom.escapeHtml(checked.playerName)} · ${dom.escapeHtml(format.formatDateShort(checked.date))} ·
                    ${dom.escapeHtml(Array.isArray(checked.hours) ? checked.hours.map(format.formatHourLabel).join(', ') : '')}
                  </div>
                  ${
                    Number(checked.balanceAtVenue) > 0
                      ? `<div class="badge badge-amber" style="margin-top:0.45rem;">Collect Venue Balance: ${format.formatINR(checked.balanceAtVenue)}</div>`
                      : `<div class="badge badge-neutral" style="margin-top:0.45rem;">100% Paid Online</div>`
                  }
                </div>
              `;
            }
            dom.showToast(`Gate pass ${checked.id} verified and checked in.`, 'success');
            store.bumpRevision();
            if (typeof onVerified === 'function') onVerified(checked);
          } catch (err) {
            if (resultEl) {
              resultEl.style.display = 'block';
              resultEl.innerHTML = `<div class="form-error-banner">${dom.escapeHtml(err.message)}</div>`;
            }
            dom.showToast(err.message, 'error');
          } finally {
            processing = false;
          }
        }

        if (startBtn) {
          startBtn.addEventListener('click', async () => {
            if (mediaStream) {
              stopCamera();
              if (videoEl) videoEl.style.display = 'none';
              if (placeholderEl) placeholderEl.style.display = 'flex';
              startBtn.innerHTML = `${icons.ui('camera', 14)} Start Camera Scan`;
              if (statusEl) {
                statusEl.className = 'badge badge-neutral';
                statusEl.textContent = 'Stopped';
              }
              return;
            }

            if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
              dom.showToast('Camera API unavailable here. Use manual QR / PIN verification below.', 'warning');
              return;
            }

            try {
              mediaStream = await navigator.mediaDevices.getUserMedia({
                video: { facingMode: 'environment' },
                audio: false,
              });
              if (videoEl) {
                videoEl.srcObject = mediaStream;
                videoEl.style.display = 'block';
                await videoEl.play();
              }
              if (placeholderEl) placeholderEl.style.display = 'none';
              startBtn.textContent = 'Stop Camera';

              if (typeof window.BarcodeDetector === 'function') {
                detector = new window.BarcodeDetector({ formats: ['qr_code'] });
                if (statusEl) {
                  statusEl.className = 'badge badge-lime';
                  statusEl.textContent = 'Scanning Live QR...';
                }
                scanTimer = setInterval(async () => {
                  if (!videoEl || videoEl.readyState < 2 || processing) return;
                  try {
                    const codes = await detector.detect(videoEl);
                    if (codes && codes.length) {
                      const decoded = parseQrPayload(codes[0].rawValue);
                      if (decoded && decoded.bookingId) {
                        if (rawInput) rawInput.value = codes[0].rawValue;
                        if (pinInput && decoded.pin) pinInput.value = decoded.pin;
                        await runVerification(decoded.bookingId, decoded.pin);
                      }
                    }
                  } catch (_err) {
                    // ignore transient frame error
                  }
                }, 320);
              } else {
                if (statusEl) {
                  statusEl.className = 'badge badge-amber';
                  statusEl.textContent = 'Camera Active · BarcodeDetector N/A';
                }
                dom.showToast('Camera preview active; browser lacks BarcodeDetector so enter QR / PIN below.', 'warning');
              }
            } catch (err) {
              if (statusEl) {
                statusEl.className = 'badge badge-amber';
                statusEl.textContent = 'Camera Blocked';
              }
              dom.showToast(`Camera access denied (${err.message}). Enter PIN below.`, 'warning');
            }
          });
        }

        if (form) {
          form.addEventListener('submit', async (ev) => {
            ev.preventDefault();
            const parsed = parseQrPayload(rawInput ? rawInput.value : '');
            if (!parsed || !parsed.bookingId) {
              dom.showToast('Enter a valid QR payload or Booking ID.', 'error');
              return;
            }
            const pin = String(pinInput?.value || parsed.pin || '').trim();
            await runVerification(parsed.bookingId, pin);
          });
        }
      },
    });
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.components = root.TurfGrid.components || {};
  root.TurfGrid.components.qrScannerModal = { openQrScannerModal, parseQrPayload };
})(window);
