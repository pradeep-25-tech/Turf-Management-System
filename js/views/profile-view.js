/**
 * User Profile, TurfGrid Black Membership & Password Management View (#/profile).
 */
(function (root) {
  'use strict';

  const { dom, format, auth, api, store, seed, icons, components } = root.TurfGrid;

  async function renderProfileView(rootEl, query = {}) {
    const state = store.getState();
    const user = state.currentUser;
    if (!user) return;

    const [{ bookings }, catalog, sessions] = await Promise.all([
      api.BookingService.listBookings(user),
      api.TurfService.listTurfs({ date: format.getTodayIso() }),
      typeof auth.listSessions === 'function' ? auth.listSessions().catch(() => []) : Promise.resolve([]),
    ]);
    const savedTurfs = (catalog.turfs || []).filter((t) => t.isFavorite);
    const activeBookings = bookings.filter((b) => b.status !== 'cancelled');
    const totalSpent = activeBookings.reduce((sum, b) => sum + b.grandTotal, 0);
    const totalHours = activeBookings.reduce((sum, b) => sum + b.hours.length, 0);
    const initials = user.name
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0] || '')
      .join('')
      .toUpperCase();

    rootEl.innerHTML = `
      <div class="container page-section">
        <div class="bookings-header">
          <div>
            <h1 style="font-size:clamp(1.65rem, 3vw, 2.2rem);">Account &amp; Membership Profile</h1>
            <p style="color:var(--text-secondary); font-size:0.92rem; margin-top:0.25rem;">
              Manage personal contact info, TurfGrid Black VIP status, and password security.
            </p>
          </div>
          <button type="button" class="btn btn-danger btn-sm" id="profile-signout-btn">
            ${icons.ui('logout', 15)}
            <span>Sign Out</span>
          </button>
        </div>

        <div class="profile-grid">
          <div style="display:flex; flex-direction:column; gap:1.25rem;">
            <section class="surface-card" style="padding:1.4rem; display:flex; flex-direction:column; gap:1rem;">
              <div style="display:flex; align-items:center; gap:1rem;">
                <div class="avatar-circle ${user.vipMember ? 'is-vip' : ''}" style="width:56px; height:56px; font-size:1.15rem;">
                  ${dom.escapeHtml(initials)}
                </div>
                <div>
                  <h2 style="font-size:1.25rem;">${dom.escapeHtml(user.name)}</h2>
                  <p class="mono" style="font-size:0.82rem; color:var(--text-secondary);">${dom.escapeHtml(user.email)}</p>
                  <div style="display:flex; flex-wrap:wrap; gap:0.4rem; margin-top:0.4rem;">
                    <span class="badge ${user.role === 'admin' ? 'badge-gold' : user.role === 'owner' ? 'badge-emerald' : 'badge-neutral'}">
                      ${user.role === 'admin' ? 'Website Admin' : user.role === 'owner' ? `Turf Owner · ${dom.escapeHtml(user.verificationStatus || 'pending')}` : 'Customer Account'}
                    </span>
                    <span class="badge ${user.emailVerified === false ? 'badge-amber' : 'badge-emerald'}">
                      ${icons.ui(user.emailVerified === false ? 'lock' : 'check', 11)}
                      ${user.emailVerified === false ? 'Unverified Email' : 'Verified Email'}
                    </span>
                    ${user.authProvider === 'google' ? '<span class="badge badge-neutral">Google Account</span>' : ''}
                    ${user.vipMember ? `<span class="badge badge-gold">${icons.ui('crown', 11)} Black VIP</span>` : ''}
                  </div>
                </div>
              </div>

              ${user.role === 'owner' ? `
                <div class="surface-elevated" style="padding:0.85rem 1rem; display:flex; flex-direction:column; gap:0.3rem; font-size:0.82rem;">
                  <div style="display:flex; justify-content:space-between; align-items:center;">
                    <strong>${dom.escapeHtml(user.businessName || 'Turf Business')}</strong>
                    <span class="badge ${user.verificationStatus === 'verified' ? 'badge-emerald' : user.verificationStatus === 'rejected' ? 'badge-danger' : 'badge-amber'}">
                      ${dom.escapeHtml((user.verificationStatus || 'pending').toUpperCase())}
                    </span>
                  </div>
                  <div style="color:var(--text-secondary);">City: ${dom.escapeHtml(user.businessCity || '—')} · License: <span class="mono">${dom.escapeHtml(user.licenseNumber || 'Not listed')}</span></div>
                  ${user.verificationNote ? `<div style="color:var(--text-secondary);">Admin Note: ${dom.escapeHtml(user.verificationNote)}</div>` : ''}
                </div>
              ` : ''}

              <div style="display:grid; grid-template-columns:repeat(3, 1fr); gap:0.65rem;">
                <div class="surface-elevated" style="padding:0.75rem; text-align:center;">
                  <div class="mono" style="font-size:1.15rem; font-weight:700;">${activeBookings.length}</div>
                  <div style="font-size:0.74rem; color:var(--text-secondary);">Bookings</div>
                </div>
                <div class="surface-elevated" style="padding:0.75rem; text-align:center;">
                  <div class="mono" style="font-size:1.15rem; font-weight:700;">${totalHours}h</div>
                  <div style="font-size:0.74rem; color:var(--text-secondary);">Pitch Time</div>
                </div>
                <div class="surface-elevated" style="padding:0.75rem; text-align:center;">
                  <div class="mono" style="font-size:1.05rem; font-weight:700; color:var(--accent-primary);">${format.formatINR(totalSpent)}</div>
                  <div style="font-size:0.74rem; color:var(--text-secondary);">Total Spend</div>
                </div>
              </div>
              <a href="#/profile?section=saved" class="btn btn-secondary btn-sm" style="width:100%; justify-content:space-between;">
                <span>${icons.ui('heart', 14, savedTurfs.length > 0)} Saved Arenas</span>
                <span class="mono">${savedTurfs.length}</span>
              </a>
            </section>

            ${(user.role === 'customer' || user.role === 'player') ? `
              <section class="surface-card" style="padding:1.4rem; border-color:${user.vipMember ? 'var(--border-gold)' : 'var(--border-subtle)'};">
                <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:0.75rem;">
                  <div>
                    <span class="badge badge-gold">${icons.ui('crown', 12)} TurfGrid Black VIP</span>
                    <h3 style="font-size:1.12rem; margin-top:0.6rem;">
                      ${user.vipMember ? 'Membership Active (-12% on All Slots)' : 'Upgrade to Black VIP Membership'}
                    </h3>
                    <p style="font-size:0.84rem; color:var(--text-secondary); margin-top:0.3rem;">
                      Unlock automatic 12% slot savings across all 7 sports, priority weekly series locks, and gold pass badges.
                    </p>
                  </div>
                </div>
                  <div style="margin-top:0.85rem; font-size:0.8rem; color:var(--text-secondary);">
                    ${user.vipMember
                      ? 'Your TurfGrid Black VIP benefit is active and applies -12% automatically at checkout.'
                      : 'Eligible via TurfGrid Administration or seasonal player rewards.'}
                  </div>
              </section>
            ` : ''}
          </div>

          <div style="display:flex; flex-direction:column; gap:1.25rem;">
            <section class="surface-card" style="padding:1.4rem;">
              <h2 style="font-size:1.2rem; margin-bottom:1rem;">Personal Details</h2>
              <form id="profile-edit-form" style="display:flex; flex-direction:column; gap:0.85rem;">
                <label class="field">
                  <span class="field-label">Full Name *</span>
                  <input type="text" class="input" id="prof-name" value="${dom.escapeHtml(user.name)}" required />
                </label>
                <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.75rem;">
                  <label class="field">
                    <span class="field-label">Mobile Number (+91) *</span>
                    <input type="tel" class="input mono" id="prof-phone" value="${dom.escapeHtml(user.phone)}" maxlength="10" pattern="[0-9]{10}" required />
                    ${user.authProvider === 'google' && user.phone === '9000000000'
                      ? '<span style="font-size:0.72rem; color:var(--text-amber);">Update with your real 10-digit mobile for booking &amp; WhatsApp alerts.</span>'
                      : ''}
                  </label>
                  <label class="field">
                    <span class="field-label">Primary Sport</span>
                    <select class="select" id="prof-sport">
                      ${seed.SPORTS_CATALOG.map((s) => `<option value="${dom.escapeHtml(s.name)}" ${user.favoriteSport === s.name ? 'selected' : ''}>${dom.escapeHtml(s.name)}</option>`).join('')}
                    </select>
                  </label>
                </div>
                <button type="submit" class="btn btn-primary" style="align-self:flex-start;">Save Profile Changes</button>
              </form>
            </section>

            <section class="surface-card" style="padding:1.4rem;">
              <h2 style="font-size:1.2rem; margin-bottom:0.35rem;">
                ${user.authProvider === 'google' && user.hasLocalPassword === false
                  ? 'Set Backup Local Password'
                  : 'Change Password'}
              </h2>
              ${user.authProvider === 'google' && user.hasLocalPassword === false
                ? '<p style="font-size:0.8rem; color:var(--text-secondary); margin-bottom:0.85rem;">Optional: create a backup password so you can also sign in with your email address.</p>'
                : ''}
              <form id="profile-pw-form" style="display:flex; flex-direction:column; gap:0.85rem;">
                ${user.authProvider === 'google' && user.hasLocalPassword === false ? '' : `
                  <label class="field">
                    <span class="field-label">Current Password *</span>
                    <input type="password" class="input" id="prof-curr-pw" required />
                  </label>
                `}
                <label class="field">
                  <span class="field-label">New Password (8+ chars, letter &amp; number) *</span>
                  <input type="password" class="input" id="prof-new-pw" required />
                </label>
                <button type="submit" class="btn btn-secondary" style="align-self:flex-start;">
                  ${user.authProvider === 'google' && user.hasLocalPassword === false ? 'Set Local Password' : 'Update Password'}
                </button>
              </form>
            </section>

            ${user.emailVerified === false ? `
              <section class="surface-card" style="padding:1.4rem; border-color:var(--border-gold);">
                <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; margin-bottom:0.5rem;">
                  <h2 style="font-size:1.12rem;">Verify Your Email</h2>
                  <button type="button" class="btn btn-secondary btn-xs" id="prof-send-otp-btn">Send 6-Digit Code</button>
                </div>
                <p id="prof-otp-hint" style="font-size:0.82rem; color:var(--text-secondary); margin-bottom:0.75rem;">
                  Confirm ownership of ${dom.escapeHtml(user.email)} to receive booking &amp; security emails reliably.
                </p>
                <form id="prof-verify-otp-form" style="display:flex; gap:0.55rem; align-items:center; flex-wrap:wrap;">
                  <input type="text" class="input mono" id="prof-otp-code" placeholder="6-digit code" maxlength="6" pattern="[0-9]{6}" style="max-width:165px;" required />
                  <button type="submit" class="btn btn-primary btn-sm">Verify Email</button>
                </form>
              </section>
            ` : ''}

            <section class="surface-card" style="padding:1.4rem;">
              <div style="display:flex; justify-content:space-between; align-items:center; gap:0.75rem; flex-wrap:wrap; margin-bottom:0.75rem;">
                <div>
                  <h2 style="font-size:1.15rem;">Security &amp; Active Sessions</h2>
                  <p style="font-size:0.78rem; color:var(--text-secondary);">
                    ${user.lastLoginAt ? `Last sign-in: ${dom.escapeHtml(user.lastLoginAt.slice(0, 16).replace('T', ' '))} UTC` : 'Session protected with server-revocable HttpOnly authentication.'}
                  </p>
                </div>
                <button type="button" class="btn btn-danger btn-xs" id="profile-logout-all-btn">Sign Out All Devices</button>
              </div>
              <div style="display:flex; flex-direction:column; gap:0.45rem;">
                ${sessions.length ? sessions.map((s) => `
                  <div class="surface-elevated" style="padding:0.55rem 0.75rem; display:flex; justify-content:space-between; align-items:center; gap:0.6rem; font-size:0.78rem;">
                    <div style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">
                      <strong>${s.isCurrent ? 'This Device' : 'Signed-In Device'}</strong> · <span style="color:var(--text-secondary);">${dom.escapeHtml(s.ipAddress || 'Web')}</span>
                      <div style="color:var(--text-muted); font-size:0.72rem; overflow:hidden; text-overflow:ellipsis;">${dom.escapeHtml(s.userAgent)}</div>
                    </div>
                    ${s.isCurrent ? '<span class="badge badge-emerald">Active Now</span>' : `<span class="mono" style="color:var(--text-muted);">${dom.escapeHtml((s.createdAt || '').slice(0, 10))}</span>`}
                  </div>
                `).join('') : '<div style="font-size:0.8rem; color:var(--text-secondary);">Active session secured cleanly.</div>'}
              </div>
            </section>
          </div>
        </div>

        <section id="profile-saved-turfs" style="margin-top:2.25rem;">
          <div style="display:flex; align-items:center; justify-content:space-between; flex-wrap:wrap; gap:0.75rem; margin-bottom:1rem;">
            <div>
              <h2 style="font-size:1.3rem;">Saved Arenas (${savedTurfs.length})</h2>
              <p style="font-size:0.86rem; color:var(--text-secondary);">
                Your bookmarked arenas ready for fast slot reservation.
              </p>
            </div>
            <a href="#/" class="btn btn-secondary btn-sm">Browse Arenas</a>
          </div>
          ${savedTurfs.length ? `
            <div class="turf-grid">
              ${savedTurfs.map((t, idx) => components.turfCard.renderTurfCard(t, state.compareIds || [], idx)).join('')}
            </div>
          ` : `
            <div class="surface-card empty-state" style="padding:2rem 1.5rem;">
              <h3 style="color:var(--text-primary); margin-bottom:0.35rem;">No saved arenas yet</h3>
              <p style="font-size:0.88rem; color:var(--text-secondary);">
                Tap the heart icon on any arena card in Explore to save it here for quick booking.
              </p>
              <a href="#/" class="btn btn-primary btn-sm" style="margin-top:0.95rem;">Explore Arenas</a>
            </div>
          `}
        </section>
      </div>
    `;

    rootEl.querySelector('#profile-signout-btn').addEventListener('click', async () => {
      await auth.signOut();
      store.setCurrentUser(null);
      dom.showToast('Signed out successfully.', 'info');
      window.location.hash = '#/';
    });

    rootEl.querySelector('#profile-edit-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const updated = await auth.updateProfile(user.id, {
          name: rootEl.querySelector('#prof-name').value,
          phone: rootEl.querySelector('#prof-phone').value,
          favoriteSport: rootEl.querySelector('#prof-sport').value,
        });
        store.setCurrentUser(updated);
        dom.showToast('Profile details saved.', 'success');
        renderProfileView(rootEl);
      } catch (err) {
        dom.showToast(err.message, 'error');
      }
    });

    rootEl.querySelector('#profile-pw-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        const currInput = rootEl.querySelector('#prof-curr-pw');
        const pwRes = await auth.changePassword(user.id, {
          currentPassword: currInput ? currInput.value : '',
          newPassword: rootEl.querySelector('#prof-new-pw').value,
        });
        if (pwRes && typeof pwRes === 'object' && pwRes.id) {
          store.setCurrentUser(pwRes);
        }
        rootEl.querySelector('#profile-pw-form').reset();
        dom.showToast('Password updated securely.', 'success');
        if (pwRes && typeof pwRes === 'object' && pwRes.id) {
          renderProfileView(rootEl, query);
        }
      } catch (err) {
        dom.showToast(err.message, 'error');
      }
    });

    const sendOtpBtn = rootEl.querySelector('#prof-send-otp-btn');
    if (sendOtpBtn) {
      sendOtpBtn.addEventListener('click', async () => {
        try {
          await auth.sendEmailVerification();
          const hint = rootEl.querySelector('#prof-otp-hint');
          if (hint) {
            hint.textContent = `Verification code issued for ${user.email}. Check your inbox to confirm.`;
          }
          dom.showToast('Verification code sent to your email.', 'success');
        } catch (err) {
          dom.showToast(err.message, 'error');
        }
      });
    }

    const verifyOtpForm = rootEl.querySelector('#prof-verify-otp-form');
    if (verifyOtpForm) {
      verifyOtpForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await auth.confirmEmailVerification(rootEl.querySelector('#prof-otp-code').value);
          if (res.user) store.setCurrentUser(res.user);
          dom.showToast('Email address verified!', 'success');
          renderProfileView(rootEl, query);
        } catch (err) {
          dom.showToast(err.message, 'error');
        }
      });
    }

    rootEl.querySelector('#profile-logout-all-btn')?.addEventListener('click', async () => {
      try {
        await auth.logoutAllDevices();
        store.setCurrentUser(null);
        dom.showToast('Signed out from all devices.', 'info');
        window.location.hash = '#/';
      } catch (err) {
        dom.showToast(err.message, 'error');
      }
    });

    rootEl.querySelectorAll('[data-fav-id]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const res = await api.TurfService.toggleFavorite(btn.getAttribute('data-fav-id'));
        store.bumpRevision();
        dom.showToast(res.isFavorite ? 'Added to Saved Turfs.' : 'Removed from Saved Turfs.', 'info');
        renderProfileView(rootEl);
      });
    });

    rootEl.querySelectorAll('[data-compare-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const res = store.toggleCompare(btn.getAttribute('data-compare-id'));
        if (res.limitReached) {
          dom.showToast('Compare up to 3 arenas at once.', 'info');
          return;
        }
        renderProfileView(rootEl, query);
      });
    });

    if (query && query.section === 'saved') {
      const savedEl = rootEl.querySelector('#profile-saved-turfs');
      if (savedEl) {
        requestAnimationFrame(() => savedEl.scrollIntoView({ behavior: 'smooth', block: 'start' }));
      }
    }
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.views = root.TurfGrid.views || {};
  root.TurfGrid.views.profile = { renderProfileView };
})(window);
