/**
 * Zero-Dependency Multi-Provider Free Email Mailer.
 * Priority:
 *  1. Brevo HTTP API (BREVO_API_KEY + BREVO_SENDER_EMAIL — 300 free emails/day, no domain required)
 *  2. Gmail TLS SMTP (GMAIL_USER + GMAIL_APP_PASSWORD via node:tls smtp.gmail.com:465)
 *  3. Resend HTTP API (RESEND_API_KEY + RESEND_FROM_EMAIL)
 * Falls back cleanly to dev console logging when unconfigured locally.
 */
'use strict';

const tls = require('node:tls');

function sanitizeHeaderValue(val) {
  return String(val || '').replace(/[\r\n]+/g, ' ').trim();
}

function getProviderName() {
  if (process.env.BREVO_API_KEY && (process.env.BREVO_SENDER_EMAIL || process.env.GMAIL_USER)) {
    return 'brevo';
  }
  if (process.env.GMAIL_USER && process.env.GMAIL_APP_PASSWORD) {
    return 'gmail-smtp';
  }
  if (process.env.RESEND_API_KEY) {
    return 'resend';
  }
  return 'none';
}

function isConfigured() {
  return getProviderName() !== 'none';
}

function sendViaGmailSmtp({ to, subject, text, html }) {
  const user = sanitizeHeaderValue(process.env.GMAIL_USER);
  const pass = String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '');
  if (!user || !pass) return Promise.resolve({ sent: false, provider: 'none' });

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res) => {
      if (settled) return;
      settled = true;
      try {
        socket.destroy();
      } catch (_err) {
        // ignore
      }
      resolve(res);
    };

    const socket = tls.connect({ host: 'smtp.gmail.com', port: 465, servername: 'smtp.gmail.com' });
    socket.setTimeout(12000);
    socket.setEncoding('utf8');

    let buffer = '';
    let queueWaiter = null;

    const readReply = () =>
      new Promise((resReply, rejReply) => {
        const checkLines = () => {
          const lines = buffer.split(/\r?\n/);
          for (let i = 0; i < lines.length - 1; i += 1) {
            const line = lines[i];
            if (/^\d{3}\s/.test(line)) {
              const code = Number(line.slice(0, 3));
              buffer = lines.slice(i + 1).join('\r\n');
              queueWaiter = null;
              resReply({ code, line });
              return true;
            }
          }
          return false;
        };
        if (checkLines()) return;
        queueWaiter = () => checkLines();
      });

    socket.on('data', (chunk) => {
      buffer += chunk;
      if (queueWaiter) queueWaiter();
    });

    socket.on('error', () => finish({ sent: false, provider: 'gmail-smtp' }));
    socket.on('timeout', () => finish({ sent: false, provider: 'gmail-smtp' }));

    const cmd = async (line, expectedPrefix) => {
      socket.write(`${line}\r\n`);
      const reply = await readReply();
      if (expectedPrefix && Math.floor(reply.code / 100) !== expectedPrefix && reply.code !== expectedPrefix) {
        throw new Error(`SMTP ${reply.code}`);
      }
      return reply;
    };

    (async () => {
      try {
        const greet = await readReply();
        if (greet.code !== 220) throw new Error('SMTP greeting failed');
        await cmd('EHLO turfgrid.local', 2);
        await cmd('AUTH LOGIN', 334);
        await cmd(Buffer.from(user, 'utf8').toString('base64'), 334);
        await cmd(Buffer.from(pass, 'utf8').toString('base64'), 235);
        await cmd(`MAIL FROM:<${user}>`, 250);
        await cmd(`RCPT TO:<${sanitizeHeaderValue(to)}>`, 250);
        await cmd('DATA', 354);

        const boundary = `tg_${Date.now().toString(36)}`;
        const cleanTo = sanitizeHeaderValue(to);
        const cleanSub = sanitizeHeaderValue(subject);
        const payload = [
          `From: TurfGrid <${user}>`,
          `To: <${cleanTo}>`,
          `Subject: ${cleanSub}`,
          'MIME-Version: 1.0',
          `Content-Type: multipart/alternative; boundary="${boundary}"`,
          '',
          `--${boundary}`,
          'Content-Type: text/plain; charset="utf-8"',
          '',
          String(text || ''),
          '',
          `--${boundary}`,
          'Content-Type: text/html; charset="utf-8"',
          '',
          String(html || `<p>${String(text || '')}</p>`),
          '',
          `--${boundary}--`,
          '.',
        ].join('\r\n');

        socket.write(`${payload}\r\n`);
        const endReply = await readReply();
        if (Math.floor(endReply.code / 100) !== 2) throw new Error('SMTP send failed');
        socket.write('QUIT\r\n');
        finish({ sent: true, provider: 'gmail-smtp' });
      } catch (_err) {
        finish({ sent: false, provider: 'gmail-smtp' });
      }
    })();
  });
}

async function sendEmail({ to, subject, text, html }) {
  const cleanTo = sanitizeHeaderValue(to);
  const cleanSubject = sanitizeHeaderValue(subject);
  const provider = getProviderName();

  if (provider === 'brevo') {
    try {
      const senderEmail = sanitizeHeaderValue(process.env.BREVO_SENDER_EMAIL || process.env.GMAIL_USER);
      const resp = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: {
          'api-key': String(process.env.BREVO_API_KEY),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sender: { name: 'TurfGrid', email: senderEmail },
          to: [{ email: cleanTo }],
          subject: cleanSubject,
          textContent: String(text || ''),
          htmlContent: html || `<p>${String(text || '')}</p>`,
        }),
      });
      return { sent: resp.ok, provider: 'brevo' };
    } catch (_err) {
      return { sent: false, provider: 'brevo' };
    }
  }

  if (provider === 'gmail-smtp') {
    return sendViaGmailSmtp({ to: cleanTo, subject: cleanSubject, text, html });
  }

  if (provider === 'resend') {
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: process.env.RESEND_FROM_EMAIL || 'TurfGrid <no-reply@turfgrid.in>',
          to: [cleanTo],
          subject: cleanSubject,
          text: String(text || ''),
          html: html || undefined,
        }),
      });
      return { sent: resp.ok, provider: 'resend' };
    } catch (_err) {
      return { sent: false, provider: 'resend' };
    }
  }

  if (process.env.NODE_ENV !== 'production') {
    console.info(`[Email Dev Preview -> ${cleanTo}] ${cleanSubject}: ${text}`);
  }
  return { sent: false, provider: 'none' };
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function sendAuthOtpEmail({ to, purpose, code, name }) {
  const isVerify = purpose === 'verify';
  const subject = isVerify ? 'Verify your TurfGrid email address' : 'TurfGrid Password Reset Verification Code';
  const heading = isVerify ? 'Confirm Your Email Address' : 'Reset Your Password';
  const intro = isVerify
    ? `Hi ${name || 'Player'}, enter this 6-digit code in TurfGrid to verify your email address.`
    : `Hi ${name || 'Player'}, use this 6-digit verification code to reset your TurfGrid password.`;
  const text = isVerify
    ? `${intro} Verification code: ${code}. It expires in 15 minutes.`
    : `Your TurfGrid 6-digit password reset code is ${code}. It expires in 15 minutes.`;

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;background:#0b110e;color:#f1f5f9;border-radius:12px;border:1px solid #1f2d26;">
      <div style="font-size:20px;font-weight:800;color:#10b981;margin-bottom:8px;">TurfGrid</div>
      <h2 style="margin:0 0 8px;font-size:18px;color:#ffffff;">${escapeHtml(heading)}</h2>
      <p style="margin:0 0 18px;font-size:14px;color:#cbd5e1;line-height:1.5;">${escapeHtml(intro)}</p>
      <div style="padding:14px 18px;background:#111a15;border:1px solid #10b981;border-radius:8px;text-align:center;font-family:monospace;font-size:28px;font-weight:700;letter-spacing:6px;color:#a3e635;">
        ${escapeHtml(code)}
      </div>
      <p style="margin:16px 0 0;font-size:12px;color:#94a3b8;">This code expires in 15 minutes. If you did not request this email, you can safely ignore it.</p>
    </div>
  `;

  return sendEmail({ to, subject, text, html });
}

module.exports = {
  getProviderName,
  isConfigured,
  sendEmail,
  sendAuthOtpEmail,
};
