import https from 'https';
import { getAdminDb } from './firebaseAdmin.js';

const CIO_API_KEY = process.env.CUSTOMERIO_API_KEY || '';
const CIO_BASE = 'api.customer.io';
const APP_NAME = 'Eccohost';
const APP_URL = process.env.APP_URL || 'https://eccohost.com';

/* ─── Cached logo URL from site settings ─────────────────────────────── */
let _cachedLogoUrl = null;
let _logoCacheTime = 0;
async function fetchLogoUrl() {
    const now = Date.now();
    if (_cachedLogoUrl !== null && now - _logoCacheTime < 10 * 60 * 1000) return _cachedLogoUrl;
    try {
        const db = getAdminDb();
        const snap = await db.ref('siteContent/global/navigation/logoUrl').once('value');
        const url = snap.val() || '';
        _cachedLogoUrl = (typeof url === 'string' && url.startsWith('http')) ? url : '';
        _logoCacheTime = now;
    } catch {
        _cachedLogoUrl = '';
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
function htmlWrap(title, body, logoUrl = '') {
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
    <a href="${APP_URL}">${APP_URL}</a> &nbsp;&middot;&nbsp; <a href="${APP_URL}/client-area">Client Area</a></p>
  </div>
</div>
</div>
</body>
</html>`;
}

/* ─── Core send helper ───────────────────────────────────────────────── */
export async function sendEmail({ to, subject, htmlBody, textBody }) {
    if (!CIO_API_KEY) throw new Error('CUSTOMERIO_API_KEY not configured');
    const payload = {
        to,
        subject,
        from: `${APP_NAME} <noreply@eccohost.com>`,
        identifiers: { email: to },
        body: htmlBody,
        ...(textBody ? { plaintext_body: textBody } : {}),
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

/* ─── Welcome email ──────────────────────────────────────────────────── */
export async function sendWelcomeEmail({ name, email }) {
    const logoUrl = await fetchLogoUrl();
    const html = htmlWrap('Welcome to Eccohost', `
      <p>Hi <strong>${name}</strong>,</p>
      <p>Welcome to <strong>${APP_NAME}</strong>! Your account has been created and is ready to use.</p>
      <p>Log in to your client area to manage services, view invoices, and open support tickets.</p>
      <div style="text-align:center;margin:28px 0">
        <a href="${APP_URL}/client-area" class="btn">Go to Client Area</a>
      </div>
      <hr class="divider">
      <p class="note">If you did not create this account, please contact our support team immediately.</p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Welcome to ${APP_NAME}!`,
        htmlBody: html,
        textBody: `Welcome to ${APP_NAME}, ${name}! Log in at ${APP_URL}/client-area`,
    });
}

/* ─── Email verification ─────────────────────────────────────────────── */
export async function sendEmailVerificationNotice({ name, email, verificationLink }) {
    const logoUrl = await fetchLogoUrl();
    const html = htmlWrap('Verify Your Email Address', `
      <p>Hi <strong>${name}</strong>,</p>
      <p>Thank you for creating your <strong>${APP_NAME}</strong> account. Please click the button below to verify your email address and activate your account.</p>
      <div style="text-align:center;margin:28px 0">
        <a href="${verificationLink}" class="btn" style="font-size:16px;padding:14px 36px">
          ✓ Verify My Email Address
        </a>
      </div>
      <hr class="divider">
      <p class="note">This link expires in 24 hours. If you did not create an account with ${APP_NAME}, you can safely ignore this email.</p>
      <p style="font-size:12px;color:#9ca3af">Having trouble with the button? Copy and paste this URL into your browser:<br>
      <span style="color:#41D067;word-break:break-all">${verificationLink}</span></p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Verify your email address — ${APP_NAME}`,
        htmlBody: html,
        textBody: `Hi ${name},\n\nPlease verify your email address to activate your ${APP_NAME} account:\n\n${verificationLink}\n\nThis link expires in 24 hours.\n\n— ${APP_NAME} Team`,
    });
}

/* ─── Password reset ─────────────────────────────────────────────────── */
export async function sendPasswordResetEmail({ email, resetLink }) {
    const logoUrl = await fetchLogoUrl();
    const html = htmlWrap('Reset Your Password', `
      <p>Hi,</p>
      <p>We received a request to reset the password for your <strong>${APP_NAME}</strong> account associated with <strong>${email}</strong>.</p>
      <div style="text-align:center;margin:28px 0">
        <a href="${resetLink}" class="btn" style="font-size:16px;padding:14px 36px">
          Reset My Password
        </a>
      </div>
      <hr class="divider">
      <p class="note">This link expires in <strong>1 hour</strong>. If you did not request a password reset, you can safely ignore this email — your password will not change.</p>
      <p style="font-size:12px;color:#9ca3af">Having trouble? Copy and paste this URL into your browser:<br>
      <span style="color:#41D067;word-break:break-all">${resetLink}</span></p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Password Reset Request — ${APP_NAME}`,
        htmlBody: html,
        textBody: `Hi,\n\nReset your ${APP_NAME} password:\n\n${resetLink}\n\nExpires in 1 hour. If you didn't request this, ignore this email.\n\n— ${APP_NAME} Team`,
    });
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
export async function sendNewOrderEmail({ name, email, orderNumber, planName, planType, domain, total, invoiceNumber, items }) {
    const logoUrl = await fetchLogoUrl();
    const isDomainOnly = planType === 'domain' || (typeof planName === 'string' && planName.startsWith('Domain:'));
    const catLabel = categoryLabel(planType);
    const productService = catLabel && planName
        ? `${catLabel} - ${planName}`
        : (planName || catLabel || '—');

    const paymentRows = Array.isArray(items) && items.length > 0
        ? items.map(it => `<tr><td>${it.description}</td><td style="text-align:right">${parseFloat(it.amount) >= 0 ? '$' + parseFloat(it.amount).toFixed(2) : '-$' + Math.abs(parseFloat(it.amount)).toFixed(2)}</td></tr>`).join('')
        : '';

    const html = htmlWrap('Order Confirmation', `
      <p>Hi <strong>${name}</strong>,</p>
      <p>Thank you for placing your order. We have received your order and will be processing it shortly.</p>
      <p>The details of the order are below:</p>

      <table class="order-table">
        <tbody>
          <tr><td>Order Number</td><td>${orderNumber}</td></tr>
          <tr><td>Product / Service</td><td>${productService}</td></tr>
          ${!isDomainOnly && domain ? `<tr><td>Domain</td><td>${domain}</td></tr>` : ''}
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
            <td><strong>$${parseFloat(total || 0).toFixed(2)}</strong></td>
          </tr>
        </tbody>
      </table>

      <div style="text-align:center;margin:24px 0">
        <a href="${APP_URL}/client-area" class="btn">View My Account</a>
      </div>
      <hr class="divider">
      <p class="note">You will receive an email from us shortly once your account has been set up.</p>
      <p class="note">Please quote your order reference number <strong>${orderNumber}</strong> if you wish to contact us about this order.</p>
    `, logoUrl);
    return sendEmail({
        to: email,
        subject: `Order Confirmation #${orderNumber} — ${APP_NAME}`,
        htmlBody: html,
        textBody: `Hi ${name},\n\nThank you for your order. We have received order ${orderNumber} and will be processing it shortly.\n\nProduct: ${productService}\n${!isDomainOnly && domain ? `Domain: ${domain}\n` : ''}Total: $${parseFloat(total || 0).toFixed(2)}\n\nPlease quote ${orderNumber} when contacting us.\n\nView your account at ${APP_URL}/client-area\n\n— ${APP_NAME} Team`,
    });
}

/* ─── Invoice email ──────────────────────────────────────────────────── */
export async function sendInvoiceEmail({ name, email, invoiceNumber, orderNumber, planName, planType, domain, items, total, dueDate, paymentMethods, clientPhone, clientCompany, clientAddress, clientCity, clientCountry }) {
    const logoUrl = await fetchLogoUrl();
    const isDomainOnly = planType === 'domain';
    const catLabel = categoryLabel(planType);
    const productService = catLabel && planName
        ? `${catLabel} — ${planName}`
        : (planName || catLabel || null);

    const issueDate = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' });
    const totalFmt = `$${parseFloat(total || 0).toFixed(2)}`;

    const itemsHtml = Array.isArray(items) && items.length > 0
        ? items.map(it => `
            <tr>
              <td style="padding:13px 16px;font-size:14px;color:#374151;border-bottom:1px solid #f0f2f5">${it.description}</td>
              <td style="padding:13px 16px;font-size:14px;color:#182035;font-weight:600;text-align:right;border-bottom:1px solid #f0f2f5">${parseFloat(it.amount) >= 0 ? '$' + parseFloat(it.amount).toFixed(2) : '-$' + Math.abs(parseFloat(it.amount)).toFixed(2)}</td>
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

    const paymentMethodsHtml = Array.isArray(paymentMethods) && paymentMethods.length > 0
        ? `<table width="100%" cellpadding="0" cellspacing="0" style="margin-top:20px">
            <tr>
              <td style="background:#f8fffe;border:1px solid #d1fae5;border-radius:10px;padding:14px 18px">
                <div style="font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.8px;margin-bottom:6px">Accepted Payment Methods</div>
                <div style="font-size:13px;color:#374151">${paymentMethods.join(' &nbsp;&bull;&nbsp; ')}</div>
              </td>
            </tr>
          </table>`
        : '';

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
            ${!isDomainOnly && domain ? `<tr>
              <td style="font-size:12px;color:#9ca3af;padding-bottom:0;padding-right:16px;white-space:nowrap">Domain</td>
              <td style="font-size:13px;color:#374151;padding-bottom:0">${domain}</td>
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

    <!-- CTA Button -->
    <div style="text-align:center;padding:28px 32px">
      <a href="${APP_URL}/client-area" style="display:inline-block;background:#41D067;color:#ffffff;text-decoration:none;padding:14px 40px;border-radius:50px;font-weight:700;font-size:15px;letter-spacing:.3px">Pay Invoice Now</a>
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
        <a href="${APP_URL}" style="color:#41D067;text-decoration:none;font-weight:500">${APP_URL}</a>
        &nbsp;&middot;&nbsp;
        <a href="${APP_URL}/client-area" style="color:#41D067;text-decoration:none;font-weight:500">Client Area</a>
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
        textBody: `Hi ${name},\n\nInvoice #${invoiceNumber}${orderNumber ? ` (Order ${orderNumber})` : ''}\n${productService ? `Service: ${productService}\n` : ''}${!isDomainOnly && domain ? `Domain: ${domain}\n` : ''}Issue Date: ${issueDate}\nDue: ${dueDate || 'Upon receipt'}\nTotal: ${totalFmt}\n\nPay at ${APP_URL}/client-area\n\nRef: ${invoiceNumber}\n\n— ${APP_NAME} Team`,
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
          ${resolvedCpanelUrl ? credRow('fa-external-link-alt', 'cPanel Login URL', `<a href="${resolvedCpanelUrl}" style="color:#41D067;text-decoration:none;font-weight:600">${resolvedCpanelUrl}</a>`, false) : ''}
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
    <div style="text-align:center;padding:20px 32px 28px">
      <a href="${APP_URL}/client-area" style="display:inline-block;background:#41D067;color:#ffffff;text-decoration:none;padding:14px 40px;border-radius:50px;font-weight:700;font-size:15px;letter-spacing:.3px;margin-bottom:10px">Go to Client Area</a>
      ${resolvedCpanelUrl ? `<br><a href="${resolvedCpanelUrl}" style="display:inline-block;margin-top:10px;font-size:13px;color:#41D067;text-decoration:none;font-weight:600">Open cPanel directly →</a>` : ''}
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
        <a href="${APP_URL}" style="color:#41D067;text-decoration:none;font-weight:500">${APP_URL}</a>
        &nbsp;&middot;&nbsp;
        <a href="${APP_URL}/client-area" style="color:#41D067;text-decoration:none;font-weight:500">Client Area</a>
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
        textBody: `Hi ${name},\n\nYour${planName ? ` ${planName}` : ''} hosting account for ${domain || 'your domain'} is now active!\n\n--- Account Credentials ---\nDomain: ${domain || '—'}\n${planName ? `Package: ${planName}\n` : ''}${resolvedCpanelUrl ? `cPanel URL: ${resolvedCpanelUrl}\n` : ''}Username: ${cpanelUsername || '—'}\nPassword: ${cpanelPassword || '—'}\nServer: ${serverHostname || '—'}\n${nsList.length > 0 ? `Nameservers: ${nsList.join(', ')}\n` : ''}\n--- Getting Started ---\n1. Log in to cPanel via your Client Area or directly at your cPanel URL.\n2. Upload website files to public_html via File Manager or FTP.\n3. Create a MySQL database if installing WordPress or a CMS.\n4. Set up email addresses under Email Accounts in cPanel.\n\nSecurity: Please change your cPanel password after your first login.\n\nLog in at ${APP_URL}/client-area\n\n— ${APP_NAME} Team`,
    });
}
