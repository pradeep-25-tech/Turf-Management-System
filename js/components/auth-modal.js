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
    verify: {
      title: 'Verify your email',
      subtitle: 'Enter the 6-digit confirmation code sent to your inbox.',
    },
  };

  const GOOGLE_SVG =
    '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true">' +
    '<path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.6v3h3.9c2.3-2.1 3.5-5.2 3.5-8.8z"/>' +
    '<path fill="#34A853" d="M12 24c3.2 0 6-1.1 8-3l-3.9-3c-1.1.7-2.5 1.2-4.1 1.2-3.1 0-5.8-2.1-6.8-5H1.2v3.1C3.2 21.3 7.3 24 12 24z"/>' +
    '<path fill="#FBBC05" d="M5.2 14.2c-.2-.7-.4-1.4-.4-2.2s.2-1.5.4-2.2V6.7H1.2C.4 8.3 0 10.1 0 12s.4 3.7 1.2 5.3l4-3.1z"/>' +
    '<path fill="#EA4335" d="M12 4.8c1.8 0 3.3.6 4.6 1.8l3.4-3.4C17.9 1.2 15.2 0 12 0 7.3 0 3.2 2.7 1.2 6.7l4 3.1c1-2.9 3.7-5 6.8-5z"/>' +
    '</svg>';

  async function openAuthModal(options) {
    const opts = options || {};
    let mode = opts.initialMode || 'signin';
    let showPassword = false;
    let resetStepActive = false;
    let resetCodeIssued = '';
    let resetEmailPending = '';
    let resetStatusNotice = '';
    let pendingVerifyUser = null;
    let verifyPreviewCode = '';
    let verifySentFlag = false;
    let resendCooldown = 0;
    let resendTimer = null;
    let didAuthenticate = false;
    let providers = { googleEnabled: false, mailerConfigured: false };

    if (typeof auth.getProviders === 'function') {
      try {
        providers = await auth.getProviders();
      } catch (_err) {
        providers = { googleEnabled: false, mailerConfigured: false };
      }
    }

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
          ${providers.googleEnabled ? `
            <a href="${dom.escapeHtml(auth.getGoogleSignInUrl(window.location.hash || '#/'))}" class="google-oauth-btn">
              ${GOOGLE_SVG}
              <span>Continue with Google</span>
            </a>
            <div class="auth-divider"><span>or sign in with email</span></div>
          ` : ''}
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
          ${providers.googleEnabled ? `
            <a href="${dom.escapeHtml(auth.getGoogleSignInUrl(window.location.hash || '#/'))}" class="google-oauth-btn">
              ${GOOGLE_SVG}
              <span>Continue with Google</span>
            </a>
            <div class="auth-divider"><span>or register with email</span></div>
          ` : ''}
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

        ${mode === 'verify' ? `
          <div class="surface-elevated" style="padding:0.75rem 0.85rem; font-size:0.82rem; border-color:var(--border-gold);">
            ${verifyPreviewCode
              ? `Verification code (dev preview): <strong class="mono" style="color:var(--accent-gold);">${dom.escapeHtml(verifyPreviewCode)}</strong>`
              : verifySentFlag
                ? `We sent a 6-digit verification code to <strong>${dom.escapeHtml(pendingVerifyUser ? pendingVerifyUser.email : '')}</strong>.`
                : `Verify your email address <strong>${dom.escapeHtml(pendingVerifyUser ? pendingVerifyUser.email : '')}</strong> to secure your account.`}
          </div>
          <form id="auth-verify-form" style="display:flex; flex-direction:column; gap:0.82rem;">
            <label class="field">
              <span class="field-label">6-Digit Verification Code</span>
              <input class="input mono" type="text" id="verify-otp-input" placeholder="123456" maxlength="6" pattern="[0-9]{6}" required />
            </label>
            <button type="submit" class="btn btn-primary btn-lg" style="width:100%;">Verify &amp; Continue</button>
          </form>
          <div style="display:flex; justify-content:space-between; align-items:center; gap:0.5rem; font-size:0.8rem;">
            <button type="button" class="auth-text-link" id="verify-resend-btn" ${resendCooldown > 0 ? 'disabled' : ''}>
              ${resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code'}
            </button>
            <button type="button" class="auth-text-link" id="verify-skip-btn" style="color:var(--text-secondary);">
              Verify later in Profile →
            </button>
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
            const meta = user && user._verificationMeta ? user._verificationMeta : {};
            if (user) delete user._verificationMeta;
            store.setCurrentUser(user);
            didAuthenticate = true;

            if (user && user.emailVerified === false && typeof auth.confirmEmailVerification === 'function') {
              pendingVerifyUser = user;
              verifyPreviewCode = meta.devPreviewCode || '';
              verifySentFlag = Boolean(meta.verificationSent);
              mode = 'verify';
              refreshModalBody(dialog);
              return;
            }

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

      const verifyForm = dialog.querySelector('#auth-verify-form');
      if (verifyForm) {
        verifyForm.addEventListener('submit', async (e) => {
          e.preventDefault();
          try {
            const res = await auth.confirmEmailVerification(dialog.querySelector('#verify-otp-input').value);
            const verifiedUser = res.user || pendingVerifyUser;
            const toastText =
              verifiedUser && verifiedUser.role === 'owner'
                ? `Email verified! ${verifiedUser.businessName || verifiedUser.name} is pending Admin approval.`
                : `Email verified! Welcome to TurfGrid, ${verifiedUser ? verifiedUser.name : ''}!`;
            completeAuth(verifiedUser, toastText);
          } catch (err) {
            showError(err.message);
          }
        });

        dialog.querySelector('#verify-resend-btn')?.addEventListener('click', async () => {
          if (resendCooldown > 0) return;
          try {
            const res = await auth.sendEmailVerification();
            verifyPreviewCode = res.devPreviewCode || '';
            verifySentFlag = Boolean(res.sent);
            resendCooldown = 45;
            if (resendTimer) window.clearInterval(resendTimer);
            resendTimer = window.setInterval(() => {
              resendCooldown = Math.max(0, resendCooldown - 1);
              const btn = dialog.querySelector('#verify-resend-btn');
              if (btn) {
                btn.disabled = resendCooldown > 0;
                btn.textContent = resendCooldown > 0 ? `Resend in ${resendCooldown}s` : 'Resend code';
              }
              if (resendCooldown === 0 && resendTimer) {
                window.clearInterval(resendTimer);
                resendTimer = null;
              }
            }, 1000);
            refreshModalBody(dialog);
            dom.showToast('Verification code re-issued.', 'info');
          } catch (err) {
            showError(err.message);
          }
        });

        dialog.querySelector('#verify-skip-btn')?.addEventListener('click', () => {
          const u = pendingVerifyUser || store.getState().currentUser;
          completeAuth(
            u,
            u && u.role === 'owner'
              ? `Account created! Verify email in Profile while Website Admin reviews your business.`
              : `Welcome to TurfGrid, ${u ? u.name : ''}! You can verify your email anytime in Profile.`
          );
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
        if (resendTimer) {
          window.clearInterval(resendTimer);
          resendTimer = null;
        }
        if (didAuthenticate && mode === 'verify' && typeof opts.onSuccess === 'function') {
          opts.onSuccess(pendingVerifyUser || store.getState().currentUser);
          return;
        }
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
