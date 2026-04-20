import https from 'https';
import nodemailer from 'nodemailer';
import { getAdminDb } from './firebaseAdmin.js';

const CIO_API_KEY = process.env.CUSTOMERIO_API_KEY || '';
const CIO_BASE = 'api.customer.io';

/* ─── SMTP config cache (from Firebase adminData/settings/emailSmtp) ─── */
let _smtpCache = null;
let _smtpCacheTime = 0;
async function getSmtpConfig() {
    const now = Date.now();
    if (_smtpCache !== null && now - _smtpCacheTime < 60 * 1000) return _smtpCache;
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/settings/emailSmtp').once('value');
        _smtpCache = snap.val() || null;
        _smtpCacheTime = now;
    } catch {
        _smtpCache = null;
    }
    return _smtpCache;
}
export function clearSmtpCache() { _smtpCache = null; _smtpCacheTime = 0; }

/* ─── Email provider preference cache ──────────────────────────────── */
let _providerCache = null;
let _providerCacheTime = 0;
async function getEmailProvider() {
    const now = Date.now();
    if (_providerCache !== null && now - _providerCacheTime < 60 * 1000) return _providerCache;
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/settings/emailProvider').once('value');
        _providerCache = snap.val() || 'customerio';
        _providerCacheTime = now;
    } catch {
        _providerCache = 'customerio';
    }
    return _providerCache;
}
export function clearProviderCache() { _providerCache = null; _providerCacheTime = 0; }
const APP_NAME = 'Eccohost';
// SITE_URL — used in footer links and human-visible URLs (never shows dev/internal domains)
const SITE_URL = process.env.SITE_URL || process.env.APP_URL || 'https://eccohost.com';
// TRACKING_URL — used for tracking pixels and click redirects (resolves to the live server)
const _replitDomain = process.env.REPLIT_DOMAINS ? `https://${process.env.REPLIT_DOMAINS.split(',')[0]}` : null;
const APP_URL = process.env.APP_URL || _replitDomain || SITE_URL;

/* ─── Cached logo URL from site settings ─────────────────────────────── */
let _cachedLogoUrl = null;
let _logoCacheTime = 0;
async function fetchLogoUrl() {
    const now = Date.now();
    if (_cachedLogoUrl !== null && now - _logoCacheTime < 10 * 60 * 1000) return _cachedLogoUrl;
    const fallback = `${SITE_URL}/logo.png`;
    try {
        const db = getAdminDb();
        const snap = await db.ref('siteContent/global/navigation/logoUrl').once('value');
        const url = snap.val() || '';
        // Accept only absolute URLs that are not Replit dev/workspace URLs (those are inaccessible from email clients)
        const isPublicUrl = typeof url === 'string' &&
            url.startsWith('http') &&
            !url.includes('.replit.dev') &&
            !url.includes('.repl.co') &&
            !url.includes('localhost');
        _cachedLogoUrl = isPublicUrl ? url : fallback;
        _logoCacheTime = now;
    } catch {
        _cachedLogoUrl = fallback;
    }
    return _cachedLogoUrl;
}

function cioRequest(method, path, body) {
    return new Promise((resolve, reject) => {
        const payload = body ? JSON.stringify(body) : null;
        const options = {
            hostname: CIO_BASE,
            port: 443,
            path,
            method: method.toUpperCase(),
            headers: {
                'Authorization': `Bearer ${CIO_API_KEY}`,
                'Content-Type': 'application/json',
                ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
            },
            rejectUnauthorized: true,
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                if (res.statusCode >= 200 && res.statusCode < 300) {
                    try { resolve(data ? JSON.parse(data) : {}); }
                    catch { resolve({}); }
                } else {
                    reject(new Error(`Customer.io API error ${res.statusCode}: ${data}`));
                }
            });
        });

        req.on('error', reject);
        if (payload) req.write(payload);
        req.end();
    });
}

/* ─── Brand Logo (email-safe, uses real logo if available) ───────────── */
function buildLogoHtml(logoUrl) {
    if (logoUrl) {
        return `
<table cellpadding="0" cellspacing="0" style="margin:0 auto 6px">
  <tr>
    <td style="text-align:center;vertical-align:middle">
      <img src="${logoUrl}" alt="${APP_NAME}" style="height:48px;width:auto;display:block;border:0;outline:none" border="0">
    </td>
  </tr>
</table>`;
    }
    return `
<table cellpadding="0" cellspacing="0" style="margin:0 auto 6px">
  <tr>
    <td style="background:#41D067;width:40px;height:40px;border-radius:10px;text-align:center;vertical-align:middle">
      <span style="color:#182035;font-size:22px;font-weight:900;line-height:40px;display:block">E</span>
    </td>
    <td style="padding-left:10px;vertical-align:middle">
      <span style="color:#182035;font-size:24px;font-weight:700;letter-spacing:-0.5px;line-height:1">${APP_NAME}</span>
    </td>
  </tr>
</table>`;
}

/* ─── Shared HTML wrapper ────────────────────────────────────────────── */
export function htmlWrap(title, body, logoUrl = '') {
    const logoHtml = buildLogoHtml(logoUrl);
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<style>
  body{margin:0;padding:0;background:#f0f4f8;font-family:'Segoe UI',Helvetica,Arial,sans-serif}
  .outer{padding:32px 16px 48px}
  .wrap{max-width:580px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 2px 16px rgba(24,32,53,.10)}
  .top-bar{height:5px;background:linear-gradient(90deg,#41D067 0%,#2DB851 100%)}
  .header{background:#ffffff;padding:28px 40px 22px;text-align:center}
  .body{padding:8px 40px 36px}
  .body p{margin:0 0 16px;color:#374151;font-size:15px;line-height:1.75}
  .greeting{font-size:16px;color:#182035;font-weight:600;margin-bottom:6px!important}
  .btn{display:inline-block;background:#41D067;color:#ffffff!important;text-decoration:none;padding:14px 36px;border-radius:50px;font-weight:700;font-size:15px;margin:8px 0 16px;letter-spacing:.3px}
  .info-box{background:#f8fffe;border:1px solid #d1fae5;border-radius:10px;padding:16px 20px;margin:18px 0}
  .info-box p{margin:5px 0;color:#1a2e1f;font-size:14px;line-height:1.5}
  .info-box strong{color:#182035}
  .order-table{width:100%;border-collapse:collapse;margin:6px 0 20px;font-size:14px;border:1px solid #e9ecef;border-radius:10px;overflow:hidden}
  .order-table td{padding:11px 16px;border-bottom:1px solid #f0f2f5;color:#374151}
  .order-table td:first-child{color:#6b7280;width:42%;font-weight:500;background:#fafbfc}
  .order-table td:last-child{font-weight:600;color:#182035}
  .order-table tr:last-child td{border-bottom:none}
  .section-label{font-size:12px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.8px;margin:24px 0 8px}
  .invoice-table{width:100%;border-collapse:collapse;margin:6px 0 4px;border:1px solid #e9ecef;border-radius:10px;overflow:hidden}
  .invoice-table th{background:#f8fffe;color:#182035;padding:11px 16px;text-align:left;font-size:12px;font-weight:700;text-transform:uppercase;letter-spacing:.5px;border-bottom:2px solid #d1fae5}
  .invoice-table th:last-child{text-align:right}
  .invoice-table td{padding:11px 16px;font-size:14px;color:#374151;border-bottom:1px solid #f0f2f5}
  .invoice-table td:last-child{text-align:right;font-weight:500}
  .invoice-table tr:last-child td{border-bottom:none}
  .invoice-total td{background:#f0fdf4;color:#182035!important;font-size:15px;font-weight:700;padding:13px 16px;border-top:2px solid #d1fae5}
  .divider{border:none;border-top:1px solid #e9ecef;margin:24px 0}
  .footer{background:#f8fafc;padding:22px 40px;text-align:center;border-top:1px solid #e9ecef}
  .footer p{margin:0;color:#9ca3af;font-size:12px;line-height:1.8}
  .footer a{color:#41D067;text-decoration:none;font-weight:500}
  .badge{display:inline-block;background:#d1fae5;color:#065f46;font-size:11px;font-weight:700;padding:3px 10px;border-radius:20px;text-transform:uppercase;letter-spacing:.5px;vertical-align:middle}
  .note{font-size:13px;color:#9ca3af;line-height:1.6;margin:0 0 12px}
</style>
</head>
<body>
<div class="outer">
<div class="wrap">
  <div class="top-bar"></div>
  <div class="header">
    ${logoHtml}
  </div>
  <div class="body">${body}</div>
  <div class="footer">
    <p>&copy; ${new Date().getFullYear()} ${APP_NAME}. All rights reserved.<br>
    <span style="color:#9ca3af">${SITE_URL}</span> &nbsp;&middot;&nbsp; <span style="color:#9ca3af">${SITE_URL}/client-area</span></p>
  </div>
</div>
</div>
</body>
</html>`;
}

/* ─── HTML → plain text converter ───────────────────────────────────── */
function htmlToPlaintext(html) {
    return html
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/p>/gi, '\n\n')
        .replace(/<\/li>/gi, '\n')
        .replace(/<\/tr>/gi, '\n')
        .replace(/<\/td>/gi, '  ')
        .replace(/<\/th>/gi, '  ')
        .replace(/<\/div>/gi, '\n')
        .replace(/<\/h[1-6]>/gi, '\n\n')
        .replace(/<a[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/&middot;/g, '·')
        .replace(/&copy;/g, '©')
        .replace(/[ \t]+/g, ' ')
        .replace(/\n[ \t]+/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
}

/* ─── Core send helper ───────────────────────────────────────────────── */
async function sendViaCio({ to, subject, htmlBody, textBody, replyTo, extraHeaders = {}, disableClickTracking = false }) {
    if (!CIO_API_KEY) throw new Error('CUSTOMERIO_API_KEY is not configured. Add it as an environment secret or switch to SMTP.');
    const plaintext = textBody || htmlToPlaintext(htmlBody || '');
    const payload = {
        to,
        subject,
        from: `${APP_NAME} <noreply@eccohost.com>`,
        ...(replyTo ? { reply_to: replyTo } : {}),
        identifiers: { email: to },
        body: htmlBody,
        plaintext_body: plaintext,
        ...(disableClickTracking ? { disable_click_tracking: true, disable_open_tracking: false } : {}),
        headers: {
            'X-Entity-Ref-ID': `eccohost-${Date.now()}`,
            ...extraHeaders,
        },
    };
    try {
        return await cioRequest('POST', '/v1/send/email', payload);
    } catch (err) {
        if (err.message && err.message.includes('401')) {
            console.error('[Customer.io] Auth failed — ensure CUSTOMERIO_API_KEY is an App API Key from Customer.io → Settings → API Credentials → App API Keys.');
        }
        throw err;
    }
}

async function sendViaSmtp({ to, subject, htmlBody, textBody, replyTo }) {
    const smtp = await getSmtpConfig();
    if (!smtp || !smtp.host || !smtp.user || !smtp.pass) {
        throw new Error('SMTP is not configured. Go to Admin → Settings → Email (SMTP) to set it up.');
    }
    const plaintext = textBody || htmlToPlaintext(htmlBody || '');
    const transporter = nodemailer.createTransport({
        host: smtp.host,
        port: parseInt(smtp.port || '587', 10),
        secure: smtp.port === '465' || smtp.secure === true,
        auth: { user: smtp.user, pass: smtp.pass },
        tls: { rejectUnauthorized: false },
    });
    const fromName = smtp.fromName || APP_NAME;
    const fromEmail = smtp.fromEmail || smtp.user;
    await transporter.sendMail({
        from: `${fromName} <${fromEmail}>`,
        to,
        subject,
        html: htmlBody,
        text: plaintext,
        ...(replyTo ? { replyTo } : {}),
    });
    console.log(`[SMTP] Email sent → ${to} | ${subject}`);
}

export async function sendEmail({ to, subject, htmlBody, textBody, replyTo = null, extraHeaders = {}, disableClickTracking = false }) {
    const provider = await getEmailProvider();
    if (provider === 'smtp') {
        return sendViaSmtp({ to, subject, htmlBody, textBody, replyTo });
    }
    // Default: Customer.io (falls back to SMTP if CIO key not set)
    if (CIO_API_KEY) {
        return sendViaCio({ to, subject, htmlBody, textBody, replyTo, extraHeaders, disableClickTracking });
    }
    // CIO not configured — auto-fallback to SMTP
    console.warn('[Email] CUSTOMERIO_API_KEY not set, falling back to SMTP');
    return sendViaSmtp({ to, subject, htmlBody, textBody, replyTo });
}

/* ─── Welcome email ──────────────────────────────────────────────────── */
export async function sendWelcomeEmail({ name, email }) {
    const logoUrl = await fetchLogoUrl();
    const html = htmlWrap('Welcome to Eccohost', `
      <p>Hi <strong>${name}</strong>,</p>
      <p>Welcome to <strong>${APP_NAME}</strong>! Your account has been created and is ready to use.</p>
      <p>Log in to your client area to manage services, view invoices, and open support tickets.</p>
      <div style="margin:24px 0 28px">
        <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">Access your Client Area:</p>
        <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center">
          <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${SITE_URL}/client-area</span>
        </div>
      </div>
      <hr class="divider">
      <p class="note">If you did not create this account, please contact our support team immediately.</p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Welcome to ${APP_NAME}!`,
        htmlBody: html,
        textBody: `Welcome to ${APP_NAME}, ${name}! Log in at ${SITE_URL}/client-area`,
    });
}

/* ─── Email verification ─────────────────────────────────────────────── */
export async function sendEmailVerificationNotice({ name, email, verificationLink }) {
    const logoUrl = await fetchLogoUrl();
    const html = htmlWrap('Verify Your Email Address', `
      <p>Hi <strong>${name}</strong>,</p>
      <p>Thank you for creating your <strong>${APP_NAME}</strong> account. Click or copy the link below to verify your email address and activate your account.</p>
      <div style="margin:24px 0 28px">
        <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">Verify your email address:</p>
        <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center">
          <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${verificationLink}</span>
        </div>
        <p style="margin:8px 0 0;font-size:12px;color:#9ca3af;text-align:center">Copy and paste the link above into your browser if it is not clickable.</p>
      </div>
      <hr class="divider">
      <p class="note">This link expires in 24 hours. If you did not create an account with ${APP_NAME}, you can safely ignore this email.</p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Verify your email address — ${APP_NAME}`,
        htmlBody: html,
        textBody: `Hi ${name},\n\nPlease verify your email address to activate your ${APP_NAME} account:\n\n${verificationLink}\n\nThis link expires in 24 hours.\n\n— ${APP_NAME} Team`,
    });
}

/* ─── OTP email verification code ────────────────────────────────────── */
export async function sendVerificationCode({ name, email, code }) {
    const logoUrl = await fetchLogoUrl();
    const html = htmlWrap('Your Email Verification Code', `
      <p>Hi <strong>${name}</strong>,</p>
      <p>Use the verification code below to confirm your email address for your <strong>${APP_NAME}</strong> account.</p>
      <div style="text-align:center;margin:32px 0">
        <div style="display:inline-block;background:#f0fdf4;border:2px solid #d1fae5;border-radius:16px;padding:20px 40px">
          <p style="margin:0 0 6px;font-size:13px;color:#6b7280;text-transform:uppercase;letter-spacing:1px;font-weight:600">Verification Code</p>
          <p style="margin:0;font-size:40px;font-weight:900;letter-spacing:10px;color:#182035;font-family:monospace">${code}</p>
        </div>
      </div>
      <hr class="divider">
      <p class="note">This code expires in <strong>10 minutes</strong>. Enter it in the client area to verify your account.</p>
      <p class="note">If you did not request this code, you can safely ignore this email.</p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `${code} — Your ${APP_NAME} verification code`,
        htmlBody: html,
        textBody: `Hi ${name},\n\nYour ${APP_NAME} email verification code is: ${code}\n\nThis code expires in 10 minutes. Enter it in the client area to verify your account.\n\nIf you did not request this, please ignore this email.\n\n— ${APP_NAME} Team`,
    });
}

/* ─── Password reset ─────────────────────────────────────────────────── */
export async function sendPasswordResetEmail({ email, resetLink }) {
    const smtp = await getSmtpConfig();
    const useSmtp = !!(smtp && smtp.host && smtp.user && smtp.pass);
    const logoUrl = await fetchLogoUrl();

    const linkBlock = `<div style="margin:24px 0 28px">
        <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">Click the link below to reset your password:</p>
        <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:16px 20px;word-break:break-all;text-align:center">
          <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${resetLink}</span>
        </div>
        <p style="margin:8px 0 0;font-size:12px;color:#9ca3af;text-align:center">Copy and paste the link above into your browser if it is not clickable.</p>
      </div>`;

    const html = htmlWrap('Reset Your Password', `
      <table cellpadding="0" cellspacing="0" style="margin:0 auto 20px;text-align:center">
        <tr>
          <td style="background:#f0fdf4;border:2px solid #d1fae5;border-radius:50%;width:64px;height:64px;text-align:center;vertical-align:middle">
            <span style="font-size:30px;line-height:64px;display:block">🔒</span>
          </td>
        </tr>
      </table>
      <h2 style="margin:0 0 8px;color:#182035;font-size:22px;font-weight:700;text-align:center">Password Reset Request</h2>
      <p style="text-align:center;color:#6b7280;margin:0 0 24px;font-size:14px">We received a request to reset your password</p>
      <div class="info-box">
        <p style="margin:0;font-size:13px;color:#374151">Account: <strong style="color:#182035">${email}</strong></p>
      </div>
      <p style="color:#374151;font-size:15px;line-height:1.75;margin:20px 0 8px">Use the link below to choose a new password. This link is only valid for <strong>1 hour</strong>.</p>
      ${linkBlock}
      <hr class="divider">
      <p class="note" style="font-size:13px;color:#9ca3af">If you didn't request a password reset, you can safely ignore this email — your password will not change.</p>
    `, logoUrl);

    const textBody = `Password Reset Request\n\nWe received a request to reset the password for: ${email}\n\nClick this link to reset your password (expires in 1 hour):\n${resetLink}\n\nIf you didn't request this, ignore this email — your password won't change.\n\n— ${APP_NAME} Team`;

    if (useSmtp) {
        return sendViaSmtp({ to: email, subject: `Password Reset Request — ${APP_NAME}`, htmlBody: html, textBody });
    }
    return sendViaCio({ to: email, subject: `Password Reset Request — ${APP_NAME}`, htmlBody: html, textBody, disableClickTracking: true });
}

/* ─── Account setup (WHMCS imported clients) ─────────────────────────── */
export async function sendAccountSetupEmail({ email, setupLink }) {
    const smtp = await getSmtpConfig();
    const useSmtp = !!(smtp && smtp.host && smtp.user && smtp.pass);
    const logoUrl = await fetchLogoUrl();

    const linkBlock = `<div style="margin:24px 0 28px">
        <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">Click the link below to activate your account:</p>
        <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:16px 20px;word-break:break-all;text-align:center">
          <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${setupLink}</span>
        </div>
        <p style="margin:8px 0 0;font-size:12px;color:#9ca3af;text-align:center">Copy and paste the link above into your browser if it is not clickable.</p>
      </div>`;

    const html = htmlWrap('Set Up Your Account', `
      <table cellpadding="0" cellspacing="0" style="margin:0 auto 20px;text-align:center">
        <tr>
          <td style="background:#f0fdf4;border:2px solid #d1fae5;border-radius:50%;width:64px;height:64px;text-align:center;vertical-align:middle">
            <span style="font-size:30px;line-height:64px;display:block">🎉</span>
          </td>
        </tr>
      </table>
      <h2 style="margin:0 0 8px;color:#182035;font-size:22px;font-weight:700;text-align:center">Activate Your Account</h2>
      <p style="text-align:center;color:#6b7280;margin:0 0 24px;font-size:14px">Your services are ready — just set a password to get started</p>
      <div class="info-box">
        <p style="margin:0;font-size:13px;color:#374151">Account: <strong style="color:#182035">${email}</strong></p>
      </div>
      <p style="color:#374151;font-size:15px;line-height:1.75;margin:20px 0 8px">Your ${APP_NAME} account has been set up with your existing services and order history. Use the link below to create your password and access your client area.</p>
      ${linkBlock}
      <hr class="divider">
      <p class="note" style="font-size:13px;color:#9ca3af">This activation link expires in <strong>24 hours</strong>. If you didn't request this, you can safely ignore this email.</p>
    `, logoUrl);

    const textBody = `Activate Your ${APP_NAME} Account\n\nYour account has been set up with your existing services. Click the link below to create your password and access the client area (expires in 24 hours):\n\n${setupLink}\n\nIf you didn't request this, ignore this email.\n\n— ${APP_NAME} Team`;

    if (useSmtp) {
        return sendViaSmtp({ to: email, subject: `Activate Your ${APP_NAME} Account`, htmlBody: html, textBody });
    }
    return sendViaCio({ to: email, subject: `Activate Your ${APP_NAME} Account`, htmlBody: html, textBody, disableClickTracking: true });
}

/* ─── Plan category display name ─────────────────────────────────────── */
function categoryLabel(planType) {
    const map = {
        shared: 'Shared Hosting',
        cloud: 'Cloud Hosting',
        vps: 'VPS',
        wordpress: 'WordPress Hosting',
        reseller: 'Reseller Hosting',
        domain: 'Domain Registration',
    };
    if (!planType) return '';
    return map[planType.toLowerCase()] || planType;
}

/* ─── Order confirmation ─────────────────────────────────────────────── */
const CURRENCY_SYMBOLS = { PKR: 'Rs ', USD: '$', GBP: '£', EUR: '€', AED: 'AED ', INR: '₹', CAD: 'C$', AUD: 'A$' };
function currencySymbol(code) { return CURRENCY_SYMBOLS[code] ?? (code + ' '); }
function fmtAmt(amount, sym) {
    const n = parseFloat(amount);
    if (isNaN(n)) return sym + '0.00';
    return n >= 0 ? sym + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '-' + sym + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export async function sendNewOrderEmail({ name, email, orderNumber, planName, planType, domain, domainAction, total, invoiceNumber, items, currency = 'PKR' }) {
    const logoUrl = await fetchLogoUrl();
    const sym = currencySymbol(currency);
    const isDomainOnly = planType === 'domain' || (typeof planName === 'string' && planName.startsWith('Domain:'));
    const catLabel = categoryLabel(planType);
    const productService = catLabel && planName
        ? `${catLabel} - ${planName}`
        : (planName || catLabel || '—');

    const domainActionLabel = domainAction === 'register' ? 'New Registration'
        : domainAction === 'transfer' ? 'Domain Transfer'
        : domainAction === 'use-existing' ? 'Using Existing Domain'
        : null;

    const paymentRows = Array.isArray(items) && items.length > 0
        ? items.map(it => `<tr><td>${it.description}</td><td style="text-align:right">${fmtAmt(it.amount, sym)}</td></tr>`).join('')
        : '';

    const html = htmlWrap('Order Confirmation', `
      <p>Hi <strong>${name}</strong>,</p>
      <p>Thank you for placing your order. We have received your order and will be processing it shortly.</p>
      <p>The details of the order are below:</p>

      <table class="order-table">
        <tbody>
          <tr><td>Order Number</td><td>${orderNumber}</td></tr>
          <tr><td>Product / Service</td><td>${productService}</td></tr>
          ${domain ? `<tr><td>Domain</td><td>${domain}</td></tr>` : ''}
          ${domainActionLabel ? `<tr><td>Domain Action</td><td>${domainActionLabel}</td></tr>` : ''}
          ${invoiceNumber ? `<tr><td>Invoice Number</td><td>${invoiceNumber}</td></tr>` : ''}
        </tbody>
      </table>

      <p class="section-label">Payment Summary</p>
      <table class="invoice-table">
        <thead><tr><th>Description</th><th>Amount</th></tr></thead>
        <tbody>
          ${paymentRows}
          <tr class="invoice-total">
            <td><strong>Total Due</strong></td>
            <td><strong>${fmtAmt(total || 0, sym)}</strong></td>
          </tr>
        </tbody>
      </table>

      <div style="margin:24px 0 28px">
        <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">View your account:</p>
        <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center">
          <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${SITE_URL}/client-area</span>
        </div>
      </div>
      <hr class="divider">
      <p class="note">You will receive an email from us shortly once your account has been set up.</p>
      <p class="note">Please quote your order reference number <strong>${orderNumber}</strong> if you wish to contact us about this order.</p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Order Confirmation #${orderNumber} — ${APP_NAME}`,
        htmlBody: html,
        textBody: `Hi ${name},\n\nThank you for your order. We have received order ${orderNumber} and will be processing it shortly.\n\nProduct: ${productService}\n${domain ? `Domain: ${domain}\n` : ''}${domainActionLabel ? `Domain Action: ${domainActionLabel}\n` : ''}Total: ${fmtAmt(total || 0, sym)}\n\nPlease quote ${orderNumber} when contacting us.\n\nView your account at ${SITE_URL}/client-area\n\n— ${APP_NAME} Team`,
    });
}

/* ─── Invoice email ──────────────────────────────────────────────────── */
export async function sendInvoiceEmail({ name, email, invoiceNumber, orderNumber, planName, planType, domain, domainAction, items, total, dueDate, paymentMethods, clientPhone, clientCompany, clientAddress, clientCity, clientCountry, currency = 'PKR' }) {
    const logoUrl = await fetchLogoUrl();
    const sym = currencySymbol(currency);
    const isDomainOnly = planType === 'domain';
    const catLabel = categoryLabel(planType);
    const productService = catLabel && planName
        ? `${catLabel} — ${planName}`
        : (planName || catLabel || null);

    const domainActionLabel = domainAction === 'register' ? 'New Registration'
        : domainAction === 'transfer' ? 'Domain Transfer'
        : domainAction === 'use-existing' ? 'Using Existing Domain'
        : null;

    const issueDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
    const totalFmt = fmtAmt(total || 0, sym);

    const itemsHtml = Array.isArray(items) && items.length > 0
        ? items.map(it => `
            <tr>
              <td style="padding:13px 16px;font-size:14px;color:#374151;border-bottom:1px solid #f0f2f5">${it.description}</td>
              <td style="padding:13px 16px;font-size:14px;color:#182035;font-weight:600;text-align:right;border-bottom:1px solid #f0f2f5">${fmtAmt(it.amount, sym)}</td>
            </tr>`).join('')
        : `<tr><td style="padding:13px 16px;font-size:14px;color:#6b7280;border-bottom:1px solid #f0f2f5" colspan="2">No items listed</td></tr>`;

    const logoHtml = buildLogoHtml(logoUrl);

    const billToLines = [
        clientCompany ? `<div style="color:#374151;font-size:14px;line-height:1.8">${clientCompany}</div>` : '',
        `<div style="color:#374151;font-size:14px;line-height:1.8;font-weight:600">${name}</div>`,
        `<div style="color:#6b7280;font-size:13px;line-height:1.8">${email}</div>`,
        clientPhone ? `<div style="color:#6b7280;font-size:13px;line-height:1.8">${clientPhone}</div>` : '',
        clientAddress ? `<div style="color:#6b7280;font-size:13px;line-height:1.8;margin-top:4px">${clientAddress}</div>` : '',
        (clientCity || clientCountry) ? `<div style="color:#6b7280;font-size:13px;line-height:1.8">${[clientCity, clientCountry].filter(Boolean).join(', ')}</div>` : '',
    ].filter(Boolean).join('');

    // Support both legacy string[] and new object[] payment methods
    function renderPaymentMethods(methods) {
        if (!Array.isArray(methods) || methods.length === 0) return '';
        // If it's an array of strings (legacy), render simple list
        if (typeof methods[0] === 'string') {
            return `<table width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px">
              <tr><td style="background:#f8fffe;border:1px solid #d1fae5;border-radius:10px;padding:14px 18px">
                <div style="font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.8px;margin-bottom:6px">Accepted Payment Methods</div>
                <div style="font-size:13px;color:#374151">${methods.join(' &nbsp;&bull;&nbsp; ')}</div>
              </td></tr></table>`;
        }
        // Array of payment method objects — render full details
        const methodCards = methods.map(m => {
            const rows = [
                m.accountName ? `<tr><td style="padding:5px 0;font-size:12px;color:#9ca3af;width:38%;padding-right:12px">Account Name</td><td style="padding:5px 0;font-size:13px;color:#182035;font-weight:600">${m.accountName}</td></tr>` : '',
                m.accountNumber ? `<tr><td style="padding:5px 0;font-size:12px;color:#9ca3af;padding-right:12px">Account / Number</td><td style="padding:5px 0;font-size:13px;color:#182035;font-weight:600;letter-spacing:0.3px">${m.accountNumber}</td></tr>` : '',
                m.iban ? `<tr><td style="padding:5px 0;font-size:12px;color:#9ca3af;padding-right:12px">IBAN</td><td style="padding:5px 0;font-size:13px;color:#182035;font-weight:600;letter-spacing:0.3px">${m.iban}</td></tr>` : '',
                m.swift ? `<tr><td style="padding:5px 0;font-size:12px;color:#9ca3af;padding-right:12px">SWIFT / BIC</td><td style="padding:5px 0;font-size:13px;color:#182035;font-weight:600">${m.swift}</td></tr>` : '',
            ].filter(Boolean).join('');
            return `
              <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:12px;border:1px solid #e5f9ed;border-radius:10px;overflow:hidden">
                <tr><td style="background:#f0fdf4;padding:10px 16px;border-bottom:1px solid #e5f9ed">
                  <table width="100%" cellpadding="0" cellspacing="0"><tr>
                    <td style="font-size:13px;font-weight:700;color:#182035">${m.name || 'Payment Method'}</td>
                    ${m.type ? `<td style="text-align:right"><span style="font-size:10px;font-weight:700;color:#065f46;background:#d1fae5;padding:3px 9px;border-radius:20px;text-transform:uppercase;letter-spacing:.5px">${m.type}</span></td>` : ''}
                  </tr></table>
                </td></tr>
                <tr><td style="padding:12px 16px;background:#ffffff">
                  <table width="100%" cellpadding="0" cellspacing="0">${rows}</table>
                  ${m.instructions ? `<div style="margin-top:8px;padding-top:8px;border-top:1px solid #f0f2f5;font-size:12px;color:#6b7280;line-height:1.6">${m.instructions}</div>` : ''}
                </td></tr>
              </table>`;
        }).join('');
        return `<div style="margin-top:20px">
          <div style="font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.8px;margin-bottom:10px">How to Pay</div>
          ${methodCards}
        </div>`;
    }
    const paymentMethodsHtml = renderPaymentMethods(paymentMethods);

    const invoiceHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Invoice #${invoiceNumber}</title>
</head>
<body style="margin:0;padding:0;background:#f0f4f8;font-family:'Segoe UI',Helvetica,Arial,sans-serif">
<div style="padding:32px 16px 48px">
<div style="max-width:620px;margin:0 auto">

  <!-- Top accent bar -->
  <div style="height:5px;background:linear-gradient(90deg,#41D067 0%,#2DB851 100%);border-radius:12px 12px 0 0"></div>

  <!-- Main card -->
  <div style="background:#ffffff;border-radius:0 0 16px 16px;overflow:hidden;box-shadow:0 2px 16px rgba(24,32,53,.10)">

    <!-- Invoice Header: Logo left, INVOICE badge right -->
    <table width="100%" cellpadding="0" cellspacing="0" style="border-bottom:1px solid #f0f2f5">
      <tr>
        <td style="padding:28px 32px 24px;vertical-align:middle">
          ${logoHtml}
        </td>
        <td style="padding:28px 32px 24px;vertical-align:top;text-align:right">
          <div style="font-size:28px;font-weight:900;color:#182035;letter-spacing:-1px;line-height:1">INVOICE</div>
          <div style="margin-top:8px;display:inline-block;background:#d1fae5;color:#065f46;font-size:11px;font-weight:700;padding:4px 12px;border-radius:20px;text-transform:uppercase;letter-spacing:.5px">Pending Payment</div>
        </td>
      </tr>
    </table>

    <!-- Bill To + Invoice Details -->
    <table width="100%" cellpadding="0" cellspacing="0" style="border-bottom:1px solid #f0f2f5">
      <tr>
        <!-- Bill To -->
        <td style="padding:24px 32px;vertical-align:top;width:50%;border-right:1px solid #f0f2f5">
          <div style="font-size:10px;font-weight:700;color:#41D067;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px">Billed To</div>
          ${billToLines}
        </td>
        <!-- Invoice Meta -->
        <td style="padding:24px 32px;vertical-align:top;width:50%">
          <div style="font-size:10px;font-weight:700;color:#41D067;text-transform:uppercase;letter-spacing:1px;margin-bottom:10px">Invoice Details</div>
          <table cellpadding="0" cellspacing="0">
            <tr>
              <td style="font-size:12px;color:#9ca3af;padding-bottom:6px;padding-right:16px;white-space:nowrap">Invoice No.</td>
              <td style="font-size:13px;color:#182035;font-weight:700;padding-bottom:6px">${invoiceNumber}</td>
            </tr>
            ${orderNumber ? `<tr>
              <td style="font-size:12px;color:#9ca3af;padding-bottom:6px;padding-right:16px;white-space:nowrap">Order No.</td>
              <td style="font-size:13px;color:#182035;font-weight:600;padding-bottom:6px">${orderNumber}</td>
            </tr>` : ''}
            <tr>
              <td style="font-size:12px;color:#9ca3af;padding-bottom:6px;padding-right:16px;white-space:nowrap">Issue Date</td>
              <td style="font-size:13px;color:#374151;padding-bottom:6px">${issueDate}</td>
            </tr>
            ${dueDate ? `<tr>
              <td style="font-size:12px;color:#9ca3af;padding-bottom:6px;padding-right:16px;white-space:nowrap">Due Date</td>
              <td style="font-size:13px;color:#374151;padding-bottom:6px">${dueDate}</td>
            </tr>` : ''}
            ${productService ? `<tr>
              <td style="font-size:12px;color:#9ca3af;padding-bottom:6px;padding-right:16px;white-space:nowrap">Service</td>
              <td style="font-size:13px;color:#374151;padding-bottom:6px">${productService}</td>
            </tr>` : ''}
            ${domain ? `<tr>
              <td style="font-size:12px;color:#9ca3af;padding-bottom:6px;padding-right:16px;white-space:nowrap">Domain</td>
              <td style="font-size:13px;color:#374151;padding-bottom:6px">${domain}</td>
            </tr>` : ''}
            ${domainActionLabel ? `<tr>
              <td style="font-size:12px;color:#9ca3af;padding-bottom:0;padding-right:16px;white-space:nowrap">Domain Action</td>
              <td style="font-size:13px;color:#374151;padding-bottom:0">${domainActionLabel}</td>
            </tr>` : ''}
          </table>
        </td>
      </tr>
    </table>

    <!-- Line Items -->
    <div style="padding:24px 32px 0">
      <div style="font-size:10px;font-weight:700;color:#41D067;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px">Items &amp; Services</div>
      <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e9ecef;border-radius:10px;overflow:hidden">
        <thead>
          <tr style="background:#f8fffe">
            <th style="padding:11px 16px;font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.5px;text-align:left;border-bottom:2px solid #d1fae5">Description</th>
            <th style="padding:11px 16px;font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.5px;text-align:right;border-bottom:2px solid #d1fae5">Amount</th>
          </tr>
        </thead>
        <tbody>
          ${itemsHtml}
        </tbody>
      </table>
    </div>

    <!-- Total -->
    <div style="padding:0 32px 8px">
      <table width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="padding:0 16px;text-align:right">
            <table cellpadding="0" cellspacing="0" style="margin-left:auto">
              <tr>
                <td style="padding:16px 32px 4px 0;font-size:13px;color:#6b7280">Subtotal</td>
                <td style="padding:16px 0 4px;font-size:13px;color:#374151;text-align:right;min-width:80px">${totalFmt}</td>
              </tr>
              <tr>
                <td colspan="2" style="padding:0 0 12px"><div style="border-top:1px solid #e9ecef;margin-top:8px"></div></td>
              </tr>
              <tr>
                <td style="padding:0 32px 0 0;font-size:16px;font-weight:800;color:#182035">Total Due</td>
                <td style="font-size:20px;font-weight:900;color:#41D067;text-align:right">${totalFmt}</td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </div>

    <!-- Payment methods -->
    <div style="padding:8px 32px 0">
      ${paymentMethodsHtml}
    </div>

    <!-- CTA -->
    <div style="padding:28px 32px">
      <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">Log in to your Client Area to view and pay this invoice:</p>
      <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center">
        <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${SITE_URL}/client-area</span>
      </div>
    </div>

    <!-- Note -->
    <div style="margin:0 32px 0;background:#fffbeb;border:1px solid #fde68a;border-radius:10px;padding:14px 18px">
      <p style="margin:0;font-size:13px;color:#92400e;line-height:1.6">
        <strong>Payment reminder:</strong> Please pay by <strong>${dueDate || 'the due date'}</strong> to avoid any service interruption. Quote reference <strong>${invoiceNumber}</strong> when contacting us about this invoice.
      </p>
    </div>

    <!-- Footer -->
    <div style="background:#f8fafc;padding:22px 32px;text-align:center;border-top:1px solid #e9ecef;margin-top:24px;border-radius:0 0 16px 16px">
      <p style="margin:0;color:#9ca3af;font-size:12px;line-height:1.8">
        &copy; ${new Date().getFullYear()} ${APP_NAME}. All rights reserved.<br>
        <span style="color:#9ca3af">${SITE_URL}</span>
        &nbsp;&middot;&nbsp;
        <span style="color:#9ca3af">${SITE_URL}/client-area</span>
      </p>
    </div>

  </div>
</div>
</div>
</body>
</html>`;

    return sendEmail({
        to: email,
        subject: `Invoice #${invoiceNumber} from ${APP_NAME} — ${totalFmt} Due`,
        htmlBody: invoiceHtml,
        textBody: `Hi ${name},\n\nInvoice #${invoiceNumber}${orderNumber ? ` (Order ${orderNumber})` : ''}\n${productService ? `Service: ${productService}\n` : ''}${domain ? `Domain: ${domain}\n` : ''}${domainActionLabel ? `Domain Action: ${domainActionLabel}\n` : ''}Issue Date: ${issueDate}\nDue: ${dueDate || 'Upon receipt'}\nTotal: ${totalFmt}\n\nPay at ${SITE_URL}/client-area\n\nRef: ${invoiceNumber}\n\n— ${APP_NAME} Team`,
    });
}

/* ─── EPP / Authorization Code email ────────────────────────────────── */
export async function sendEppCodeEmail({ name, email, domain, eppCode }) {
    const logoUrl = await fetchLogoUrl();
    const html = htmlWrap('Your EPP / Authorization Code', `
      <p class="greeting">Hi <strong>${name}</strong>,</p>
      <p>As requested, here is the EPP (Authorization) Code for your domain. You will need this code to transfer your domain to another registrar.</p>

      <p class="section-label">Domain</p>
      <div class="info-box">
        <p style="margin:0;font-size:17px;font-weight:700;color:#182035;letter-spacing:.3px">${domain}</p>
      </div>

      <p class="section-label">Authorization Code</p>
      <div style="text-align:center;margin:12px 0 24px">
        <div style="display:inline-block;background:#1e293b;color:#f8fafc;font-family:'Courier New',Courier,monospace;font-size:22px;font-weight:700;letter-spacing:4px;padding:20px 36px;border-radius:12px;word-break:break-all">${eppCode}</div>
      </div>

      <div class="info-box" style="background:#fff7ed;border-color:#fed7aa">
        <p style="margin:0;font-size:13px;color:#9a3412;line-height:1.7"><strong>⚠ Keep this code confidential.</strong> Only share it with your new registrar during the transfer process. Anyone with this code can initiate a domain transfer away from Eccohost.</p>
      </div>

      <hr class="divider">
      <p class="note">If you did not request this code, please contact our support team immediately and generate a new EPP code from your client area to invalidate this one.</p>
      <div style="margin:20px 0">
        <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center">
          <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${SITE_URL}/client-area</span>
        </div>
      </div>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Your EPP Authorization Code — ${domain}`,
        htmlBody: html,
        textBody: `Hi ${name},\n\nYour EPP / Authorization Code for ${domain}:\n\n  ${eppCode}\n\nKeep this code confidential. Only share it with your new registrar during a domain transfer.\n\nIf you did not request this, contact support immediately.\n\n— ${APP_NAME} Team`,
    });
}

/* ─── Hosting account info ───────────────────────────────────────────── */
export async function sendNewAccountInfoEmail({ name, email, cpanelUsername, cpanelPassword, domain, serverHostname, nameservers, planName, cpanelUrl }) {
    const logoUrl = await fetchLogoUrl();
    const logoHtml = buildLogoHtml(logoUrl);

    const nsList = typeof nameservers === 'string'
        ? nameservers.split(',').map(n => n.trim()).filter(Boolean)
        : (Array.isArray(nameservers) ? nameservers : []);

    const resolvedCpanelUrl = cpanelUrl || (serverHostname ? `https://${serverHostname}:2083` : null);

    function credRow(icon, label, value, mono = false) {
        if (!value) return '';
        return `
        <tr>
          <td style="padding:12px 16px;vertical-align:top;width:38%;background:#fafbfc;border-bottom:1px solid #f0f2f5">
            <div style="display:flex;align-items:center;gap:8px">
              <span style="width:22px;height:22px;background:#e8faf0;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;color:#41D067;flex-shrink:0">
                <i class="fas ${icon}"></i>
              </span>
              <span style="font-size:12px;font-weight:600;color:#6b7280">${label}</span>
            </div>
          </td>
          <td style="padding:12px 16px;border-bottom:1px solid #f0f2f5">
            ${mono
                ? `<code style="background:#f0fdf4;border:1px solid #d1fae5;padding:4px 10px;border-radius:6px;font-size:13px;color:#182035;font-weight:700;letter-spacing:.5px;word-break:break-all">${value}</code>`
                : `<span style="font-size:14px;color:#182035;font-weight:600">${value}</span>`
            }
          </td>
        </tr>`;
    }

    const nsRowsHtml = nsList.length > 0
        ? nsList.map((ns, i) => credRow('fa-server', `Nameserver ${i + 1}`, ns, true)).join('')
        : '';

    const accountHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Your Hosting Account is Ready</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
</head>
<body style="margin:0;padding:0;background:#f0f4f8;font-family:'Segoe UI',Helvetica,Arial,sans-serif">
<div style="padding:32px 16px 48px">
<div style="max-width:600px;margin:0 auto">

  <div style="height:5px;background:linear-gradient(90deg,#41D067 0%,#2DB851 100%);border-radius:12px 12px 0 0"></div>
  <div style="background:#ffffff;border-radius:0 0 16px 16px;overflow:hidden;box-shadow:0 2px 16px rgba(24,32,53,.10)">

    <!-- Header -->
    <div style="padding:24px 32px 20px;border-bottom:1px solid #f0f2f5;text-align:center">
      ${logoHtml}
    </div>

    <!-- Hero Banner -->
    <div style="background:linear-gradient(135deg,#f0fdf4 0%,#dcfce7 100%);border-bottom:1px solid #d1fae5;padding:24px 32px;text-align:center">
      <div style="width:52px;height:52px;background:#41D067;border-radius:50%;margin:0 auto 12px;display:flex;align-items:center;justify-content:center;font-size:22px;color:#fff;line-height:52px">
        ✓
      </div>
      <h1 style="margin:0 0 6px;font-size:22px;font-weight:800;color:#182035;letter-spacing:-0.3px">Your hosting account is ready!</h1>
      <p style="margin:0;font-size:14px;color:#4b7a5b;line-height:1.6">
        Hi <strong>${name}</strong>, your ${planName ? `<strong>${planName}</strong> ` : ''}hosting account for <strong>${domain || 'your domain'}</strong> has been activated and is ready to use.
      </p>
    </div>

    <!-- Credentials -->
    <div style="padding:24px 32px 8px">
      <div style="font-size:10px;font-weight:700;color:#41D067;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px">Account Credentials</div>
      <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e9ecef;border-radius:10px;overflow:hidden">
        <tbody>
          ${credRow('fa-globe', 'Primary Domain', domain)}
          ${credRow('fa-box', 'Hosting Package', planName)}
          ${resolvedCpanelUrl ? credRow('fa-external-link-alt', 'cPanel Login URL', resolvedCpanelUrl, true) : ''}
          ${credRow('fa-user', 'cPanel Username', cpanelUsername, true)}
          ${credRow('fa-lock', 'cPanel Password', cpanelPassword, true)}
          ${credRow('fa-hdd', 'Server Hostname', serverHostname)}
          ${nsRowsHtml}
        </tbody>
      </table>
    </div>

    <!-- Nameservers callout if present -->
    ${nsList.length > 0 ? `
    <div style="margin:8px 32px 0;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:14px 18px">
      <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#1e40af;text-transform:uppercase;letter-spacing:.5px">
        <i class="fas fa-info-circle"></i> Point your domain to us
      </p>
      <p style="margin:0;font-size:13px;color:#1d4ed8;line-height:1.6">
        If you registered your domain elsewhere, log in to your domain registrar and update the nameservers to:<br>
        ${nsList.map(ns => `<strong>${ns}</strong>`).join(' &nbsp;and&nbsp; ')}
      </p>
    </div>` : ''}

    <!-- Getting Started Steps -->
    <div style="padding:24px 32px 8px">
      <div style="font-size:10px;font-weight:700;color:#41D067;text-transform:uppercase;letter-spacing:1px;margin-bottom:16px">Getting Started</div>

      <table width="100%" cellpadding="0" cellspacing="0">
        <tr>
          <td style="vertical-align:top;padding-bottom:16px">
            <table cellpadding="0" cellspacing="0">
              <tr>
                <td style="vertical-align:top;padding-right:14px">
                  <div style="width:28px;height:28px;background:#41D067;border-radius:50%;text-align:center;line-height:28px;font-size:13px;font-weight:800;color:#fff;flex-shrink:0">1</div>
                </td>
                <td style="vertical-align:top">
                  <p style="margin:0 0 3px;font-size:14px;font-weight:700;color:#182035">Log in to cPanel</p>
                  <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6">Visit your Client Area, open your service, and click <strong>Login to cPanel</strong> — or go directly to your cPanel URL above using the username and password provided.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="vertical-align:top;padding-bottom:16px">
            <table cellpadding="0" cellspacing="0">
              <tr>
                <td style="vertical-align:top;padding-right:14px">
                  <div style="width:28px;height:28px;background:#41D067;border-radius:50%;text-align:center;line-height:28px;font-size:13px;font-weight:800;color:#fff;flex-shrink:0">2</div>
                </td>
                <td style="vertical-align:top">
                  <p style="margin:0 0 3px;font-size:14px;font-weight:700;color:#182035">Upload your website files</p>
                  <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6">In cPanel, open <strong>File Manager</strong> → <strong>public_html</strong> and upload your website files there. You can also use FTP with the credentials from cPanel's FTP Accounts section.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="vertical-align:top;padding-bottom:16px">
            <table cellpadding="0" cellspacing="0">
              <tr>
                <td style="vertical-align:top;padding-right:14px">
                  <div style="width:28px;height:28px;background:#41D067;border-radius:50%;text-align:center;line-height:28px;font-size:13px;font-weight:800;color:#fff;flex-shrink:0">3</div>
                </td>
                <td style="vertical-align:top">
                  <p style="margin:0 0 3px;font-size:14px;font-weight:700;color:#182035">Create a database (if needed)</p>
                  <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6">Installing WordPress or another CMS? Go to <strong>MySQL Databases</strong> in cPanel to create a database and user, then run your installer. Or use <strong>Softaculous</strong> for one-click installs.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <tr>
          <td style="vertical-align:top;padding-bottom:4px">
            <table cellpadding="0" cellspacing="0">
              <tr>
                <td style="vertical-align:top;padding-right:14px">
                  <div style="width:28px;height:28px;background:#41D067;border-radius:50%;text-align:center;line-height:28px;font-size:13px;font-weight:800;color:#fff;flex-shrink:0">4</div>
                </td>
                <td style="vertical-align:top">
                  <p style="margin:0 0 3px;font-size:14px;font-weight:700;color:#182035">Set up your email addresses</p>
                  <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6">Create professional email addresses like <em>you@${domain || 'yourdomain.com'}</em> under <strong>Email Accounts</strong> in cPanel. Configure your mail client using the settings shown in <strong>Email Configuration</strong>.</p>
                </td>
              </tr>
            </table>
          </td>
        </tr>
      </table>
    </div>

    <!-- CTA -->
    <div style="padding:20px 32px 28px">
      <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">Access your Client Area:</p>
      <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center;margin-bottom:12px">
        <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${SITE_URL}/client-area</span>
      </div>
      ${resolvedCpanelUrl ? `<p style="font-weight:600;color:#182035;margin:8px 0 8px;font-size:14px;text-align:center">Or open cPanel directly:</p>
      <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center">
        <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${resolvedCpanelUrl}</span>
      </div>` : ''}
    </div>

    <!-- Security reminder -->
    <div style="margin:0 32px 24px;background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:14px 18px">
      <p style="margin:0;font-size:13px;color:#9a3412;line-height:1.6">
        <strong>Security reminder:</strong> Keep your credentials private. We recommend changing your cPanel password after your first login. Never share your password via email or chat.
      </p>
    </div>

    <!-- Footer -->
    <div style="background:#f8fafc;padding:20px 32px;text-align:center;border-top:1px solid #e9ecef;border-radius:0 0 16px 16px">
      <p style="margin:0;color:#9ca3af;font-size:12px;line-height:1.8">
        &copy; ${new Date().getFullYear()} ${APP_NAME}. All rights reserved.<br>
        <span style="color:#9ca3af">${SITE_URL}</span>
        &nbsp;&middot;&nbsp;
        <span style="color:#9ca3af">${SITE_URL}/client-area</span>
        &nbsp;&middot;&nbsp;
        Need help? <a href="mailto:support@eccohost.com" style="color:#41D067;text-decoration:none;font-weight:500">Contact Support</a>
      </p>
    </div>

  </div>
</div>
</div>
</body>
</html>`;

    return sendEmail({
        to: email,
        subject: `Your Hosting Account is Ready — ${APP_NAME}`,
        htmlBody: accountHtml,
        textBody: `Hi ${name},\n\nYour${planName ? ` ${planName}` : ''} hosting account for ${domain || 'your domain'} is now active!\n\n--- Account Credentials ---\nDomain: ${domain || '—'}\n${planName ? `Package: ${planName}\n` : ''}${resolvedCpanelUrl ? `cPanel URL: ${resolvedCpanelUrl}\n` : ''}Username: ${cpanelUsername || '—'}\nPassword: ${cpanelPassword || '—'}\nServer: ${serverHostname || '—'}\n${nsList.length > 0 ? `Nameservers: ${nsList.join(', ')}\n` : ''}\n--- Getting Started ---\n1. Log in to cPanel via your Client Area or directly at your cPanel URL.\n2. Upload website files to public_html via File Manager or FTP.\n3. Create a MySQL database if installing WordPress or a CMS.\n4. Set up email addresses under Email Accounts in cPanel.\n\nSecurity: Please change your cPanel password after your first login.\n\nLog in at ${SITE_URL}/client-area\n\n— ${APP_NAME} Team`,
    });
}

export async function sendResellerAccountInfoEmail({ name, email, cpanelUsername, cpanelPassword, domain, serverHostname, nameservers, planName, cpanelUrl }) {
    const logoUrl = await fetchLogoUrl();
    const logoHtml = buildLogoHtml(logoUrl);

    const nsList = typeof nameservers === 'string'
        ? nameservers.split(',').map(n => n.trim()).filter(Boolean)
        : (Array.isArray(nameservers) ? nameservers : []);

    const whmUrl = cpanelUrl
        ? cpanelUrl.replace(':2083', ':2086').replace(':2082', ':2086')
        : (serverHostname ? `https://${serverHostname}:2086` : null);

    const cpanelLoginUrl = cpanelUrl || (serverHostname ? `https://${serverHostname}:2083` : null);

    function credRow(icon, label, value, mono = false) {
        if (!value) return '';
        return `
        <tr>
          <td style="padding:12px 16px;vertical-align:top;width:38%;background:#fafbfc;border-bottom:1px solid #f0f2f5">
            <div style="display:flex;align-items:center;gap:8px">
              <span style="width:22px;height:22px;background:#f0e8ff;border-radius:6px;display:inline-flex;align-items:center;justify-content:center;font-size:11px;color:#7c3aed;flex-shrink:0">
                <i class="fas ${icon}"></i>
              </span>
              <span style="font-size:12px;font-weight:600;color:#6b7280">${label}</span>
            </div>
          </td>
          <td style="padding:12px 16px;border-bottom:1px solid #f0f2f5">
            ${mono
                ? `<code style="background:#f5f3ff;border:1px solid #ddd6fe;padding:4px 10px;border-radius:6px;font-size:13px;color:#182035;font-weight:700;letter-spacing:.5px;word-break:break-all">${value}</code>`
                : `<span style="font-size:14px;color:#182035;font-weight:600">${value}</span>`
            }
          </td>
        </tr>`;
    }

    const nsRowsHtml = nsList.length > 0
        ? nsList.map((ns, i) => credRow('fa-server', `Nameserver ${i + 1}`, ns, true)).join('')
        : '';

    const resellerHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Your Reseller Hosting Account is Ready</title>
<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css">
</head>
<body style="margin:0;padding:0;background:#f0f4f8;font-family:'Segoe UI',Helvetica,Arial,sans-serif">
<div style="padding:32px 16px 48px">
<div style="max-width:600px;margin:0 auto">

  <div style="height:5px;background:linear-gradient(90deg,#7c3aed 0%,#6d28d9 100%);border-radius:12px 12px 0 0"></div>
  <div style="background:#ffffff;border-radius:0 0 16px 16px;overflow:hidden;box-shadow:0 2px 16px rgba(24,32,53,.10)">

    <div style="padding:24px 32px 20px;border-bottom:1px solid #f0f2f5;text-align:center">
      ${logoHtml}
    </div>

    <div style="background:linear-gradient(135deg,#f5f3ff 0%,#ede9fe 100%);border-bottom:1px solid #ddd6fe;padding:24px 32px;text-align:center">
      <div style="width:52px;height:52px;background:#7c3aed;border-radius:50%;margin:0 auto 12px;display:flex;align-items:center;justify-content:center;font-size:22px;color:#fff;line-height:52px">
        ✓
      </div>
      <h1 style="margin:0 0 6px;font-size:22px;font-weight:800;color:#182035;letter-spacing:-0.3px">Your Reseller Hosting Account is Ready!</h1>
      <p style="margin:0;font-size:14px;color:#5b21b6;line-height:1.6">
        Hi <strong>${name}</strong>, your${planName ? ` <strong>${planName}</strong>` : ''} reseller hosting account for <strong>${domain || 'your domain'}</strong> has been activated. You now have full WHM access to create and manage hosting accounts for your clients.
      </p>
    </div>

    <div style="background:#7c3aed;padding:12px 32px;text-align:center">
      <p style="margin:0;font-size:12px;font-weight:700;color:#fff;text-transform:uppercase;letter-spacing:1.5px">⚡ Reseller Hosting — You're in Control</p>
    </div>

    <div style="padding:24px 32px 8px">
      <div style="font-size:10px;font-weight:700;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin-bottom:12px">WHM &amp; cPanel Credentials</div>
      <table width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e9ecef;border-radius:10px;overflow:hidden">
        <tbody>
          ${credRow('fa-globe', 'Primary Domain', domain)}
          ${credRow('fa-box', 'Reseller Package', planName)}
          ${whmUrl ? credRow('fa-crown', 'WHM Login URL', whmUrl, true) : ''}
          ${cpanelLoginUrl ? credRow('fa-external-link-alt', 'cPanel Login URL', cpanelLoginUrl, true) : ''}
          ${credRow('fa-user', 'Username', cpanelUsername, true)}
          ${credRow('fa-lock', 'Password', cpanelPassword, true)}
          ${credRow('fa-hdd', 'Server Hostname', serverHostname)}
          ${nsRowsHtml}
        </tbody>
      </table>
    </div>

    ${nsList.length > 0 ? `
    <div style="margin:8px 32px 0;background:#eff6ff;border:1px solid #bfdbfe;border-radius:10px;padding:14px 18px">
      <p style="margin:0 0 6px;font-size:12px;font-weight:700;color:#1e40af;text-transform:uppercase;letter-spacing:.5px">
        <i class="fas fa-info-circle"></i> Point your domain to us
      </p>
      <p style="margin:0;font-size:13px;color:#1d4ed8;line-height:1.6">
        Update your domain's nameservers to:<br>
        ${nsList.map(ns => `<strong>${ns}</strong>`).join(' &nbsp;and&nbsp; ')}
      </p>
    </div>` : ''}

    <div style="padding:24px 32px 8px">
      <div style="font-size:10px;font-weight:700;color:#7c3aed;text-transform:uppercase;letter-spacing:1px;margin-bottom:16px">Getting Started as a Reseller</div>
      <table width="100%" cellpadding="0" cellspacing="0">
        <tr><td style="vertical-align:top;padding-bottom:16px">
          <table cellpadding="0" cellspacing="0"><tr>
            <td style="vertical-align:top;padding-right:14px">
              <div style="width:28px;height:28px;background:#7c3aed;border-radius:50%;text-align:center;line-height:28px;font-size:13px;font-weight:800;color:#fff">1</div>
            </td>
            <td style="vertical-align:top">
              <p style="margin:0 0 3px;font-size:14px;font-weight:700;color:#182035">Log in to WHM</p>
              <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6">Visit your WHM URL above using your username and password. WHM is your control panel for creating and managing cPanel accounts for your clients.</p>
            </td>
          </tr></table>
        </td></tr>
        <tr><td style="vertical-align:top;padding-bottom:16px">
          <table cellpadding="0" cellspacing="0"><tr>
            <td style="vertical-align:top;padding-right:14px">
              <div style="width:28px;height:28px;background:#7c3aed;border-radius:50%;text-align:center;line-height:28px;font-size:13px;font-weight:800;color:#fff">2</div>
            </td>
            <td style="vertical-align:top">
              <p style="margin:0 0 3px;font-size:14px;font-weight:700;color:#182035">Create hosting packages</p>
              <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6">In WHM, go to <strong>Add a Package</strong> to define hosting plans (disk space, bandwidth, features) that you can offer to your clients.</p>
            </td>
          </tr></table>
        </td></tr>
        <tr><td style="vertical-align:top;padding-bottom:16px">
          <table cellpadding="0" cellspacing="0"><tr>
            <td style="vertical-align:top;padding-right:14px">
              <div style="width:28px;height:28px;background:#7c3aed;border-radius:50%;text-align:center;line-height:28px;font-size:13px;font-weight:800;color:#fff">3</div>
            </td>
            <td style="vertical-align:top">
              <p style="margin:0 0 3px;font-size:14px;font-weight:700;color:#182035">Create cPanel accounts for your clients</p>
              <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6">Use <strong>Create a New Account</strong> in WHM to provision individual cPanel accounts for your clients under your reseller allocation.</p>
            </td>
          </tr></table>
        </td></tr>
        <tr><td style="vertical-align:top;padding-bottom:4px">
          <table cellpadding="0" cellspacing="0"><tr>
            <td style="vertical-align:top;padding-right:14px">
              <div style="width:28px;height:28px;background:#7c3aed;border-radius:50%;text-align:center;line-height:28px;font-size:13px;font-weight:800;color:#fff">4</div>
            </td>
            <td style="vertical-align:top">
              <p style="margin:0 0 3px;font-size:14px;font-weight:700;color:#182035">Manage DNS &amp; Nameservers</p>
              <p style="margin:0;font-size:13px;color:#6b7280;line-height:1.6">Configure your own branded nameservers in WHM under <strong>Basic cPanel &amp; WHM Setup</strong> to offer a white-label hosting experience to your clients.</p>
            </td>
          </tr></table>
        </td></tr>
      </table>
    </div>

    <div style="padding:20px 32px 28px">
      <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">Access your Client Area:</p>
      <div style="background:#f5f3ff;border:2px solid #7c3aed;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center;margin-bottom:12px">
        <span style="color:#7c3aed;font-size:13px;font-weight:600;line-height:1.7">${SITE_URL}/client-area</span>
      </div>
      ${whmUrl ? `<p style="font-weight:600;color:#182035;margin:8px 0 8px;font-size:14px;text-align:center">Open WHM directly:</p>
      <div style="background:#f5f3ff;border:2px solid #7c3aed;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center">
        <span style="color:#7c3aed;font-size:13px;font-weight:600;line-height:1.7">${whmUrl}</span>
      </div>` : ''}
    </div>

    <div style="margin:0 32px 24px;background:#fff7ed;border:1px solid #fed7aa;border-radius:10px;padding:14px 18px">
      <p style="margin:0;font-size:13px;color:#9a3412;line-height:1.6">
        <strong>Security reminder:</strong> Keep your WHM credentials private. We strongly recommend changing your password after your first login. Never share your credentials via email or chat.
      </p>
    </div>

    <div style="background:#f8fafc;padding:20px 32px;text-align:center;border-top:1px solid #e9ecef;border-radius:0 0 16px 16px">
      <p style="margin:0;color:#9ca3af;font-size:12px;line-height:1.8">
        &copy; ${new Date().getFullYear()} ${APP_NAME}. All rights reserved.<br>
        <span style="color:#9ca3af">${SITE_URL}</span>
        &nbsp;&middot;&nbsp;
        <span style="color:#9ca3af">${SITE_URL}/client-area</span>
        &nbsp;&middot;&nbsp;
        Need help? <a href="mailto:support@eccohost.com" style="color:#7c3aed;text-decoration:none;font-weight:500">Contact Support</a>
      </p>
    </div>

  </div>
</div>
</div>
</body>
</html>`;

    return sendEmail({
        to: email,
        subject: `Your Reseller Hosting Account is Ready — ${APP_NAME}`,
        htmlBody: resellerHtml,
        textBody: `Hi ${name},\n\nYour${planName ? ` ${planName}` : ''} reseller hosting account for ${domain || 'your domain'} is now active!\n\n--- WHM & cPanel Credentials ---\nDomain: ${domain || '—'}\n${planName ? `Package: ${planName}\n` : ''}${whmUrl ? `WHM URL: ${whmUrl}\n` : ''}${cpanelLoginUrl ? `cPanel URL: ${cpanelLoginUrl}\n` : ''}Username: ${cpanelUsername || '—'}\nPassword: ${cpanelPassword || '—'}\nServer: ${serverHostname || '—'}\n${nsList.length > 0 ? `Nameservers: ${nsList.join(', ')}\n` : ''}\n--- Getting Started ---\n1. Log in to WHM to manage your reseller hosting.\n2. Create hosting packages for your clients.\n3. Create cPanel accounts for each client.\n4. Configure branded nameservers.\n\nSecurity: Please change your WHM/cPanel password after your first login.\n\nLog in at ${SITE_URL}/client-area\n\n— ${APP_NAME} Team`,
    });
}

/* ─── Custom / marketing email sender ───────────────────────────────── */
/**
 * Send a custom marketing/admin email.
 * bodyHtml: the inner HTML body (will be wrapped in branded template).
 * useRaw: if true, send bodyHtml as the full HTML without the branded wrapper.
 * replyTo: optional reply-to address for the email.
 * unsubscribeUrl: optional unsubscribe URL — adds List-Unsubscribe header.
 */
export async function sendCustomEmail({ to, subject, bodyHtml, useRaw = false, replyTo = null, unsubscribeUrl = null, campaignId = null, trackingId = null }) {
    const logoUrl = await fetchLogoUrl();
    // Resolve any relative src/href paths in user-composed HTML to absolute URLs
    const resolvedBody = bodyHtml
        .replace(/src="\/([^"]+)"/g, `src="${SITE_URL}/$1"`)
        .replace(/href="\/([^"]+)"/g, `href="${SITE_URL}/$1"`);
    let finalHtml = useRaw ? resolvedBody : htmlWrap(subject || 'Message from Eccohost', resolvedBody, logoUrl);

    if (campaignId && trackingId) {
        const appUrl = APP_URL;
        // Inject open-tracking pixel before </body>
        const pixelUrl = `${appUrl}/track/open/${campaignId}/${trackingId}`;
        const pixel = `<img src="${pixelUrl}" width="1" height="1" border="0" style="display:none;border:0;outline:none;text-decoration:none" alt="">`;
        finalHtml = finalHtml.includes('</body>') ? finalHtml.replace('</body>', `${pixel}\n</body>`) : finalHtml + pixel;
        // Wrap links with click-tracking redirect
        finalHtml = finalHtml.replace(/href="(https?:\/\/[^"]+)"/g, (match, url) => {
            if (url.includes('/track/') || url.includes('/unsubscribe')) return match;
            const encodedUrl = Buffer.from(url).toString('base64url');
            return `href="${appUrl}/track/click/${campaignId}/${trackingId}?u=${encodedUrl}"`;
        });
    }

    const extraHeaders = {};
    if (unsubscribeUrl) {
        extraHeaders['List-Unsubscribe'] = `<${unsubscribeUrl}>`;
        extraHeaders['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
    }
    return sendEmail({ to, subject, htmlBody: finalHtml, replyTo, extraHeaders });
}

/* ─── Service Activated email (WP or cPanel — no credentials) ────────── */
/* ─── Support ticket created (client notification) ───────────────────── */
export async function sendTicketCreatedEmail({ name, email, ticketNumber, subject, department }) {
    const logoUrl = await fetchLogoUrl();
    const html = htmlWrap('Support Ticket Created', `
      <p>Hi <strong>${name}</strong>,</p>
      <p>Your support ticket has been successfully created. Our team will review it and get back to you as soon as possible.</p>
      <div class="info-box">
        <p><strong>Ticket Number:</strong> <span style="color:#41D067;font-weight:700">${ticketNumber}</span></p>
        <p><strong>Subject:</strong> ${subject}</p>
        <p><strong>Department:</strong> ${department}</p>
        <p><strong>Status:</strong> <span style="color:#d97706;font-weight:700">Open</span></p>
      </div>
      <p>You can track and reply to your ticket at any time by logging in to your client area.</p>
      <div style="margin:24px 0 28px">
        <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">View your ticket:</p>
        <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center">
          <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${SITE_URL}/client-area</span>
        </div>
      </div>
      <hr class="divider">
      <p class="note">If you did not submit this ticket, please contact us immediately at ${SITE_URL}/support</p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Ticket ${ticketNumber} Created — ${APP_NAME} Support`,
        htmlBody: html,
        textBody: `Hi ${name},\n\nYour support ticket ${ticketNumber} has been created.\nSubject: ${subject}\nDepartment: ${department}\n\nTrack your ticket at ${SITE_URL}/client-area\n\n— ${APP_NAME} Support Team`,
    });
}

/* ─── Support ticket replied (client notification) ────────────────────── */
export async function sendTicketRepliedEmail({ name, email, ticketNumber, subject, replyMessage }) {
    const logoUrl = await fetchLogoUrl();
    const html = htmlWrap('New Reply to Your Support Ticket', `
      <p>Hi <strong>${name}</strong>,</p>
      <p>Our support team has replied to your ticket <strong>${ticketNumber}</strong>. Here is their message:</p>
      <div style="background:#f8fafc;border-left:4px solid #41D067;border-radius:0 12px 12px 0;padding:16px 20px;margin:20px 0">
        <p style="margin:0;color:#374151;font-size:14px;line-height:1.7;white-space:pre-wrap">${replyMessage.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>
      </div>
      <div class="info-box">
        <p><strong>Ticket:</strong> ${ticketNumber}</p>
        <p><strong>Subject:</strong> ${subject}</p>
      </div>
      <p>You can reply or view the full conversation in your client area.</p>
      <div style="margin:24px 0 28px">
        <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">View & reply to your ticket:</p>
        <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center">
          <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${SITE_URL}/client-area</span>
        </div>
      </div>
      <hr class="divider">
      <p class="note">Please do not reply to this email directly. Use your client area to respond to the ticket.</p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Reply to Ticket ${ticketNumber} — ${APP_NAME} Support`,
        htmlBody: html,
        textBody: `Hi ${name},\n\nOur support team replied to ticket ${ticketNumber} (${subject}):\n\n${replyMessage}\n\nView and reply at ${SITE_URL}/client-area\n\n— ${APP_NAME} Support Team`,
    });
}

export async function sendServiceActivatedEmail({ name, email, domain, planName }) {
    const logoUrl = await fetchLogoUrl();
    const html = htmlWrap('Your Service Is Active!', `
      <p>Hi <strong>${name}</strong>,</p>
      <p>Great news! Your <strong>${planName || 'hosting'}</strong> service${domain ? ` for <strong>${domain}</strong>` : ''} is now active and ready to use.</p>
      <div class="info-box">
        ${domain ? `<p><strong>Domain:</strong> ${domain}</p>` : ''}
        ${planName ? `<p><strong>Plan:</strong> ${planName}</p>` : ''}
        <p><strong>Status:</strong> <span style="color:#065f46;font-weight:700">Active</span></p>
      </div>
      <p>You can now log in to your Client Area to manage your service, set up your hosting, and more.</p>
      <div style="margin:24px 0 28px">
        <p style="font-weight:600;color:#182035;margin:0 0 10px;font-size:14px;text-align:center">Access your Client Area:</p>
        <div style="background:#f0fdf4;border:2px solid #41D067;border-radius:12px;padding:14px 20px;word-break:break-all;text-align:center">
          <span style="color:#41D067;font-size:13px;font-weight:600;line-height:1.7">${SITE_URL}/client-area</span>
        </div>
      </div>
      <hr class="divider">
      <p class="note">If you have any questions, our support team is ready to help.</p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Your Service Is Now Active — ${APP_NAME}`,
        htmlBody: html,
        textBody: `Hi ${name},\n\nYour ${planName || 'hosting'} service${domain ? ` for ${domain}` : ''} is now active!\n\nLog in at ${SITE_URL}/client-area\n\n— ${APP_NAME} Team`,
    });
}
