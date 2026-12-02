/**
 * Minimal Centered Popup Authentication Modal (Sign In · Create Account · Reset Password).
 */
(function (root) {
  'use strict';

  const { dom, auth, store, icons } = root.TurfGrid;

  const MODE_META = {
    signin: {
      title: 'Sign in',
      subtitle: 'Access your TurfGrid passes & bookings.',
    },
    signup: {
      title: 'Create account',
      subtitle: 'Join TurfGrid to lock pitches in seconds.',
    },
    reset: {
      title: 'Reset password',
      subtitle: 'Verify your email to set a new password.',
    },
  };

  function openAuthModal(options) {
    const opts = options || {};
    let mode = opts.initialMode || 'signin';
    let showPassword = false;
    let resetStepActive = false;
    let resetCodeIssued = '';
    let resetEmailPending = '';
    let resetStatusNotice = '';
    let didAuthenticate = false;

    const getModalHeading = () => {
      if (mode === 'signin' && opts.title) return opts.title;
      return MODE_META[mode].title;
    };

    const getModalSubtitle = () => {
      if (mode === 'signin' && opts.subtitle) return opts.subtitle;
      return MODE_META[mode].subtitle;
    };

    const renderBodyHtml = () => `
      <div style="display:flex; flex-direction:column; gap:0.95rem;">
        <div id="auth-error-banner" class="badge badge-danger" style="display:none; white-space:normal; padding:0.5rem 0.72rem;"></div>

        ${mode === 'signin' ? `
          <form id="auth-signin-form" style="display:flex; flex-direction:column; gap:0.82rem;">
            <label class="field">
              <span class="field-label">Email</span>
              <input class="input" type="email" id="signin-email" placeholder="you@example.com" autocomplete="email" required />
            </label>

            <label class="field">
              <span class="field-label">Password</span>
              <div class="password-field-wrap">
                <input class="input" type="${showPassword ? 'text' : 'password'}" id="signin-password" placeholder="••••••••" autocomplete="current-password" required />
                <button type="button" class="password-eye-btn" data-toggle-pw="true" aria-label="Toggle password visibility">
                  ${icons.ui(showPassword ? 'eyeOff' : 'eye', 16)}
                </button>
              </div>
            </label>

            <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; font-size:0.8rem;">
              <label style="display:inline-flex; align-items:center; gap:0.42rem; color:var(--text-secondary); cursor:pointer;">
                <input type="checkbox" id="signin-remember" checked />
                <span>Remember me</span>
              </label>
              <button type="button" class="auth-text-link" data-switch-mode="reset">Forgot password?</button>
            </div>

            <button type="submit" class="btn btn-primary btn-lg" id="signin-submit-btn" style="width:100%; margin-top:0.15rem;">
              Sign In
            </button>
          </form>

          <div class="auth-minimal-footer">
            New to TurfGrid? <button type="button" class="auth-text-link" data-switch-mode="signup">Create account</button>
          </div>
        ` : ''}

        ${mode === 'signup' ? `
          <form id="auth-signup-form" style="display:flex; flex-direction:column; gap:0.75rem;">
            <label class="field">
              <span class="field-label">Full Name</span>
              <input class="input" type="text" id="signup-name" placeholder="e.g. Rohan Verma" required />
            </label>

            <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.65rem;">
              <label class="field">
                <span class="field-label">Mobile (+91)</span>
                <input class="input mono" type="tel" id="signup-phone" placeholder="9876543210" maxlength="10" pattern="[0-9]{10}" required />
              </label>
              <label class="field">
                <span class="field-label">Email</span>
                <input class="input" type="email" id="signup-email" placeholder="you@example.com" autocomplete="email" required />
              </label>
            </div>

            <label class="field">
              <span class="field-label">Password (8+ chars, letter &amp; number)</span>
              <div class="password-field-wrap">
                <input class="input" type="${showPassword ? 'text' : 'password'}" id="signup-password" placeholder="Create password" autocomplete="new-password" required />
                <button type="button" class="password-eye-btn" data-toggle-pw="true" aria-label="Toggle password visibility">
                  ${icons.ui(showPassword ? 'eyeOff' : 'eye', 16)}
                </button>
              </div>
              <div class="strength-bars" id="signup-strength-bars">
                <div class="strength-seg"></div>
                <div class="strength-seg"></div>
                <div class="strength-seg"></div>
                <div class="strength-seg"></div>
              </div>
              <span id="signup-strength-text" style="font-size:0.72rem; color:var(--text-secondary);"></span>
            </label>

            <label style="display:inline-flex; align-items:center; gap:0.45rem; font-size:0.8rem; color:var(--text-secondary); cursor:pointer;">
              <input type="checkbox" id="signup-is-owner" />
              <span>Register as Turf Owner (verified by Website Admin)</span>
            </label>

            <div id="signup-invite-wrap" style="display:none; flex-direction:column; gap:0.65rem; padding:0.75rem; border-radius:var(--radius-sm); background:var(--bg-elevated); border:1px solid var(--border-subtle);">
              <label class="field">
                <span class="field-label">Business / Turf Complex Name *</span>
                <input class="input" type="text" id="signup-biz-name" placeholder="e.g. Ace Sports Complex" />
              </label>
              <div style="display:grid; grid-template-columns:1fr 1fr; gap:0.6rem;">
                <label class="field">
                  <span class="field-label">Operating City *</span>
                  <input class="input" type="text" id="signup-biz-city" placeholder="e.g. Bengaluru" />
                </label>
                <label class="field">
                  <span class="field-label">License / GST Ref *</span>
                  <input class="input mono" type="text" id="signup-biz-license" placeholder="KA-TURF-2026-..." />
                </label>
              </div>
              <span style="font-size:0.74rem; color:var(--text-secondary);">
                Website Admin reviews business credentials before your turfs go live for bookings.
              </span>
            </div>

            <button type="submit" class="btn btn-primary btn-lg" id="signup-submit-btn" style="width:100%; margin-top:0.15rem;">
              Create Account
            </button>
          </form>

          <div class="auth-minimal-footer">
            Already have an account? <button type="button" class="auth-text-link" data-switch-mode="signin">Sign in</button>
          </div>
        ` : ''}

        ${mode === 'reset' ? `
          <form id="auth-reset-form" style="display:flex; flex-direction:column; gap:0.82rem;">
            <label class="field">
              <span class="field-label">Registered Email</span>
              <input class="input" type="email" id="reset-email" value="${dom.escapeHtml(resetEmailPending)}" placeholder="you@example.com" required />
            </label>

            ${!resetStepActive ? `
              <button type="submit" class="btn btn-primary btn-lg" style="width:100%;">Send Reset Code</button>
            ` : `
              <div class="surface-elevated" style="padding:0.65rem 0.8rem; font-size:0.8rem; border-color:var(--border-gold);">
                ${resetCodeIssued
                  ? `Recovery code: <strong class="mono" style="color:var(--accent-gold);">${dom.escapeHtml(resetCodeIssued)}</strong>`
                  : dom.escapeHtml(resetStatusNotice || 'Check your inbox for your 6-digit recovery code.')}
              </div>
              <label class="field">
                <span class="field-label">6-Digit Code</span>
                <input class="input mono" type="text" id="reset-token" placeholder="Enter 6-digit code" maxlength="6" required />
              </label>
              <label class="field">
                <span class="field-label">New Password</span>
                <div class="password-field-wrap">
                  <input class="input" type="${showPassword ? 'text' : 'password'}" id="reset-new-pw" placeholder="8+ chars, letter & number" required />
                  <button type="button" class="password-eye-btn" data-toggle-pw="true" aria-label="Toggle password visibility">
                    ${icons.ui(showPassword ? 'eyeOff' : 'eye', 16)}
                  </button>
                </div>
              </label>
              <button type="submit" class="btn btn-primary btn-lg" style="width:100%;">Update &amp; Sign In</button>
            `}
          </form>

          <div class="auth-minimal-footer">
            Remembered your password? <button type="button" class="auth-text-link" data-switch-mode="signin">Back to sign in</button>
          </div>
        ` : ''}
      </div>
    `;

    const refreshModalBody = (dialog) => {
      const heading = dialog.querySelector('#modal-title-heading');
      const subEl = dialog.querySelector('.modal-header p');
      if (heading) heading.textContent = getModalHeading();
      if (subEl) subEl.textContent = getModalSubtitle();
      dialog.querySelector('#modal-body-slot').innerHTML = renderBodyHtml();
      bindHandlers(dialog);
    };

    const bindHandlers = (dialog) => {
      const errBanner = dialog.querySelector('#auth-error-banner');
      const showError = (msg) => {
        errBanner.textContent = msg;
        errBanner.style.display = 'inline-flex';
      };

      dialog.querySelectorAll('[data-switch-mode]').forEach((btn) => {
        btn.addEventListener('click', () => {
          mode = btn.getAttribute('data-switch-mode');
          resetStepActive = false;
          resetCodeIssued = '';
          resetStatusNotice = '';
          refreshModalBody(dialog);
        });
      });

      dialog.querySelectorAll('[data-toggle-pw]').forEach((btn) => {
        btn.addEventListener('click', () => {
          showPassword = !showPassword;
          const preserved = {};
          dialog.querySelectorAll('input').forEach((inp) => {
            if (inp.id) preserved[inp.id] = inp.type === 'checkbox' ? inp.checked : inp.value;
          });
          refreshModalBody(dialog);
          Object.entries(preserved).forEach(([id, val]) => {
            const el = dialog.querySelector(`#${id}`);
            if (!el) return;
            if (el.type === 'checkbox') el.checked = Boolean(val);
            else el.value = val;
          });
        });
      });

      const completeAuth = (user, toastMsg) => {
        didAuthenticate = true;
        store.setCurrentUser(user);
        dom.closeModal();
        dom.showToast(toastMsg, 'success');
        if (typeof opts.onSuccess === 'function') {
          opts.onSuccess(user);
        }
      };

      const signInForm = dialog.querySelector('#auth-signin-form');
      if (signInForm) {
        signInForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const user = await auth.signIn({
              email: dialog.querySelector('#signin-email').value,
              password: dialog.querySelector('#signin-password').value,
              rememberMe: dialog.querySelector('#signin-remember').checked,
            });
            completeAuth(user, `Welcome back, ${user.name}!`);
          } catch (err) {
            showError(err.message);
          }
        });
      }

      const signUpForm = dialog.querySelector('#auth-signup-form');
      if (signUpForm) {
        const pwInput = dialog.querySelector('#signup-password');
        const bars = dialog.querySelectorAll('#signup-strength-bars .strength-seg');
        const strengthLabel = dialog.querySelector('#signup-strength-text');
        const ownerCheck = dialog.querySelector('#signup-is-owner');
        const inviteWrap = dialog.querySelector('#signup-invite-wrap');

        ownerCheck.addEventListener('change', () => {
          inviteWrap.style.display = ownerCheck.checked ? 'flex' : 'none';
        });

        pwInput.addEventListener('input', () => {
          const res = auth.evaluatePasswordStrength(pwInput.value);
          const cls =
            res.score <= 1 ? 'is-weak' : res.score === 2 ? 'is-fair' : res.score === 3 ? 'is-good' : 'is-strong';
          bars.forEach((bar, i) => {
            bar.className = `strength-seg ${pwInput.value && i < res.score ? cls : ''}`;
          });
          strengthLabel.textContent = pwInput.value ? `Strength: ${res.label}` : '';
        });

        signUpForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const isOwnerSignup = ownerCheck.checked;
            const user = await auth.signUp({
              name: dialog.querySelector('#signup-name').value,
              phone: dialog.querySelector('#signup-phone').value,
              email: dialog.querySelector('#signup-email').value,
              password: pwInput.value,
              role: isOwnerSignup ? 'owner' : 'customer',
              businessName: isOwnerSignup ? dialog.querySelector('#signup-biz-name').value : '',
              businessCity: isOwnerSignup ? dialog.querySelector('#signup-biz-city').value : '',
              licenseNumber: isOwnerSignup ? dialog.querySelector('#signup-biz-license').value : '',
            });
            completeAuth(
              user,
              isOwnerSignup
                ? `Application submitted for ${user.businessName || user.name}! Pending Website Admin verification.`
                : `Welcome to TurfGrid, ${user.name}!`
            );
          } catch (err) {
            showError(err.message);
          }
        });
      }

      const resetForm = dialog.querySelector('#auth-reset-form');
      if (resetForm) {
        resetForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            if (!resetStepActive) {
              const res = await auth.requestPasswordReset(dialog.querySelector('#reset-email').value);
              resetEmailPending = res.email;
              resetStepActive = true;
              resetCodeIssued = res.resetToken || res.devPreviewToken || '';
              resetStatusNotice = res.message || '';
              refreshModalBody(dialog);
              return;
            }
            const emailVal = dialog.querySelector('#reset-email').value;
            const newPw = dialog.querySelector('#reset-new-pw').value;
            await auth.confirmPasswordReset({
              email: emailVal,
              token: dialog.querySelector('#reset-token').value,
              newPassword: newPw,
            });
            const user = await auth.signIn({ email: emailVal, password: newPw, rememberMe: true });
            completeAuth(user, 'Password updated and signed in.');
          } catch (err) {
            showError(err.message);
          }
        });
      }
    };

    dom.openModal({
      title: getModalHeading(),
      subtitle: getModalSubtitle(),
      compact: true,
      contentHtml: renderBodyHtml(),
      onMount: bindHandlers,
      onClose: () => {
        if (!didAuthenticate && typeof opts.onDismiss === 'function') {
          opts.onDismiss();
        }
      },
    });
  }

  root.TurfGrid = root.TurfGrid || {};
  root.TurfGrid.components = root.TurfGrid.components || {};
  root.TurfGrid.components.authModal = { openAuthModal };
})(window);
