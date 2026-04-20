import cron from 'node-cron';
import https from 'https';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getAdminDb } from './firebaseAdmin.js';
import { sendEmail, htmlWrap } from './email.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BANK_CONFIG_FILE = path.join(__dirname, 'bank-config.json');

function loadPaymentMethods() {
    try {
        if (fs.existsSync(BANK_CONFIG_FILE)) {
            const raw = JSON.parse(fs.readFileSync(BANK_CONFIG_FILE, 'utf8'));
            if (Array.isArray(raw?.methods) && raw.methods.length > 0) return raw.methods;
            if (raw?.bankName) {
                return [{ id: 'pm_1', name: raw.bankName, type: '', accountName: raw.accountName || '', accountNumber: raw.accountNumber || '', iban: raw.iban || '', swift: raw.swift || '', instructions: raw.instructions || '' }];
            }
        }
    } catch { }
    return [];
}

function renderPaymentMethodsHtml(methods) {
    if (!Array.isArray(methods) || methods.length === 0) return '';
    const cards = methods.map(m => {
        const rows = [
            m.accountName ? `<tr><td style="padding:4px 0;font-size:12px;color:#9ca3af;width:38%;padding-right:12px">Account Name</td><td style="padding:4px 0;font-size:13px;color:#182035;font-weight:600">${m.accountName}</td></tr>` : '',
            m.accountNumber ? `<tr><td style="padding:4px 0;font-size:12px;color:#9ca3af;padding-right:12px">Account No.</td><td style="padding:4px 0;font-size:13px;color:#182035;font-weight:600">${m.accountNumber}</td></tr>` : '',
            m.iban ? `<tr><td style="padding:4px 0;font-size:12px;color:#9ca3af;padding-right:12px">IBAN</td><td style="padding:4px 0;font-size:13px;color:#182035;font-weight:600">${m.iban}</td></tr>` : '',
            m.swift ? `<tr><td style="padding:4px 0;font-size:12px;color:#9ca3af;padding-right:12px">SWIFT</td><td style="padding:4px 0;font-size:13px;color:#182035;font-weight:600">${m.swift}</td></tr>` : '',
        ].filter(Boolean).join('');
        return `<table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:10px;border:1px solid #e5f9ed;border-radius:8px;overflow:hidden">
          <tr><td style="background:#f0fdf4;padding:8px 14px;border-bottom:1px solid #e5f9ed;font-size:13px;font-weight:700;color:#182035">${m.name || 'Payment Method'}${m.type ? ` <span style="font-size:10px;font-weight:700;color:#065f46;background:#d1fae5;padding:2px 7px;border-radius:20px;margin-left:6px;text-transform:uppercase">${m.type}</span>` : ''}</td></tr>
          <tr><td style="padding:10px 14px;background:#fff"><table width="100%" cellpadding="0" cellspacing="0">${rows}</table>${m.instructions ? `<div style="margin-top:7px;padding-top:7px;border-top:1px solid #f0f2f5;font-size:12px;color:#6b7280">${m.instructions}</div>` : ''}</td></tr>
        </table>`;
    }).join('');
    return `<div style="margin-top:22px"><div style="font-size:11px;font-weight:700;color:#6b7280;text-transform:uppercase;letter-spacing:.8px;margin-bottom:10px">How to Pay</div>${cards}</div>`;
}

const SITE_URL = process.env.SITE_URL || process.env.APP_URL || 'https://eccohost.com';
const APP_NAME = 'Eccohost';

const DEFAULT_CONFIG = {
    autoSuspendEnabled: false,
    gracePeriodDays: 3,
    invoiceLeadDays: 14,
    reminderDays: [14, 7, 3, 1],
};

// ── Billing cycle helpers ──────────────────────────────────────────────────────
function billingCycleDays(cycle) {
    const map = { monthly: 30, quarterly: 91, 'semi-annually': 182, annually: 365, biennially: 730, triennially: 1095 };
    return map[cycle] || 30;
}

function cycleLabel(cycle) {
    const map = { monthly: '1 Month', quarterly: '3 Months', 'semi-annually': '6 Months', annually: '1 Year', biennially: '2 Years', triennially: '3 Years' };
    return map[cycle] || cycle;
}

// ── Firebase helpers ───────────────────────────────────────────────────────────
async function getConfig() {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/cronConfig').once('value');
        const saved = snap.val() || {};
        return { ...DEFAULT_CONFIG, ...saved };
    } catch {
        return { ...DEFAULT_CONFIG };
    }
}

const MAX_LOG_ACTIONS = 100;

async function logCronRun(jobId, jobLabel, { processed, skipped, actions, error }) {
    try {
        const db = getAdminDb();
        const allActions = actions || [];
        // Cap actions to prevent log entries exceeding ~50 KB in Firebase
        const cappedActions = allActions.length > MAX_LOG_ACTIONS
            ? [
                ...allActions.slice(0, MAX_LOG_ACTIONS),
                { action: `… and ${allActions.length - MAX_LOG_ACTIONS} more (truncated for storage)`, status: 'skipped', domain: '—', client: '—' },
              ]
            : allActions;

        const entry = {
            jobId,
            jobLabel,
            timestamp: new Date().toISOString(),
            processed: processed || 0,
            skipped: skipped || 0,
            totalActions: allActions.length,
            status: error ? 'error' : 'success',
            actions: cappedActions,
            ...(error ? { error: String(error).slice(0, 500) } : {}),
        };
        await db.ref('adminData/cronLogs').push(entry);
        await db.ref(`adminData/cronStatus/${jobId}`).set({
            lastRun: entry.timestamp,
            lastStatus: entry.status,
            lastProcessed: entry.processed,
        });

        // Keep cronLogs lean — prune oldest entries beyond 200
        const allLogsSnap = await db.ref('adminData/cronLogs').once('value');
        if (allLogsSnap.numChildren() > 200) {
            const keysToDelete = [];
            allLogsSnap.forEach(c => { keysToDelete.push(c.key); });
            const deleteCount = keysToDelete.length - 200;
            const pruneUpdates = {};
            keysToDelete.slice(0, deleteCount).forEach(k => { pruneUpdates[`adminData/cronLogs/${k}`] = null; });
            await db.ref().update(pruneUpdates);
            console.log(`[cron] Pruned ${deleteCount} old log entries.`);
        }

        return entry;
    } catch (e) {
        console.error('[cron] Failed to log run:', e.message);
    }
}

// ── Server config helpers (mirrors index.js, no HTTP) ─────────────────────────
let _serversCache = {};
let _serversCacheTime = 0;
async function loadServers() {
    if (Date.now() - _serversCacheTime < 30000 && Object.keys(_serversCache).length > 0) return _serversCache;
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/servers').once('value');
        if (snap.exists()) _serversCache = snap.val() || {};
        _serversCacheTime = Date.now();
    } catch { }
    return _serversCache;
}

async function getServerById(serverId) {
    const servers = await loadServers();
    return servers[serverId] || null;
}

// ── WHM / 20i suspension (direct HTTPS, no HTTP round-trip) ───────────────────
function whmRequest(host, token, endpoint, params = {}) {
    return new Promise((resolve, reject) => {
        const qs = new URLSearchParams(params).toString();
        const path = `/json-api/${endpoint}${qs ? '?' + qs : ''}`;
        const req = https.request({ hostname: host, port: 2087, path, method: 'GET', headers: { Authorization: `whm root:${token}` }, rejectUnauthorized: false }, (res) => {
            let d = '';
            res.on('data', c => d += c);
            res.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve({}); } });
        });
        req.on('error', reject);
        req.setTimeout(20000, () => { req.destroy(); reject(new Error('WHM timeout')); });
        req.end();
    });
}

function twentyiRequest(token, method, apiPath, body = null) {
    const generalKey = token.trim().split('+')[0];
    const bearer = Buffer.from(generalKey).toString('base64');
    return new Promise((resolve, reject) => {
        const bodyStr = body ? JSON.stringify(body) : null;
        const req = https.request({
            hostname: 'api.20i.com', port: 443, path: apiPath, method,
            headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json', ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {}) },
        }, (res) => {
            let d = '';
            res.on('data', c => d += c);
            res.on('end', () => { try { resolve({ status: res.statusCode, body: JSON.parse(d) }); } catch { resolve({ status: res.statusCode, body: d }); } });
        });
        req.on('error', reject);
        req.setTimeout(20000, () => { req.destroy(); reject(new Error('20i timeout')); });
        if (bodyStr) req.write(bodyStr);
        req.end();
    });
}

async function suspendServiceOnServer(service) {
    const { serverId, cpanelUsername, twentyiPackageId } = service;
    const server = serverId ? await getServerById(serverId) : null;

    if (server && server.type === '20i' && server.token && twentyiPackageId) {
        const result = await twentyiRequest(server.token, 'POST', `/package/${twentyiPackageId}/userStatus`, {
            includeRepeated: true,
            subservices: { default: false },
        });
        if (result.status >= 400) throw new Error(`20i suspend error: ${JSON.stringify(result.body).slice(0, 200)}`);
        return { method: '20i', packageId: twentyiPackageId };
    }

    if (server && server.type === 'whm' && server.host && server.token && cpanelUsername) {
        const result = await whmRequest(server.host, server.token, 'suspendacct', { user: cpanelUsername, reason: 'Auto-suspended: overdue payment' });
        if (result?.metadata?.result === 0) throw new Error(`WHM suspend error: ${result?.metadata?.reason}`);
        return { method: 'whm', username: cpanelUsername };
    }

    if (server && server.type === 'whm') {
        const { host, token } = await (async () => {
            if (server.host && server.token) return { host: server.host, token: server.token };
            const db = getAdminDb();
            const snap = await db.ref('adminData/whmConfig').once('value');
            const cfg = snap.val() || {};
            return { host: cfg.host || '', token: cfg.token || '' };
        })();
        if (host && token && cpanelUsername) {
            const result = await whmRequest(host, token, 'suspendacct', { user: cpanelUsername, reason: 'Auto-suspended: overdue payment' });
            if (result?.metadata?.result === 0) throw new Error(`WHM suspend error: ${result?.metadata?.reason}`);
            return { method: 'whm', username: cpanelUsername };
        }
    }

    throw new Error(`No valid server config for service ${service.id} (serverId: ${serverId})`);
}

// ── Reminder log cycle key from expiry date ────────────────────────────────────
function reminderCycleKey(expiryDate) {
    const d = new Date(expiryDate);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

// ──────────────────────────────────────────────────────────────────────────────
// JOB 1: Invoice Generator — runs daily at 08:00
// Creates renewal invoices for services expiring within lead time.
// ──────────────────────────────────────────────────────────────────────────────
export async function runInvoiceGenerator() {
    const jobLabel = 'Invoice Generator';
    const actions = [];
    let processed = 0, skipped = 0;
    try {
        const db = getAdminDb();
        const config = await getConfig();
        const leadMs = config.invoiceLeadDays * 24 * 60 * 60 * 1000;
        const now = Date.now();
        const cutoff = now + leadMs;

        const [svcsSnap, invSnap, clientsSnap, reminderSnap, settingsSnap, productsSnap] = await Promise.all([
            db.ref('adminData/services').once('value'),
            db.ref('adminData/invoices').once('value'),
            db.ref('adminData/clients').once('value'),
            db.ref('adminData/reminderLog').once('value'),
            db.ref('adminData/settings').once('value'),
            db.ref('adminData/products').once('value'),
        ]);

        const services = svcsSnap.val() || {};
        const invoices = invSnap.val() || {};
        const clients = clientsSnap.val() || {};
        const reminders = reminderSnap.val() || {};
        const settings = settingsSnap.val() || {};
        const currency = settings.currency || settings.invoiceCurrency || 'PKR';
        // USD → local currency exchange rate (e.g. 280 means 1 USD = 280 PKR)
        const exchangeRate = (() => {
            const r = parseFloat(settings.usdExchangeRate);
            return (!isNaN(r) && r > 0) ? r : 1;
        })();
        const productsRaw = productsSnap.val() || {};
        const products = Object.values(productsRaw);

        // Map billing cycle name to product pricing key
        const cycleToKey = { monthly: 'monthly', quarterly: 'quarterly', 'semi-annually': 'semiAnnually', annually: 'annually', biennially: 'biennially', triennially: 'triennially' };

        // Resolve price: use service.price if > 0; otherwise look up from product catalog.
        // Product catalog prices are stored in USD — multiply by exchangeRate to get local currency.
        function resolvePrice(service) {
            const stored = parseFloat(service.price);
            if (!isNaN(stored) && stored > 0) return stored;
            // Try product catalog (prices stored in USD)
            const prod = products.find(p =>
                (service.productId && p.id === service.productId) ||
                (p.name && service.planName && p.name.trim().toLowerCase() === service.planName.trim().toLowerCase())
            );
            if (!prod) return stored || 0;
            const pricingKey = cycleToKey[service.billingCycle] || 'monthly';
            const usdPrice = parseFloat(prod.pricing?.[pricingKey] ?? prod.pricing?.monthly ?? 0);
            if (!isNaN(usdPrice) && usdPrice > 0) {
                // Convert USD → local currency
                return Math.round(usdPrice * exchangeRate * 100) / 100;
            }
            return stored || 0;
        }

        const existingInvoicesByService = {};
        Object.values(invoices).forEach(inv => {
            if (inv.serviceId && (inv.status === 'unpaid' || inv.status === 'overdue')) {
                existingInvoicesByService[inv.serviceId] = inv;
            }
        });

        const countSnap = await db.ref('adminData/invoiceCounter').once('value');
        let counter = (countSnap.val() || 0);

        for (const [svcId, service] of Object.entries(services)) {
            if (service.status !== 'active') { skipped++; continue; }
            if (!service.expiryDate) { skipped++; continue; }

            const expiry = new Date(service.expiryDate).getTime();
            // Allow invoice generation up to invoiceLeadDays past expiry (in case the job missed a day)
            if (isNaN(expiry) || expiry > cutoff || expiry < now - leadMs) { skipped++; continue; }

            const cycleKey = reminderCycleKey(service.expiryDate);
            const log = reminders[svcId] || {};
            if (log.invoiceGenerated && log.cycleKey === cycleKey) { skipped++; continue; }
            if (existingInvoicesByService[svcId]) { skipped++; continue; }

            let client = clients[service.clientId];
            if (!client) client = Object.values(clients).find(c => c.id === service.clientId);
            if (!client || !client.email) { skipped++; continue; }

            counter++;
            const invNum = `INV-${String(counter).padStart(4, '0')}`;
            const dueDate = new Date(expiry).toISOString().split('T')[0];
            const description = `${service.planName} — ${cycleLabel(service.billingCycle)} Renewal`;
            const invId = `inv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

            const resolvedPrice = resolvePrice(service);
            const newInvoice = {
                id: invId,
                invoiceNumber: invNum,
                clientId: service.clientId,
                clientName: `${client.firstName || ''} ${client.lastName || ''}`.trim() || client.name || service.clientName || client.email,
                serviceId: svcId,
                items: [{ description, amount: resolvedPrice }],
                total: resolvedPrice,
                status: 'unpaid',
                dueDate,
                createdAt: Date.now(),
                notes: `Auto-generated renewal invoice for ${service.domain || svcId}`,
                currency,
                type: 'renewal',
            };

            await db.ref(`adminData/invoices/${invId}`).set(newInvoice);
            await db.ref('adminData/invoiceCounter').set(counter);
            await db.ref(`adminData/reminderLog/${svcId}`).update({ invoiceGenerated: true, cycleKey, lastInvoiceId: invId });

            try {
                await sendRenewalInvoiceEmail({
                    name: newInvoice.clientName,
                    email: client.email,
                    invoiceNumber: invNum,
                    domain: service.domain || service.planName,
                    planName: service.planName,
                    billingCycle: service.billingCycle,
                    total: resolvedPrice,
                    dueDate,
                    currency,
                    paymentMethods: loadPaymentMethods(),
                });
            } catch (emailErr) {
                console.warn(`[cron invoice] email failed for ${client.email}:`, emailErr.message);
            }

            processed++;
            actions.push({
                serviceId: svcId,
                domain: service.domain || '—',
                client: newInvoice.clientName,
                action: 'Invoice generated',
                invoiceNumber: invNum,
                amount: resolvedPrice,
                status: 'success',
            });
        }

        console.log(`[cron] ${jobLabel}: generated=${processed} skipped=${skipped}`);
        return logCronRun('invoice_generator', jobLabel, { processed, skipped, actions });
    } catch (err) {
        console.error(`[cron] ${jobLabel} error:`, err.message);
        return logCronRun('invoice_generator', jobLabel, { processed, skipped, actions, error: err.message });
    }
}

// ──────────────────────────────────────────────────────────────────────────────
// JOB 2: Reminder Emails — runs daily at 09:00
// Sends staged reminder emails at configured intervals before expiry.
// ──────────────────────────────────────────────────────────────────────────────
export async function runReminderEmails() {
    const jobLabel = 'Reminder Emails';
    const actions = [];
    let processed = 0, skipped = 0;
    try {
        const db = getAdminDb();
        const config = await getConfig();
        const reminderDays = config.reminderDays || DEFAULT_CONFIG.reminderDays;
        const now = new Date();
        now.setHours(0, 0, 0, 0);

        const sortedDaysAsc = [...reminderDays].sort((a, b) => a - b);
        const maxReminderDay = Math.max(...reminderDays);
        const EXPIRED_GRACE_DAYS = 7;

        // ── Phase 1: lightweight pre-scan ────────────────────────────────────
        // Load only services + reminderLog (small data). Find which services
        // actually need a reminder before loading the heavy client/invoice data.
        const [svcsSnap, reminderSnap] = await Promise.all([
            db.ref('adminData/services').once('value'),
            db.ref('adminData/reminderLog').once('value'),
        ]);

        const services  = svcsSnap.val()   || {};
        const reminders = reminderSnap.val() || {};

        // Collect IDs + metadata for services that need emails
        const toSend = [];
        for (const [svcId, service] of Object.entries(services)) {
            if (service.status !== 'active') { skipped++; continue; }
            if (!service.expiryDate)         { skipped++; continue; }

            const expiry = new Date(service.expiryDate);
            expiry.setHours(0, 0, 0, 0);
            const daysLeft = Math.ceil((expiry.getTime() - now.getTime()) / (24 * 60 * 60 * 1000));

            if (daysLeft > maxReminderDay)   { skipped++; continue; }
            if (daysLeft < -EXPIRED_GRACE_DAYS) { skipped++; continue; }

            const cycleKey = reminderCycleKey(service.expiryDate);
            const log = reminders[svcId] || {};

            let applicableDay = null;
            if (daysLeft >= 0) {
                for (const day of sortedDaysAsc) {
                    if (daysLeft <= day) { applicableDay = day; break; }
                }
            } else {
                applicableDay = sortedDaysAsc[0];
            }

            if (!applicableDay) { skipped++; continue; }

            const logKey = `r${applicableDay}`;
            if (log[logKey] && log.cycleKey === cycleKey) { skipped++; continue; }

            toSend.push({ svcId, service, daysLeft, applicableDay, logKey, cycleKey });
        }

        // ── Early exit: nothing to send ──────────────────────────────────────
        if (toSend.length === 0) {
            console.log(`[cron] ${jobLabel}: sent=0 skipped=${skipped} (early exit — nothing to send)`);
            return logCronRun('reminder_emails', jobLabel, { processed: 0, skipped, actions });
        }

        // ── Phase 2: load heavy data only when needed ────────────────────────
        const [clientsSnap, invSnap, settingsSnap, productsSnap] = await Promise.all([
            db.ref('adminData/clients').once('value'),
            db.ref('adminData/invoices').once('value'),
            db.ref('adminData/settings').once('value'),
            db.ref('adminData/products').once('value'),
        ]);

        const clients  = clientsSnap.val() || {};
        const invoices = invSnap.val()      || {};
        const settings = settingsSnap.val() || {};

        const reminderCurrency = settings.currency || settings.invoiceCurrency || 'PKR';
        const reminderExchangeRate = (() => {
            const r = parseFloat(settings.usdExchangeRate);
            return (!isNaN(r) && r > 0) ? r : 1;
        })();
        const reminderProducts = Object.values(productsSnap.val() || {});
        const cycleToKeyR = { monthly: 'monthly', quarterly: 'quarterly', 'semi-annually': 'semiAnnually', annually: 'annually', biennially: 'biennially', triennially: 'triennially' };
        function resolveReminderPrice(service) {
            const stored = parseFloat(service.price);
            if (!isNaN(stored) && stored > 0) return stored;
            const prod = reminderProducts.find(p =>
                (service.productId && p.id === service.productId) ||
                (p.name && service.planName && p.name.trim().toLowerCase() === service.planName.trim().toLowerCase())
            );
            if (!prod) return stored || 0;
            const pricingKey = cycleToKeyR[service.billingCycle] || 'monthly';
            const usdPrice = parseFloat(prod.pricing?.[pricingKey] ?? prod.pricing?.monthly ?? 0);
            if (!isNaN(usdPrice) && usdPrice > 0) return Math.round(usdPrice * reminderExchangeRate * 100) / 100;
            return stored || 0;
        }
        const reminderPaymentMethods = loadPaymentMethods();

        // Build invoice lookup (unpaid/overdue only) — keyed by serviceId
        const invoiceByService = {};
        Object.values(invoices).forEach(inv => {
            if (inv.serviceId && (inv.status === 'unpaid' || inv.status === 'overdue')) {
                invoiceByService[inv.serviceId] = inv;
            }
        });

        // Build client lookup array once — avoids recreating it on every iteration
        const clientsArr = Object.values(clients);

        // ── Phase 2 loop: send emails ────────────────────────────────────────
        for (const { svcId, service, daysLeft, applicableDay, logKey, cycleKey } of toSend) {
            // Find the client — try direct key first, then scan by id field
            let client = clients[service.clientId];
            if (!client) client = clientsArr.find(c => c.id === service.clientId);
            if (!client || !client.email) { skipped++; continue; }

            const relInvoice = invoiceByService[svcId];
            const clientName = `${client.firstName || ''} ${client.lastName || ''}`.trim() || client.name || service.clientName || client.email;
            const resolvedReminderTotal = relInvoice?.total || resolveReminderPrice(service);
            const displayDays = Math.max(0, daysLeft);

            try {
                await sendReminderEmail({
                    name: clientName,
                    email: client.email,
                    domain: service.domain || service.planName,
                    planName: service.planName,
                    expiryDate: service.expiryDate,
                    daysLeft: displayDays,
                    invoiceNumber: relInvoice?.invoiceNumber || null,
                    total: resolvedReminderTotal,
                    currency: relInvoice?.currency || reminderCurrency,
                    paymentMethods: reminderPaymentMethods,
                });
                await db.ref(`adminData/reminderLog/${svcId}`).update({ [logKey]: true, cycleKey });
                processed++;
                actions.push({
                    serviceId: svcId,
                    domain: service.domain || '—',
                    client: clientName,
                    action: daysLeft < 0
                        ? `Expiry notice sent (expired ${Math.abs(daysLeft)}d ago)`
                        : `${applicableDay}-day reminder sent (${daysLeft}d left)`,
                    status: 'success',
                });
            } catch (emailErr) {
                console.warn(`[cron reminder] email failed for ${client.email}:`, emailErr.message);
                actions.push({
                    serviceId: svcId,
                    domain: service.domain || '—',
                    client: clientName,
                    action: `Reminder FAILED (${applicableDay}-day)`,
                    status: 'error',
                    note: emailErr.message,
                });
            }
        }

        console.log(`[cron] ${jobLabel}: sent=${processed} skipped=${skipped}`);
        return logCronRun('reminder_emails', jobLabel, { processed, skipped, actions });
    } catch (err) {
        console.error(`[cron] ${jobLabel} error:`, err.message);
        return logCronRun('reminder_emails', jobLabel, { processed, skipped, actions, error: err.message });
    }
}

// ──────────────────────────────────────────────────────────────────────────────
// JOB 3: Overdue Marker — runs daily at 00:05
// Marks unpaid invoices as overdue when dueDate has passed.
// ──────────────────────────────────────────────────────────────────────────────
export async function runOverdueMarker() {
    const jobLabel = 'Overdue Marker';
    const actions = [];
    let processed = 0, skipped = 0;
    try {
        const db = getAdminDb();
        const now = new Date();
        now.setHours(0, 0, 0, 0);

        const invSnap = await db.ref('adminData/invoices').once('value');
        const invoices = invSnap.val() || {};
        const updates = {};

        for (const [invId, inv] of Object.entries(invoices)) {
            if (inv.status !== 'unpaid') { skipped++; continue; }
            if (!inv.dueDate) { skipped++; continue; }
            const due = new Date(inv.dueDate);
            due.setHours(0, 0, 0, 0);
            if (due.getTime() < now.getTime()) {
                updates[`adminData/invoices/${invId}/status`] = 'overdue';
                processed++;
                actions.push({
                    invoiceId: invId,
                    invoiceNumber: inv.invoiceNumber || invId,
                    client: inv.clientName || '—',
                    action: 'Marked overdue',
                    status: 'success',
                });
            } else {
                skipped++;
            }
        }

        if (Object.keys(updates).length > 0) await db.ref().update(updates);

        console.log(`[cron] ${jobLabel}: marked=${processed} skipped=${skipped}`);
        return logCronRun('overdue_marker', jobLabel, { processed, skipped, actions });
    } catch (err) {
        console.error(`[cron] ${jobLabel} error:`, err.message);
        return logCronRun('overdue_marker', jobLabel, { processed, skipped, actions, error: err.message });
    }
}

// ──────────────────────────────────────────────────────────────────────────────
// JOB 4: Auto Suspend — runs daily at 10:00
// Suspends services overdue past the grace period (only if enabled).
// Never cancels/terminates accounts — admin must do that manually.
// ──────────────────────────────────────────────────────────────────────────────
export async function runAutoSuspend() {
    const jobLabel = 'Auto Suspend';
    const actions = [];
    let processed = 0, skipped = 0;
    try {
        const db = getAdminDb();
        const config = await getConfig();

        if (!config.autoSuspendEnabled) {
            console.log('[cron] Auto Suspend is DISABLED — skipping.');
            return logCronRun('auto_suspend', jobLabel, { processed: 0, skipped: 0, actions: [{ action: 'Skipped — auto-suspend disabled', status: 'skipped' }] });
        }

        const gracePeriodMs = (config.gracePeriodDays || 3) * 24 * 60 * 60 * 1000;
        const now = Date.now();
        const suspendCutoff = now - gracePeriodMs;

        const [svcsSnap, clientsSnap, invSnap, reminderSnap] = await Promise.all([
            db.ref('adminData/services').once('value'),
            db.ref('adminData/clients').once('value'),
            db.ref('adminData/invoices').once('value'),
            db.ref('adminData/reminderLog').once('value'),
        ]);

        const services = svcsSnap.val() || {};
        const clients = clientsSnap.val() || {};
        const invoices = invSnap.val() || {};
        const reminders = reminderSnap.val() || {};

        const unpaidByService = {};
        Object.values(invoices).forEach(inv => {
            if (inv.serviceId && (inv.status === 'unpaid' || inv.status === 'overdue')) {
                unpaidByService[inv.serviceId] = inv;
            }
        });

        for (const [svcId, service] of Object.entries(services)) {
            if (service.status !== 'active') { skipped++; continue; }
            if (!service.expiryDate) { skipped++; continue; }

            const expiry = new Date(service.expiryDate).getTime();
            if (isNaN(expiry) || expiry > suspendCutoff) { skipped++; continue; }

            const cycleKey = reminderCycleKey(service.expiryDate);
            const log = reminders[svcId] || {};
            if (log.suspended && log.cycleKey === cycleKey) { skipped++; continue; }

            const invoice = unpaidByService[svcId];
            // If no invoice exists but service is expired past the invoiceLeadDays window,
            // suspend anyway — the invoice couldn't be generated (e.g., no client email).
            // If no invoice and still within the lead window, wait for invoice to be created first.
            if (!invoice) {
                const daysPastExpiry = (now - expiry) / (24 * 60 * 60 * 1000);
                if (daysPastExpiry < (config.invoiceLeadDays || 14)) { skipped++; continue; }
            }

            let client = clients[service.clientId];
            if (!client) client = Object.values(clients).find(c => c.id === service.clientId);
            const clientName = client
                ? (`${client.firstName || ''} ${client.lastName || ''}`.trim() || client.name || service.clientName || client.email || '—')
                : (service.clientName || '—');

            try {
                await suspendServiceOnServer(service);

                await db.ref(`adminData/services/${svcId}/status`).set('suspended');
                await db.ref(`adminData/reminderLog/${svcId}`).update({ suspended: true, cycleKey, suspendedAt: new Date().toISOString() });

                if (client?.email) {
                    try {
                        await sendSuspensionNoticeEmail({
                            name: clientName,
                            email: client.email,
                            domain: service.domain || service.planName,
                            planName: service.planName,
                            invoiceNumber: invoice?.invoiceNumber || null,
                            total: invoice?.total || 0,
                            currency: invoice?.currency || 'PKR',
                        });
                    } catch (emailErr) {
                        console.warn(`[cron suspend] email failed for ${client.email}:`, emailErr.message);
                    }
                }

                processed++;
                actions.push({
                    serviceId: svcId,
                    domain: service.domain || '—',
                    client: clientName,
                    action: 'Service suspended',
                    invoiceNumber: invoice?.invoiceNumber || '—',
                    status: 'success',
                });
            } catch (err) {
                console.error(`[cron suspend] failed for ${svcId}:`, err.message);
                actions.push({
                    serviceId: svcId,
                    domain: service.domain || '—',
                    client: clientName,
                    action: 'Suspension FAILED',
                    status: 'error',
                    note: err.message,
                });
            }
        }

        console.log(`[cron] ${jobLabel}: suspended=${processed} skipped=${skipped}`);
        return logCronRun('auto_suspend', jobLabel, { processed, skipped, actions });
    } catch (err) {
        console.error(`[cron] ${jobLabel} error:`, err.message);
        return logCronRun('auto_suspend', jobLabel, { processed, skipped, actions, error: err.message });
    }
}

// ── Email helpers for cron ─────────────────────────────────────────────────────
const CURRENCY_SYMBOLS = { PKR: 'Rs ', USD: '$', GBP: '£', EUR: '€', AED: 'AED ', INR: '₹', CAD: 'C$', AUD: 'A$' };
function fmtAmt(amount, currency = 'PKR') {
    const sym = CURRENCY_SYMBOLS[currency] ?? (currency + ' ');
    const n = parseFloat(amount) || 0;
    return sym + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtDate(dateStr) {
    try { return new Date(dateStr).toLocaleDateString('en-GB', { day: '2-digit', month: 'long', year: 'numeric' }); }
    catch { return dateStr; }
}

async function sendRenewalInvoiceEmail({ name, email, invoiceNumber, domain, planName, billingCycle, total, dueDate, currency, paymentMethods = [] }) {
    const pmHtml = renderPaymentMethodsHtml(paymentMethods);
    const body = `
    <p class="greeting">Hi ${name},</p>
    <p>Your renewal invoice is ready for <strong>${domain}</strong>. Please settle it before the due date to avoid any interruption to your service.</p>
    <div class="info-box">
      <p><strong>Invoice Number:</strong> ${invoiceNumber}</p>
      <p><strong>Plan:</strong> ${planName} — ${cycleLabel(billingCycle)}</p>
      <p><strong>Amount Due:</strong> ${fmtAmt(total, currency)}</p>
      <p><strong>Due Date:</strong> ${fmtDate(dueDate)}</p>
    </div>
    <div style="text-align:center;margin:28px 0">
      <a href="${SITE_URL}/client-area" class="btn">Pay Now</a>
    </div>
    ${pmHtml}
    <hr class="divider">
    <p class="note">If you have already made a payment, please allow up to 24 hours for it to be reflected in your account.</p>
  `;
    return sendEmail({
        to: email,
        subject: `Renewal Invoice ${invoiceNumber} — ${domain} — ${APP_NAME}`,
        htmlBody: htmlWrap(`Renewal Invoice ${invoiceNumber}`, body),
    });
}

async function sendReminderEmail({ name, email, domain, planName, expiryDate, daysLeft, invoiceNumber, total, currency, paymentMethods = [] }) {
    const urgency = daysLeft <= 1 ? '🚨 Final Warning' : daysLeft <= 3 ? '⚠️ Urgent' : '📢 Reminder';
    const urgencyColor = daysLeft <= 1 ? '#dc2626' : daysLeft <= 3 ? '#d97706' : '#2563eb';
    const pmHtml = renderPaymentMethodsHtml(paymentMethods);
    const body = `
    <p class="greeting">Hi ${name},</p>
    <p>This is a <span style="color:${urgencyColor};font-weight:700">${urgency}</span> — your hosting service for <strong>${domain}</strong> expires in <strong>${daysLeft} day${daysLeft !== 1 ? 's' : ''}</strong>.</p>
    <div class="info-box">
      <p><strong>Service:</strong> ${planName}</p>
      <p><strong>Domain:</strong> ${domain}</p>
      <p><strong>Expires:</strong> ${fmtDate(expiryDate)}</p>
      ${invoiceNumber ? `<p><strong>Invoice:</strong> ${invoiceNumber} — ${fmtAmt(total, currency)}</p>` : `<p><strong>Amount Due:</strong> ${fmtAmt(total, currency)}</p>`}
    </div>
    ${daysLeft <= 3 ? `<p style="color:${urgencyColor};font-weight:600">⚠️ Failure to renew within ${daysLeft} day${daysLeft !== 1 ? 's' : ''} may result in service suspension and potential data loss.</p>` : ''}
    <div style="text-align:center;margin:28px 0">
      <a href="${SITE_URL}/client-area" class="btn" style="background:${urgencyColor}">Renew Now</a>
    </div>
    ${pmHtml}
    <hr class="divider">
    <p class="note">Questions? Contact our support team at ${SITE_URL}/support</p>
  `;
    return sendEmail({
        to: email,
        subject: `${urgency}: ${domain} expires in ${daysLeft} day${daysLeft !== 1 ? 's' : ''} — ${APP_NAME}`,
        htmlBody: htmlWrap(`Service Expiry Notice`, body),
    });
}

async function sendSuspensionNoticeEmail({ name, email, domain, planName, invoiceNumber, total, currency }) {
    const body = `
    <p class="greeting">Hi ${name},</p>
    <p>Your hosting service for <strong>${domain}</strong> has been <span style="color:#dc2626;font-weight:700">suspended</span> due to a non-payment of an overdue invoice.</p>
    <div class="info-box">
      <p><strong>Service:</strong> ${planName}</p>
      <p><strong>Domain:</strong> ${domain}</p>
      ${invoiceNumber ? `<p><strong>Outstanding Invoice:</strong> ${invoiceNumber} — ${fmtAmt(total, currency)}</p>` : ''}
    </div>
    <p>To restore your service, please log in to your client area and settle the outstanding invoice. Your data is safe and your account will be reactivated immediately upon payment confirmation.</p>
    <div style="text-align:center;margin:28px 0">
      <a href="${SITE_URL}/client-area" class="btn" style="background:#dc2626">Pay &amp; Reactivate</a>
    </div>
    <hr class="divider">
    <p class="note">If you believe this suspension is in error, please contact our support team immediately.</p>
  `;
    return sendEmail({
        to: email,
        subject: `Service Suspended — ${domain} — ${APP_NAME}`,
        htmlBody: htmlWrap(`Service Suspended`, body),
    });
}

// ── Malware scan cron ─────────────────────────────────────────────────────────
async function runMalwareScan() {
    const jobLabel = 'WP Malware Scan';
    let scanned = 0, infected = 0, errors = 0;
    const db = getAdminDb();

    try {
        const sitesSnap = await db.ref('adminData/wpSites').once('value');
        const sites = [];
        sitesSnap.forEach(c => {
            const s = c.val();
            if (s.status === 'active' && s.domain && s.serverId && s.linuxUser) {
                sites.push({ id: c.key, ...s });
            }
        });

        const adminEmailSnap = await db.ref('adminData/settings/adminEmail').once('value');
        const adminEmail = adminEmailSnap.val() || process.env.ADMIN_EMAIL;

        for (const site of sites) {
            try {
                const jobId = `job_scan_${Date.now().toString(36)}`;
                const jobRef = db.ref(`adminData/agentJobs/${jobId}`);
                await jobRef.set({
                    jobId, serverId: site.serverId, command: 'scan-malware',
                    payload: { siteId: site.id, domain: site.domain, linuxUser: site.linuxUser },
                    status: 'pending', createdAt: new Date().toISOString(),
                });

                // Wait up to 120s for each site
                const result = await new Promise((resolve) => {
                    let done = false;
                    const timeout = setTimeout(() => {
                        if (!done) { done = true; resolve(null); }
                    }, 120000);
                    jobRef.on('value', snap => {
                        const job = snap.val();
                        if (job && (job.status === 'done' || job.status === 'error')) {
                            if (!done) {
                                done = true;
                                clearTimeout(timeout);
                                jobRef.off('value');
                                resolve(job.result || null);
                            }
                        }
                    });
                });

                if (!result) { errors++; continue; }

                await db.ref(`adminData/wpSites/${site.id}`).update({
                    lastScanStatus : result.infected ? 'infected' : 'clean',
                    lastScanAt     : result.scannedAt || new Date().toISOString(),
                    lastScanCount  : result.count || 0,
                    lastScanMethod : result.method || 'pattern',
                });
                scanned++;

                if (result.infected && result.count > 0) {
                    infected++;
                    const alertId = `alert_${Date.now().toString(36)}_${site.id}`;
                    await db.ref(`adminData/malwareAlerts/${alertId}`).set({
                        alertId, siteId: site.id, domain: site.domain,
                        serverId: site.serverId, clientId: site.clientId,
                        files: result.files || [], count: result.count,
                        method: result.method, status: 'open',
                        detectedAt: result.scannedAt || new Date().toISOString(),
                        source: 'cron',
                    });

                    if (adminEmail) {
                        try {
                            const { malwareAlertAdminEmail } = await import('./wpHostingEmails.js');
                            const { sendEmail } = await import('./email.js');
                            await sendEmail({
                                to: adminEmail,
                                subject: `[Eccohost Alert] Malware on ${site.domain} — ${result.count} file(s)`,
                                bodyHtml: malwareAlertAdminEmail({ domain: site.domain, count: result.count, files: result.files, siteId: site.id }),
                            });
                        } catch (emailErr) {
                            console.warn(`[cron malware] email failed for ${site.domain}:`, emailErr.message);
                        }
                    }
                }
            } catch (err) {
                errors++;
                console.error(`[cron malware] failed for ${site.domain}:`, err.message);
            }
        }

        console.log(`[cron] ${jobLabel}: scanned=${scanned} infected=${infected} errors=${errors}`);
        return logCronRun('malware_scan', jobLabel, { scanned, infected, errors });
    } catch (err) {
        console.error(`[cron] ${jobLabel} error:`, err.message);
        return logCronRun('malware_scan', jobLabel, { scanned, infected, errors, error: err.message });
    }
}

// ── Job runner (for manual triggers from admin API) ───────────────────────────
const JOB_MAP = {
    invoice_generator: runInvoiceGenerator,
    reminder_emails: runReminderEmails,
    overdue_marker: runOverdueMarker,
    auto_suspend: runAutoSuspend,
    malware_scan: runMalwareScan,
};

export async function runJob(jobId) {
    const fn = JOB_MAP[jobId];
    if (!fn) throw new Error(`Unknown job: ${jobId}`);
    return fn();
}

// ── Scheduler ─────────────────────────────────────────────────────────────────
export function initCron() {
    cron.schedule('0 8 * * *', () => { runInvoiceGenerator().catch(e => console.error('[cron] invoice_generator crash:', e.message)); }, { timezone: 'UTC' });
    cron.schedule('0 9 * * *', () => { runReminderEmails().catch(e => console.error('[cron] reminder_emails crash:', e.message)); }, { timezone: 'UTC' });
    cron.schedule('5 0 * * *', () => { runOverdueMarker().catch(e => console.error('[cron] overdue_marker crash:', e.message)); }, { timezone: 'UTC' });
    cron.schedule('0 10 * * *', () => { runAutoSuspend().catch(e => console.error('[cron] auto_suspend crash:', e.message)); }, { timezone: 'UTC' });
    cron.schedule('0 3 * * *', () => { runMalwareScan().catch(e => console.error('[cron] malware_scan crash:', e.message)); }, { timezone: 'UTC' });
    console.log('[cron] Scheduler initialized — 5 jobs registered (UTC)');
}
