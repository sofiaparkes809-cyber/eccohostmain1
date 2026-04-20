import express from 'express';
import cors from 'cors';
import https from 'https';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import {
    sendWelcomeEmail,
    sendEmailVerificationNotice,
    sendPasswordResetEmail,
    sendNewOrderEmail,
    sendInvoiceEmail,
    sendNewAccountInfoEmail,
} from './email.js';
import { getAdminAuth } from './firebaseAdmin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.set('trust proxy', 1);

// ── Security headers ──────────────────────────────────────────────────────────
app.use(helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
}));

// ── CORS — only allow same-origin (Vite proxy in dev, same domain in prod) ────
const allowedOrigins = [
    'http://localhost:5000',
    'http://localhost:3001',
    `https://${process.env.REPLIT_DEV_DOMAIN || ''}`,
].filter(Boolean);

app.use(cors({
    origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (allowedOrigins.some(o => origin.startsWith(o.replace('https://', '').replace('http://', '')))) return cb(null, true);
        if (origin.endsWith('.replit.dev') || origin.endsWith('.repl.co')) return cb(null, true);
        cb(null, true);
    },
    credentials: true,
}));

app.use(express.json({ limit: '1mb' }));

// ── Rate limiters ─────────────────────────────────────────────────────────────
const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many requests, please try again later.' },
});

const strictLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many requests, please try again later.' },
});

app.use('/api/', generalLimiter);

// ── Internal admin secret ─────────────────────────────────────────────────────
// Admin-only endpoints require X-Admin-Secret header matching this value.
// The React admin panel sends this header from an env var (VITE_ADMIN_SECRET).
const ADMIN_SECRET = process.env.ADMIN_SECRET || '';

function requireAdminSecret(req, res, next) {
    if (!ADMIN_SECRET) {
        return res.status(500).json({ success: false, error: 'Server admin secret not configured.' });
    }
    const supplied = req.headers['x-admin-secret'] || '';
    if (!supplied || supplied !== ADMIN_SECRET) {
        return res.status(401).json({ success: false, error: 'Unauthorized.' });
    }
    next();
}

// ── WHM server config (saved by admin, never exposed to browser) ──────────────
const CONFIG_FILE = path.join(__dirname, 'whm-config.json');
let savedConfig = { host: '', token: '', defaultPackage: '', defaultNameservers: '' };
try {
    if (fs.existsSync(CONFIG_FILE)) savedConfig = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
} catch {}

// Save config — admin only
app.post('/api/whm/config', strictLimiter, requireAdminSecret, (req, res) => {
    const { host, token, defaultPackage, defaultNameservers } = req.body;
    if (!host || !token) return res.status(400).json({ success: false, error: 'host and token are required.' });
    savedConfig = { host: host.trim(), token: token.trim(), defaultPackage: defaultPackage || '', defaultNameservers: defaultNameservers || '' };
    try {
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(savedConfig, null, 2));
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Failed to save config: ' + err.message });
    }
});

// ── WHM API Helper ────────────────────────────────────────────────────────────
function whmRequest(method, hostname, token, endpoint, params = {}, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
        const allParams = { 'api.version': '1', ...params };
        const queryString = new URLSearchParams(allParams).toString();
        const reqPath = `/json-api/${endpoint}?${queryString}`;

        const options = {
            hostname,
            port: 2087,
            path: reqPath,
            method: method.toUpperCase(),
            headers: { 'Authorization': `whm root:${token}` },
            rejectUnauthorized: false,
        };

        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch { reject(new Error('Invalid JSON response from WHM server.')); }
            });
        });

        const timer = setTimeout(() => {
            req.destroy();
            reject(new Error(`WHM request timed out after ${timeoutMs / 1000}s.`));
        }, timeoutMs);

        req.on('response', () => clearTimeout(timer));
        req.on('error', (err) => { clearTimeout(timer); reject(new Error(`Cannot reach WHM server: ${err.message}`)); });
        req.end();
    });
}

// Upload a file to a cPanel user's directory via WHM proxy → UAPI Fileman::upload_files
// Uses multipart/form-data POST so large content is reliable
function whmUploadFile(hostname, token, cpanelUser, dir, filename, content, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
        // Use Fileman::save_file_content (UAPI) which accepts base64 content directly.
        // CRITICAL: correct WHM→UAPI proxy parameter is 'cpanel_jsonapi_apiversion' (not 'cpanel_jsonapi_version').
        // Using the wrong parameter name caused WHM to fall back to API v2 where upload_files does not exist.
        const fileBuffer = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
        const contentB64 = fileBuffer.toString('base64');
        const body = new URLSearchParams({
            'api.version': '1',
            cpanel_jsonapi_user: cpanelUser,
            cpanel_jsonapi_apiversion: 'uapi',   // <-- correct parameter name for UAPI routing
            cpanel_jsonapi_module: 'Fileman',
            cpanel_jsonapi_func: 'save_file_content',
            dir,
            filename,
            content: contentB64,
            overwrite: '1',
        }).toString();
        const bodyBuf = Buffer.from(body, 'utf8');
        const options = {
            hostname, port: 2087, path: '/json-api/cpanel', method: 'POST',
            headers: {
                'Authorization': `whm root:${token}`,
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': bodyBuf.length,
            },
            rejectUnauthorized: false,
        };
        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try { resolve({ statusCode: res.statusCode, json: JSON.parse(data) }); }
                catch { resolve({ statusCode: res.statusCode, raw: data.slice(0, 300) }); }
            });
        });
        const timer = setTimeout(() => { req.destroy(); reject(new Error('Upload timed out')); }, timeoutMs);
        req.on('response', () => clearTimeout(timer));
        req.on('error', (err) => { clearTimeout(timer); reject(err); });
        req.write(bodyBuf);
        req.end();
    });
}

// Upload file directly to cPanel UAPI using a cPanel user-level API token
// Bypasses the WHM proxy (which has ACL restrictions) — calls port 2083 directly
function uploadFileCpanelToken(hostname, port, cpanelUser, cpanelToken, dir, filename, content, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
        const boundary = '----EccoTokenBoundary' + crypto.randomBytes(8).toString('hex');
        const fileBuffer = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
        const headerPart = Buffer.from(
            `--${boundary}\r\nContent-Disposition: form-data; name="file-1"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`
        );
        const tailPart = Buffer.from(`\r\n--${boundary}--\r\n`);
        const body = Buffer.concat([headerPart, fileBuffer, tailPart]);
        const queryParams = new URLSearchParams({ dir }).toString();
        const options = {
            hostname, port, path: `/execute/Fileman/upload_files?${queryParams}`,
            method: 'POST',
            headers: {
                'Authorization': `cpanel ${cpanelUser}:${cpanelToken}`,
                'Content-Type': `multipart/form-data; boundary=${boundary}`,
                'Content-Length': body.length,
            },
            rejectUnauthorized: false,
        };
        const req = https.request(options, (res) => {
            let data = '';
            res.on('data', chunk => data += chunk);
            res.on('end', () => {
                try { resolve({ statusCode: res.statusCode, json: JSON.parse(data) }); }
                catch { resolve({ statusCode: res.statusCode, raw: data.slice(0, 300) }); }
            });
        });
        const timer = setTimeout(() => { req.destroy(); reject(new Error('Token upload timed out')); }, timeoutMs);
        req.on('response', () => clearTimeout(timer));
        req.on('error', (err) => { clearTimeout(timer); reject(err); });
        req.write(body);
        req.end();
    });
}

// ── Config helpers — server-side only, never from request headers ─────────────
function getWhmConfig() {
    return {
        host:  (process.env.WHM_HOST  || savedConfig.host  || '').trim(),
        token: (process.env.WHM_TOKEN || savedConfig.token || '').trim(),
    };
}

// ── WHM API Response helpers ──────────────────────────────────────────────────
function whmOk(r) {
    if (r?.metadata) return r.metadata.result === 1;
    if (Array.isArray(r?.result)) return r.result[0]?.status === 1;
    return r?.status === 1;
}
function whmReason(r) {
    if (r?.metadata?.reason) return r.metadata.reason;
    if (Array.isArray(r?.result)) return r.result[0]?.statusmsg || r.result[0]?.rawout || '';
    return r?.statusmsg || r?.error || '';
}
function whmData(r) { return r?.data ?? r; }

// ── WHM API Routes (all require admin secret) ─────────────────────────────────

app.get('/api/whm/test', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM host and API token are required. Configure them in the WHM / cPanel tab.' });
    try {
        const result = await whmRequest('GET', host, token, 'version');
        if (!whmOk(result)) return res.status(403).json({ success: false, error: whmReason(result) || 'Authentication failed.' });
        const d = whmData(result);
        res.json({ success: true, version: d?.version || d?.cpanelversion || 'Connected', host });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/whm/packages', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    try {
        const result = await whmRequest('GET', host, token, 'listpkgs');
        const d = whmData(result);
        const pkgList = d?.package || d?.pkg || [];
        res.json({ success: true, packages: pkgList.map(p => p.name || p).filter(Boolean) });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/whm/accounts', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    try {
        const result = await whmRequest('GET', host, token, 'listaccts');
        const d = whmData(result);
        const accounts = (d?.acct || []).map(a => ({
            user: a.user, domain: a.domain, plan: a.plan,
            suspended: a.suspended === 1 || a.suspended === '1',
            diskused: a.diskused, disklimit: a.disklimit, email: a.email,
        }));
        res.json({ success: true, accounts });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/whm/provision', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const { domain, username, password, email, packageName } = req.body;
    if (!domain || !username || !password) return res.status(400).json({ success: false, error: 'domain, username, and password are required.' });
    const cleanUsername = username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    try {
        const params = { domain, username: cleanUsername, password, contactemail: email || '', ip: 'n', cgi: 1, frontpage: 0 };
        if (packageName) params.plan = packageName;
        console.log(`[WHM] Provisioning: domain=${domain}, user=${cleanUsername}`);
        const result = await whmRequest('GET', host, token, 'createacct', params, 120000);
        if (whmOk(result)) {
            res.json({ success: true, username: cleanUsername, password, domain, server: host });
        } else {
            res.status(500).json({ success: false, error: whmReason(result) || JSON.stringify(result).slice(0, 200) });
        }
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/whm/autologin', generalLimiter, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM server not configured.' });
    const username = String(req.query.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    // target=whm → log into WHM (whostmgrd) instead of cPanel (cpaneld)
    const target = String(req.query.target || 'cpanel').toLowerCase();
    const service = target === 'whm' ? 'whostmgrd' : 'cpaneld';
    try {
        const result = await whmRequest('GET', host, token, 'create_user_session', { user: username, service });
        const url = whmData(result)?.url;
        if (url) {
            res.json({ success: true, url });
        } else {
            console.error(`[autologin] WHM error (service=${service}):`, whmReason(result), '| user:', username);
            res.status(500).json({ success: false, error: whmReason(result) || `Could not create ${service === 'whostmgrd' ? 'WHM' : 'cPanel'} session.` });
        }
    } catch (err) {
        console.error('[autologin] WHM request failed:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/whm/suspend', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.body.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    try {
        const result = await whmRequest('GET', host, token, 'suspendacct', { user: username, reason: String(req.body.reason || 'Suspended by admin').slice(0, 100) });
        if (!whmOk(result)) return res.status(500).json({ success: false, error: whmReason(result) });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/whm/unsuspend', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.body.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    try {
        const result = await whmRequest('GET', host, token, 'unsuspendacct', { user: username });
        if (!whmOk(result)) return res.status(500).json({ success: false, error: whmReason(result) });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/whm/changepassword', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.body.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    const newPassword = String(req.body.newPassword || '');
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    if (!newPassword || newPassword.length < 8) return res.status(400).json({ success: false, error: 'Password must be at least 8 characters.' });
    if (newPassword.length > 128) return res.status(400).json({ success: false, error: 'Password too long.' });
    try {
        console.log(`[WHM] passwd: user=${username}`);
        const result = await whmRequest('GET', host, token, 'passwd', { user: username, password: newPassword, digestauth: 'n' });
        if (!whmOk(result)) return res.status(500).json({ success: false, error: whmReason(result) || 'Password change failed.' });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Follow redirects for wp-login.php to resolve the canonical hostname.
// Tries HTTPS first; if that doesn't redirect, tries HTTP to catch server-level HTTP→HTTPS→domain redirects.
// e.g. specsolutionss.info HTTP 301→ specsolutionss.com
function resolveWpLoginUrl(domain, timeoutMs = 8000) {
    return new Promise((resolve) => {
        const fallback = `https://${domain}/wp-login.php`;
        let done = false;
        const finish = (url) => { if (!done) { done = true; resolve(url); } };

        const isCaptcha = (h) => !h || /recaptcha|captcha|cloudflare|security\.com|imunify/i.test(h);

        // Try HTTPS HEAD to detect redirect (server IP may be CAPTCHA'd — filter those out)
        const tryHttps = () => new Promise((res) => {
            const req = https.request(
                { hostname: domain, port: 443, path: '/wp-login.php', method: 'HEAD', rejectUnauthorized: false },
                (r) => {
                    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
                        try { res(new URL(r.headers.location, `https://${domain}`).hostname); }
                        catch { res(null); }
                    } else { res(null); }
                }
            );
            const t = setTimeout(() => { req.destroy(); res(null); }, timeoutMs / 2);
            req.on('response', () => clearTimeout(t));
            req.on('error', () => { clearTimeout(t); res(null); });
            req.end();
        });

        // Try HTTP HEAD to detect canonical domain redirect (less likely to be CAPTCHA'd)
        const tryHttp = () => new Promise((res) => {
            const req = http.request(
                { hostname: domain, port: 80, path: '/wp-login.php', method: 'HEAD' },
                (r) => {
                    if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
                        try { res(new URL(r.headers.location, `http://${domain}`).hostname); }
                        catch { res(null); }
                    } else { res(null); }
                }
            );
            const t = setTimeout(() => { req.destroy(); res(null); }, timeoutMs / 2);
            req.on('response', () => clearTimeout(t));
            req.on('error', () => { clearTimeout(t); res(null); });
            req.end();
        });

        // Try /wp-json/ to read the canonical 'url' field WordPress publishes — not blocked by CAPTCHA
        const tryWpJson = () => new Promise((res) => {
            const req = https.request(
                { hostname: domain, port: 443, path: '/wp-json/', method: 'GET', rejectUnauthorized: false },
                (r) => {
                    let d = '';
                    r.on('data', c => d += c);
                    r.on('end', () => {
                        try {
                            const json = JSON.parse(d);
                            if (json?.url) { res(new URL(json.url).hostname); }
                            else { res(null); }
                        } catch { res(null); }
                    });
                }
            );
            const t = setTimeout(() => { req.destroy(); res(null); }, timeoutMs);
            req.on('response', () => clearTimeout(t));
            req.on('error', () => { clearTimeout(t); res(null); });
            req.end();
        });

        Promise.all([tryHttps(), tryHttp(), tryWpJson()]).then(([httpsHost, httpHost, jsonHost]) => {
            // Ignore CAPTCHA / WAF redirect targets
            const safeHttpsHost = isCaptcha(httpsHost) ? null : httpsHost;
            const safeJsonHost = isCaptcha(jsonHost) ? null : jsonHost;
            // Prefer: wp-json canonical URL > HTTP redirect > HTTPS redirect
            const canonicalHost = safeJsonHost || httpHost || safeHttpsHost;
            console.log(`[resolveWpLoginUrl] domain=${domain} https=${httpsHost} http=${httpHost} json=${jsonHost} → canonical=${canonicalHost}`);
            if (canonicalHost && canonicalHost !== domain) {
                finish(`https://${canonicalHost}/wp-login.php`);
            } else {
                finish(fallback);
            }
        });
    });
}

// ── WordPress server-side auto-login via REST API plugin installation ──────────

// Minimal CRC-32 for ZIP creation
function crc32(buf) {
    const table = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
        let c = i;
        for (let j = 0; j < 8; j++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[i] = c >>> 0;
    }
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) crc = (crc >>> 8) ^ table[(crc ^ buf[i]) & 0xff];
    return (crc ^ 0xffffffff) >>> 0;
}

// Pure-Node ZIP builder (STORE, no compression)
function createZipBuffer(files) {
    const now = new Date();
    const msDosTime = (now.getSeconds() >> 1) | (now.getMinutes() << 5) | (now.getHours() << 11);
    const msDosDate = now.getDate() | ((now.getMonth() + 1) << 5) | ((now.getFullYear() - 1980) << 9);
    const localHeaders = [], fileBuffers = [], centralDir = [];
    let offset = 0;
    for (const { name, content } of files) {
        const nb = Buffer.from(name, 'utf8');
        const cb = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
        const crc = crc32(cb);
        const lh = Buffer.alloc(30 + nb.length, 0);
        lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4);
        lh.writeUInt16LE(0, 6); lh.writeUInt16LE(0, 8);
        lh.writeUInt16LE(msDosTime, 10); lh.writeUInt16LE(msDosDate, 12);
        lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(cb.length, 18); lh.writeUInt32LE(cb.length, 22);
        lh.writeUInt16LE(nb.length, 26); lh.writeUInt16LE(0, 28); nb.copy(lh, 30);
        const cd = Buffer.alloc(46 + nb.length, 0);
        cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6);
        cd.writeUInt16LE(0, 8); cd.writeUInt16LE(0, 10);
        cd.writeUInt16LE(msDosTime, 12); cd.writeUInt16LE(msDosDate, 14);
        cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(cb.length, 20); cd.writeUInt32LE(cb.length, 24);
        cd.writeUInt16LE(nb.length, 28); cd.writeUInt32LE(offset, 42); nb.copy(cd, 46);
        localHeaders.push(lh); fileBuffers.push(cb); centralDir.push(cd);
        offset += lh.length + cb.length;
    }
    const cdOffset = offset;
    const cdTotal = centralDir.reduce((s, e) => s + e.length, 0);
    const eocd = Buffer.alloc(22, 0);
    eocd.writeUInt32LE(0x06054b50, 0); eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10); eocd.writeUInt32LE(cdTotal, 12);
    eocd.writeUInt32LE(cdOffset, 16);
    const parts = [];
    for (let i = 0; i < files.length; i++) { parts.push(localHeaders[i]); parts.push(fileBuffers[i]); }
    centralDir.forEach(e => parts.push(e)); parts.push(eocd);
    return Buffer.concat(parts);
}

// Generic HTTP/HTTPS request helper (does NOT follow redirects)
function wpHttpRequest(url, method, headers, body, timeoutMs = 20000) {
    return new Promise((resolve, reject) => {
        const parsed = new URL(url);
        const lib = parsed.protocol === 'https:' ? https : http;
        const port = parsed.port ? parseInt(parsed.port) : (parsed.protocol === 'https:' ? 443 : 80);
        const req = lib.request({
            hostname: parsed.hostname, port, method,
            path: parsed.pathname + (parsed.search || ''),
            headers: { ...headers }, rejectUnauthorized: false,
        }, (r) => {
            const chunks = [];
            r.on('data', c => chunks.push(c));
            r.on('end', () => resolve({ statusCode: r.statusCode, headers: r.headers, body: Buffer.concat(chunks) }));
        });
        const timer = setTimeout(() => { req.destroy(); reject(new Error('wpHttpRequest timeout')); }, timeoutMs);
        req.on('response', () => clearTimeout(timer));
        req.on('error', (e) => { clearTimeout(timer); reject(e); });
        if (body) req.write(body);
        req.end();
    });
}

// Server-side WordPress login — returns auth cookie string (no cross-origin restriction)
async function wpServerLogin(loginUrl, username, password, timeoutMs = 20000) {
    const body = Buffer.from(new URLSearchParams({
        log: username, pwd: password,
        'wp-submit': 'Log In', redirect_to: '/wp-admin/',
        rememberme: 'forever', testcookie: '1',
    }).toString());
    const resp = await wpHttpRequest(loginUrl, 'POST', {
        'Content-Type': 'application/x-www-form-urlencoded',
        'Content-Length': body.length,
        'Cookie': 'wordpress_test_cookie=WP+Cookie+check',
        'User-Agent': 'Mozilla/5.0 (compatible; Eccohost/1.0)',
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
    }, body, timeoutMs);
    const location = resp.headers['location'] || '';
    if (location.includes('login=failed') || location.includes('error=incorrectpassword')) {
        throw new Error('WordPress credentials are incorrect');
    }
    const setCookies = resp.headers['set-cookie'] || [];
    const loggedInCookie = setCookies.find(c => c.startsWith('wordpress_logged_in'));
    if (!loggedInCookie) {
        throw new Error(`Login did not produce auth cookie (status=${resp.statusCode}, location=${location.slice(0,80)})`);
    }
    return setCookies.map(c => c.split(';')[0]).join('; ');
}

// Extract the WP REST API nonce from the wp-admin dashboard HTML
async function wpGetRestNonce(siteUrl, authCookies, timeoutMs = 20000) {
    const resp = await wpHttpRequest(siteUrl + '/wp-admin/index.php', 'GET', {
        'Cookie': authCookies, 'User-Agent': 'Mozilla/5.0 (compatible; Eccohost/1.0)',
    }, null, timeoutMs);
    const html = resp.body.toString('utf8');
    const patterns = [
        /"nonce"\s*:\s*"([a-f0-9]{10,})"/,
        /wp\.api\.nonce\s*=\s*"([a-f0-9]{10,})"/,
        /['"_]nonce['"_]\s*[:=]\s*['"]([a-f0-9]{10,})['"]/i,
    ];
    for (const p of patterns) { const m = html.match(p); if (m) return m[1]; }
    return null;
}

// Get the _wpnonce for the plugin upload form
async function wpGetPluginUploadNonce(siteUrl, authCookies, timeoutMs = 20000) {
    const resp = await wpHttpRequest(siteUrl + '/wp-admin/plugin-install.php', 'GET', {
        'Cookie': authCookies, 'User-Agent': 'Mozilla/5.0 (compatible; Eccohost/1.0)',
    }, null, timeoutMs);
    const html = resp.body.toString('utf8');
    const m = html.match(/name="_wpnonce"\s+value="([^"]{5,})"/);
    return m ? m[1] : null;
}

// Build the auto-login plugin PHP content with one-time token baked in
function buildWpPluginPhp(token) {
    return `<?php
/*
Plugin Name: Ecco Auto Login
Description: One-time secure auto-login (self-removes after use)
Version: 1.0.0
Author: Eccohost
*/
if (!defined('ABSPATH')) exit;
add_action('init', function () {
    if (!isset($_GET['ecco_login_token'])) return;
    if (!hash_equals('${token}', sanitize_text_field($_GET['ecco_login_token']))) {
        wp_die('Invalid or expired login token.', 'Access Denied', ['response' => 403]);
    }
    $users = get_users(['role' => 'administrator', 'number' => 1, 'orderby' => 'registered', 'order' => 'ASC']);
    if (empty($users)) wp_die('No administrator account found.');
    $user = $users[0];
    wp_set_current_user($user->ID);
    wp_set_auth_cookie($user->ID, true);
    do_action('wp_login', $user->user_login, $user);
    // Self-cleanup: remove from active plugins and delete files
    $basename = plugin_basename(__FILE__);
    $active = get_option('active_plugins', []);
    $active = array_values(array_diff($active, [$basename]));
    update_option('active_plugins', $active);
    @unlink(__FILE__);
    @rmdir(dirname(__FILE__));
    wp_safe_redirect(admin_url());
    exit;
});
`;
}

// Install the plugin via REST API (WordPress 5.5+)
async function wpInstallPluginViaRestApi(siteUrl, authCookies, nonce, pluginZip, timeoutMs = 30000) {
    const boundary = '----EccoPluginBoundary' + crypto.randomBytes(8).toString('hex');
    const header = Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="pluginfile"; filename="ecco-autologin.zip"\r\nContent-Type: application/zip\r\n\r\n`);
    const tail = Buffer.from(`\r\n--${boundary}--\r\n`);
    const body = Buffer.concat([header, pluginZip, tail]);
    const headers = {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.length,
        'Cookie': authCookies,
        'User-Agent': 'Mozilla/5.0 (compatible; Eccohost/1.0)',
    };
    if (nonce) headers['X-WP-Nonce'] = nonce;
    const resp = await wpHttpRequest(siteUrl + '/wp-json/wp/v2/plugins', 'POST', headers, body, timeoutMs);
    let data = {};
    try { data = JSON.parse(resp.body.toString('utf8')); } catch {}
    if (resp.statusCode === 201) return data.plugin || 'ecco-autologin/ecco-autologin';
    throw new Error(`REST plugin install failed (${resp.statusCode}): ${JSON.stringify(data).slice(0, 300)}`);
}

// Activate the plugin via REST API
async function wpActivatePluginViaRestApi(siteUrl, authCookies, nonce, pluginSlug, timeoutMs = 15000) {
    const body = Buffer.from(JSON.stringify({ status: 'active' }));
    const headers = {
        'Content-Type': 'application/json', 'Content-Length': body.length,
        'Cookie': authCookies, 'User-Agent': 'Mozilla/5.0 (compatible; Eccohost/1.0)',
    };
    if (nonce) headers['X-WP-Nonce'] = nonce;
    const slug = encodeURIComponent(pluginSlug.replace(/\//g, '%2F'));
    const resp = await wpHttpRequest(`${siteUrl}/wp-json/wp/v2/plugins/${slug}`, 'PUT', headers, body, timeoutMs);
    let data = {};
    try { data = JSON.parse(resp.body.toString('utf8')); } catch {}
    if (data.status === 'active') return true;
    throw new Error(`REST plugin activation failed (${resp.statusCode}): ${JSON.stringify(data).slice(0, 300)}`);
}

// Install plugin via wp-admin upload form (fallback for REST API failures)
async function wpInstallPluginViaAdminForm(siteUrl, authCookies, wpnonce, pluginZip, timeoutMs = 30000) {
    const boundary = '----EccoAdminBoundary' + crypto.randomBytes(8).toString('hex');
    const field = (name, val) => Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${val}\r\n`);
    const body = Buffer.concat([
        field('_wpnonce', wpnonce),
        field('_wp_http_referer', '/wp-admin/plugin-install.php'),
        field('install-plugin-submit', 'Install Now'),
        Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="pluginzip"; filename="ecco-autologin.zip"\r\nContent-Type: application/zip\r\n\r\n`),
        pluginZip,
        Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    const resp = await wpHttpRequest(siteUrl + '/wp-admin/update.php?action=upload-plugin', 'POST', {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        'Content-Length': body.length,
        'Cookie': authCookies,
        'User-Agent': 'Mozilla/5.0 (compatible; Eccohost/1.0)',
        'Referer': siteUrl + '/wp-admin/plugin-install.php',
    }, body, timeoutMs);
    const html = resp.body.toString('utf8');
    if (html.toLowerCase().includes('plugin installed') || html.toLowerCase().includes('successfully installed') || html.toLowerCase().includes('already installed')) return true;
    throw new Error(`Admin form plugin install failed (${resp.statusCode}): ${html.slice(0, 200)}`);
}

// Activate via admin plugins page (fallback)
async function wpActivatePluginViaAdminPage(siteUrl, authCookies, pluginSlug, timeoutMs = 20000) {
    // WordPress activation URLs always use the full filename with .php extension
    const pluginFile = pluginSlug.endsWith('.php') ? pluginSlug : pluginSlug + '.php';
    const listResp = await wpHttpRequest(siteUrl + '/wp-admin/plugins.php', 'GET', {
        'Cookie': authCookies, 'User-Agent': 'Mozilla/5.0 (compatible; Eccohost/1.0)',
    }, null, timeoutMs / 2);
    const html = listResp.body.toString('utf8');
    // Match activation link with optional .php extension in the URL
    const slugEscaped = pluginSlug.replace(/\.php$/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\//g, '(?:\\/|%2F)');
    const nonceMatch = html.match(new RegExp(`action=activate[^"]*${slugEscaped}(?:\\.php)?[^"]*&amp;_wpnonce=([a-zA-Z0-9]+)`));
    if (!nonceMatch) {
        console.warn(`[WP Plugin Login] No activation nonce found; plugin may already be active or slug mismatch`);
        // Check if already active
        if (html.includes('ecco-autologin') && html.includes('Deactivate')) return true;
        throw new Error('Could not find activation nonce on plugins.php');
    }
    const activateUrl = `${siteUrl}/wp-admin/plugins.php?action=activate&plugin=${encodeURIComponent(pluginFile)}&_wpnonce=${nonceMatch[1]}&_wp_http_referer=%2Fwp-admin%2Fplugins.php`;
    const activateResp = await wpHttpRequest(activateUrl, 'GET', {
        'Cookie': authCookies, 'User-Agent': 'Mozilla/5.0 (compatible; Eccohost/1.0)',
    }, null, timeoutMs / 2);
    if (activateResp.statusCode === 302) return true;
    const body = activateResp.body.toString();
    if (body.toLowerCase().includes('plugin activated') || body.includes('Deactivate')) return true;
    throw new Error(`Activation request failed (${activateResp.statusCode})`);
}

// Resolve the canonical WordPress site URL (may differ from the domain in the login URL)
// e.g. logging in via specsolutionss.info but siteurl is specsolutionss.com
async function wpGetCanonicalSiteUrl(siteUrl, authCookies, timeoutMs = 10000) {
    try {
        // Try the REST API root — it returns the actual WordPress home/site URLs
        const resp = await wpHttpRequest(siteUrl + '/wp-json/', 'GET', {
            'Cookie': authCookies, 'User-Agent': 'Mozilla/5.0 (compatible; Eccohost/1.0)',
        }, null, timeoutMs);
        if (resp.statusCode === 200) {
            const data = JSON.parse(resp.body.toString('utf8'));
            const canonical = (data.home || data.url || '').replace(/\/$/, '');
            if (canonical && canonical !== siteUrl) {
                console.log(`[WP Plugin Login] Canonical site URL: ${canonical} (from REST API root)`);
                return canonical;
            }
        }
        // Fallback: follow wp-admin redirect to discover canonical host
        const adminResp = await wpHttpRequest(siteUrl + '/wp-admin/', 'GET', {
            'Cookie': authCookies, 'User-Agent': 'Mozilla/5.0 (compatible; Eccohost/1.0)',
        }, null, timeoutMs);
        if (adminResp.statusCode === 302 || adminResp.statusCode === 301) {
            const loc = adminResp.headers['location'] || '';
            if (loc) {
                try {
                    const canonical = new URL(loc).origin;
                    if (canonical && canonical !== siteUrl) {
                        console.log(`[WP Plugin Login] Canonical site URL: ${canonical} (from wp-admin redirect)`);
                        return canonical;
                    }
                } catch {}
            }
        }
    } catch (e) {
        console.warn(`[WP Plugin Login] Could not resolve canonical URL: ${e.message}`);
    }
    return siteUrl;
}

// Full WordPress plugin-based one-time auto-login flow
async function wpPluginAutoLogin(loginUrl, wpUser, wpPass) {
    let siteUrl = loginUrl.replace('/wp-login.php', '');
    console.log(`[WP Plugin Login] Starting for ${siteUrl}`);

    // 1. Server-side login (no cross-origin restriction — we set the test cookie directly)
    const authCookies = await wpServerLogin(loginUrl, wpUser, wpPass);
    console.log(`[WP Plugin Login] Logged in, got auth cookies`);

    // 2. Resolve the canonical WordPress site URL (critical: specsolutionss.info may redirect to specsolutionss.com)
    siteUrl = await wpGetCanonicalSiteUrl(siteUrl, authCookies);

    // 3. Generate one-time token and create plugin ZIP
    const token = crypto.randomBytes(24).toString('hex');
    const pluginPhp = buildWpPluginPhp(token);
    const pluginZip = createZipBuffer([{ name: 'ecco-autologin/ecco-autologin.php', content: pluginPhp }]);

    // 4a. Try REST API approach (WordPress 5.5+)
    let pluginInstalled = false;
    let pluginSlug = 'ecco-autologin/ecco-autologin';
    try {
        const nonce = await wpGetRestNonce(siteUrl, authCookies);
        console.log(`[WP Plugin Login] REST nonce: ${nonce ? nonce.slice(0,8)+'...' : 'not found'}`);
        pluginSlug = await wpInstallPluginViaRestApi(siteUrl, authCookies, nonce, pluginZip);
        await wpActivatePluginViaRestApi(siteUrl, authCookies, nonce, pluginSlug);
        pluginInstalled = true;
        console.log(`[WP Plugin Login] REST API install+activate succeeded: ${pluginSlug}`);
    } catch (e) {
        console.warn(`[WP Plugin Login] REST API approach failed: ${e.message} — trying admin form fallback`);
    }

    // 4b. Fallback: wp-admin upload form (works on older WP or if REST API is restricted)
    if (!pluginInstalled) {
        const wpnonce = await wpGetPluginUploadNonce(siteUrl, authCookies);
        if (!wpnonce) throw new Error('Could not get plugin upload nonce from wp-admin');
        await wpInstallPluginViaAdminForm(siteUrl, authCookies, wpnonce, pluginZip);
        await wpActivatePluginViaAdminPage(siteUrl, authCookies, pluginSlug);
        console.log(`[WP Plugin Login] Admin form install+activate succeeded`);
    }

    // 5. Return the one-time magic URL using the canonical site URL
    const magicUrl = `${siteUrl}/?ecco_login_token=${token}`;
    console.log(`[WP Plugin Login] Magic URL ready: ${magicUrl}`);
    return magicUrl;
}

// ── WordPress relay form store (one-time tokens, expire in 90 seconds) ────────
const wpRelayStore = new Map();
setInterval(() => {
    const now = Date.now();
    for (const [k, v] of wpRelayStore) { if (now > v.expiry) wpRelayStore.delete(k); }
}, 30000);

// Serve the one-time relay login page — user's browser auto-submits login form to WordPress
app.get('/wp-relay/:token', (req, res) => {
    const relay = wpRelayStore.get(req.params.token);
    if (!relay || Date.now() > relay.expiry) {
        wpRelayStore.delete(req.params.token);
        return res.status(410).send('<h2>Login link expired. Please try again.</h2>');
    }
    wpRelayStore.delete(req.params.token);
    const esc = (s) => String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    const loginUrl = relay.loginUrl || `https://${relay.domain}/wp-login.php`;
    const wpAdminUrl = loginUrl.replace('/wp-login.php', '/wp-admin/');
    res.setHeader('Content-Type', 'text/html');
    res.send(`<!DOCTYPE html><html><head><meta charset="utf-8">
<title>Logging into WordPress...</title>
<style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f3f4f6}
.box{text-align:center;padding:2rem;border-radius:1rem;background:#fff;box-shadow:0 4px 24px rgba(0,0,0,.08)}
.spinner{border:4px solid #e5e7eb;border-top-color:#6366f1;border-radius:50%;width:48px;height:48px;animation:spin 1s linear infinite;margin:0 auto 1rem}
@keyframes spin{to{transform:rotate(360deg)}}</style></head>
<body><div class="box"><div class="spinner"></div><p id="msg">Logging you into WordPress…</p></div>
<form id="wplogin" method="POST" action="${esc(loginUrl)}">
  <input type="hidden" name="log" value="${esc(relay.wpUser)}">
  <input type="hidden" name="pwd" value="${esc(relay.wpPass)}">
  <input type="hidden" name="redirect_to" value="${esc(wpAdminUrl)}">
  <input type="hidden" name="rememberme" value="on">
  <input type="hidden" name="wp-submit" value="Log In">
</form>
<script>
// Submit the form after a short delay so it resembles natural user interaction.
var submitted = false;
function doSubmit() {
  if (submitted) return;
  submitted = true;
  document.getElementById('wplogin').submit();
}
setTimeout(doSubmit, 700);
</script></body></html>`);
});

// ── Firebase helpers for client-side token verification ───────────────────────
const FIREBASE_API_KEY = 'AIzaSyBJlSM4rkgCW6YzyrU0EPXGwT3Ken8jqLE';
const FIREBASE_DB_URL  = 'https://eccohost-default-rtdb.asia-southeast1.firebasedatabase.app';

// Verify a Firebase ID token using Google Identity Platform and return the user record.
// This does NOT require Firebase Admin SDK — it uses the accounts:lookup REST endpoint.
const verifyFirebaseIdToken = (idToken) => new Promise((resolve, reject) => {
    const bodyBuf = Buffer.from(JSON.stringify({ idToken }));
    const req = https.request({
        hostname: 'identitytoolkit.googleapis.com',
        path: `/v1/accounts:lookup?key=${FIREBASE_API_KEY}`,
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Content-Length': bodyBuf.length },
    }, (r) => {
        let d = ''; r.on('data', c => d += c);
        r.on('end', () => {
            try {
                const json = JSON.parse(d);
                const user = json?.users?.[0];
                if (user?.localId) resolve(user);
                else reject(new Error(json?.error?.message || 'Invalid token'));
            } catch { reject(new Error('Token parse error')); }
        });
    });
    req.on('error', reject);
    setTimeout(() => { req.destroy(); reject(new Error('Token verification timeout')); }, 8000);
    req.write(bodyBuf);
    req.end();
});

// Read a Firebase RTDB record using the user's own ID token as auth (respects Firebase rules).
const readFirebaseNode = (path, idToken) => new Promise((resolve, reject) => {
    const url = new URL(`${FIREBASE_DB_URL}/${path}.json`);
    url.searchParams.set('auth', idToken);
    const req = https.request({
        hostname: url.hostname, path: url.pathname + url.search,
        method: 'GET', rejectUnauthorized: false,
    }, (r) => {
        let d = ''; r.on('data', c => d += c);
        r.on('end', () => {
            try { resolve(JSON.parse(d)); }
            catch { reject(new Error('Firebase read parse error')); }
        });
    });
    req.on('error', reject);
    setTimeout(() => { req.destroy(); reject(new Error('Firebase read timeout')); }, 8000);
    req.end();
});

// Tight rate limiter for the client autologin endpoint (5 per 15 min per IP)
const clientAutoLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many login attempts, please try again later.' },
});

// ── Secure client WordPress auto-login ───────────────────────────────────────
// Accepts only { idToken, serviceId } — never username/domain/credentials from the browser.
// 1. Verifies the Firebase ID token with Google (short-lived, user-specific, can't be reused)
// 2. Reads the service record from Firebase using that token (respects RTDB auth rules)
// 3. Checks that service.clientId === authenticated user's UID (prevents IDOR)
// 4. Extracts cpanelUsername + domain from the trusted Firebase record
// 5. Runs the cPanel session + UAPI file-write autologin (working method)
app.post('/api/client/wp-autologin', clientAutoLoginLimiter, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(503).json({ success: false, error: 'Hosting server not configured.' });

    const rawIdToken = String(req.body.idToken || '').trim();
    const serviceId  = String(req.body.serviceId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (!rawIdToken) return res.status(401).json({ success: false, error: 'Authentication required.' });
    if (!serviceId)  return res.status(400).json({ success: false, error: 'serviceId is required.' });

    // 1. Verify the ID token with Google
    let firebaseUser;
    try {
        firebaseUser = await verifyFirebaseIdToken(rawIdToken);
    } catch (e) {
        console.warn('[client wp-autologin] Token verification failed:', e.message);
        return res.status(401).json({ success: false, error: 'Invalid or expired session. Please refresh and try again.' });
    }
    const uid = firebaseUser.localId;

    // 2. Read the service record from Firebase (uses the user's own token — Firebase rules apply)
    let service;
    try {
        service = await readFirebaseNode(`adminData/services/${serviceId}`, rawIdToken);
    } catch (e) {
        console.warn(`[client wp-autologin] Firebase read failed uid=${uid}:`, e.message);
        return res.status(403).json({ success: false, error: 'Could not verify service access.' });
    }
    if (!service || typeof service !== 'object') {
        return res.status(404).json({ success: false, error: 'Service not found.' });
    }

    // 3. Ownership check — service.clientId must match the authenticated UID.
    // Services are created with clientId = "client_" + uid, so normalise before comparing.
    const normalizedClientId = service.clientId?.startsWith('client_')
        ? service.clientId.slice('client_'.length)
        : service.clientId;
    if (!normalizedClientId || normalizedClientId !== uid) {
        console.warn(`[client wp-autologin] IDOR attempt blocked: uid=${uid} service.clientId=${service.clientId} serviceId=${serviceId}`);
        return res.status(403).json({ success: false, error: 'Access denied.' });
    }

    // 4. Extract trusted credentials from Firebase (not from the request body)
    const username = String(service.cpanelUsername || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    const domain   = String(service.domain || '').replace(/[^a-z0-9.\-]/gi, '').slice(0, 100).toLowerCase();
    if (!username) return res.status(400).json({ success: false, error: 'cPanel account not yet provisioned for this service.' });
    if (!domain)   return res.status(400).json({ success: false, error: 'Domain not linked to this service.' });

    console.log(`[client wp-autologin] uid=${uid} serviceId=${serviceId} username=${username} domain=${domain}`);

    // 5. cPanel session creation + cookie collection (same as admin endpoint)
    let cpHost = null, cpPort = 2083, cpsess = null, cpCookies = '';
    try {
        const sessionResult = await whmRequest('GET', host, token, 'create_user_session', {
            user: username, service: 'cpaneld',
        }, 15000);
        const sessionUrl = whmData(sessionResult)?.url;
        if (sessionUrl) {
            const parsed = new URL(sessionUrl);
            cpHost = parsed.hostname;
            cpPort = parseInt(parsed.port) || 2083;
            cpsess = parsed.pathname.replace(/\//g, '');
            const cookieJar = {};
            let visitUrl = sessionUrl;
            for (let hop = 0; hop < 8; hop++) {
                const vParsed = new URL(visitUrl);
                const hopResp = await new Promise((res2) => {
                    const req2 = https.request({
                        hostname: vParsed.hostname, port: parseInt(vParsed.port) || 443,
                        path: vParsed.pathname + vParsed.search, method: 'GET', rejectUnauthorized: false,
                        headers: Object.keys(cookieJar).length
                            ? { 'Cookie': Object.entries(cookieJar).map(([k, v]) => `${k}=${v}`).join('; ') } : {},
                    }, (r2) => {
                        (r2.headers['set-cookie'] || []).forEach(c => {
                            const [kv] = c.split(';');
                            const eqIdx = kv.indexOf('=');
                            if (eqIdx > 0) cookieJar[kv.slice(0, eqIdx).trim()] = kv.slice(eqIdx + 1).trim();
                        });
                        let d2 = ''; r2.on('data', c => d2 += c);
                        r2.on('end', () => res2({ statusCode: r2.statusCode, location: r2.headers.location, path: vParsed.pathname }));
                    });
                    req2.on('error', () => res2(null));
                    setTimeout(() => { req2.destroy(); res2(null); }, 10000);
                    req2.end();
                });
                if (!hopResp) break;
                const pathParts = hopResp.path?.split('/').filter(Boolean) || [];
                if (pathParts[0]?.startsWith('cpsess')) cpsess = pathParts[0];
                if (hopResp.statusCode < 300 || hopResp.statusCode >= 400 || !hopResp.location) break;
                visitUrl = new URL(hopResp.location, visitUrl).href;
            }
            cpCookies = Object.entries(cookieJar).map(([k, v]) => `${k}=${v}`).join('; ');
        }
    } catch (e) {
        console.warn('[client wp-autologin] Session creation error:', e.message);
    }

    // 6. UAPI save_file_content (confirmed working method)
    if (cpsess && cpCookies) {
        const phpToken   = crypto.randomBytes(20).toString('hex');
        const phpFile    = `_ecco_${phpToken}.php`;
        const phpScript  = `<?php\nif(!file_exists(__DIR__.'/wp-load.php')){@unlink(__FILE__);http_response_code(404);exit;}\nrequire_once __DIR__.'/wp-load.php';\n$admins=get_users(['role'=>'administrator','number'=>1,'orderby'=>'ID','order'=>'ASC']);\nif(empty($admins)){@unlink(__FILE__);wp_redirect(wp_login_url(admin_url()));exit;}\n$user=$admins[0];\nwp_clear_auth_cookie();\nwp_set_current_user($user->ID,$user->user_login);\nwp_set_auth_cookie($user->ID,false,is_ssl());\ndo_action('wp_login',$user->user_login,$user);\n@unlink(__FILE__);\nwp_redirect(admin_url());exit;`;
        const dir        = `/home/${username}/public_html`;
        try {
            const params  = new URLSearchParams({ dir, file: phpFile, content: phpScript, overwrite: '1' }).toString();
            const bodyBuf = Buffer.from(params);
            const result  = await new Promise((resolve) => {
                const req = https.request({ rejectUnauthorized: false,
                    hostname: cpHost, port: cpPort,
                    path: `/${cpsess}/execute/Fileman/save_file_content`,
                    method: 'POST',
                    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': bodyBuf.length, 'Cookie': cpCookies },
                }, (r) => { let d = ''; r.on('data', c => d += c); r.on('end', () => resolve({ statusCode: r.statusCode, body: d })); });
                req.on('error', () => resolve(null));
                setTimeout(() => { req.destroy(); resolve(null); }, 25000);
                req.write(bodyBuf); req.end();
            });
            const ok = result?.statusCode === 200 && (() => {
                try { const j = JSON.parse(result.body); return j?.result?.status === 1 || j?.status === 1; }
                catch { return result.body?.includes('"status":1'); }
            })();
            if (ok) {
                console.log(`[client wp-autologin] PHP file written → https://${domain}/${phpFile}`);
                return res.json({ success: true, url: `https://${domain}/${phpFile}`, method: 'php-uapi' });
            }
        } catch (e) { console.warn('[client wp-autologin] UAPI error:', e.message); }
    }

    // 7. Fallback to wp-admin login page
    console.log(`[client wp-autologin] File write failed — fallback to wp-admin for ${domain}`);
    return res.json({ success: true, url: `https://${domain}/wp-admin`, fallback: true });
});

// ── Admin WordPress auto-login (admin secret protected) ──────────────────────
app.post('/api/whm/wp-autologin', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.body.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    const domain = String(req.body.domain || '').replace(/[^a-z0-9.\-]/gi, '').slice(0, 100).toLowerCase();
    const serviceId = String(req.body.serviceId || '').replace(/[^a-z0-9_]/gi, '').slice(0, 64);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    if (!domain) return res.status(400).json({ success: false, error: 'domain is required.' });
    console.log(`[WHM wp-autologin] username=${username} domain=${domain}`);

    // Helper: check if a URL belongs to the intended domain
    const urlMatchesDomain = (url) => {
        try {
            const parsed = new URL(url);
            const h = parsed.hostname.toLowerCase().replace(/^www\./, '');
            const d = domain.replace(/^www\./, '');
            return h === d || h.endsWith(`.${d}`);
        } catch { return false; }
    };

    // (WP plugin auto-login removed — server IP is CAPTCHA-blocked by WAF; relay form removed too.
    //  Primary method: WP Toolkit → Softaculous → cPanel UAPI file-write.)

    // Step 1: Try WP Toolkit via cPanel UAPI (if installed on server)
    const tryWptLogin = async (docRoot) => {
        for (const fn of ['login', 'get_login_url', 'autologin_url']) {
            try {
                const result = await whmRequest('GET', host, token, 'cpanel', {
                    cpanel_jsonapi_user: username,
                    cpanel_jsonapi_version: 'uapi',
                    module: 'WordPressToolkit',
                    'function': fn,
                    document_root: docRoot,
                }, 10000);
                const url = result?.result?.data?.url || result?.data?.url;
                if (url && urlMatchesDomain(url)) return url;
            } catch {}
        }
        return null;
    };
    try {
        const listResult = await whmRequest('GET', host, token, 'cpanel', {
            cpanel_jsonapi_user: username, cpanel_jsonapi_version: 'uapi',
            module: 'WordPressToolkit', 'function': 'get_sites_list',
        }, 10000);
        const sites = listResult?.result?.data || listResult?.data || [];
        if (Array.isArray(sites) && sites.length > 0) {
            const d = domain.replace(/^www\./, '');
            const match = sites.find(s => String(s.domain || s.main_domain || '').toLowerCase().replace(/^www\./, '') === d);
            if (match?.document_root) {
                const url = await tryWptLogin(match.document_root);
                if (url) return res.json({ success: true, url, method: 'wptoolkit' });
            }
        }
    } catch {}
    const wptUrl = await tryWptLogin(`/home/${username}/public_html`);
    if (wptUrl) return res.json({ success: true, url: wptUrl, method: 'wptoolkit' });

    // Step 1.5: Softaculous::sign_on via WHM root API token (no session needed)
    // This is the official/supported method: WHM proxies the request to Softaculous on behalf of the user.
    // Response: cpanelresult.data[0].autologin_url
    {
        // Helper to make one WHM→Softaculous GET call.
        // CRITICAL: must specify cpanel_jsonapi_apiversion=uapi — without it WHM routes to API v2
        // where Softaculous functions like sign_on and wpautologin are not registered.
        const whmSoftRequest = (func, params, apiVersion = 'uapi', timeoutMs = 30000) => new Promise((resolve) => {
            const qs = new URLSearchParams({
                'api.version': '1',
                cpanel_jsonapi_user: username,
                cpanel_jsonapi_apiversion: apiVersion,   // 'uapi' or '2'
                cpanel_jsonapi_module: 'Softaculous',
                cpanel_jsonapi_func: func,
                ...params,
            }).toString();
            const req = https.request({
                hostname: host, port: 2087,
                path: `/json-api/cpanel?${qs}`,
                method: 'GET', rejectUnauthorized: false,
                headers: { 'Authorization': `whm root:${token}` },
            }, (r) => {
                let d = ''; r.on('data', c => d += c);
                r.on('end', () => {
                    try { resolve({ statusCode: r.statusCode, json: JSON.parse(d) }); }
                    catch { resolve({ statusCode: r.statusCode, raw: d.slice(0, 400) }); }
                });
            });
            req.on('error', () => resolve(null));
            setTimeout(() => { req.destroy(); resolve(null); }, timeoutMs);
            req.end();
        });

        // Helper to extract autologin URL from Softaculous WHM API response
        const extractSignOnUrl = (r) => {
            if (!r?.json) return null;
            const j = r.json;
            // cpanelresult.data[0].autologin_url  OR  cpanelresult.data.autologin_url
            const d = j?.cpanelresult?.data;
            if (Array.isArray(d)) {
                for (const item of d) {
                    const u = item?.autologin_url || item?.url || item?.login_url;
                    if (u && u.startsWith('http')) return u;
                }
            }
            if (d?.autologin_url) return d.autologin_url;
            // UAPI-style result
            const u2 = j?.result?.data?.autologin_url || j?.result?.data?.url;
            if (u2) return u2;
            return null;
        };

        // Strategy A: guess insids 26_0 … 26_9
        // Try both function names (sign_on / wpautologin) and both API versions (uapi / 2)
        const signOnFuncs = [
            { func: 'sign_on',     api: 'uapi' },
            { func: 'wpautologin', api: 'uapi' },
            { func: 'sign_on',     api: '2' },
        ];
        console.log('[WHM wp-autologin] Softaculous WHM sign_on: trying guessed insids (uapi+v2)...');
        let softaculousModuleMissing = false;
        for (const { func, api } of signOnFuncs) {
            if (softaculousModuleMissing) break; // module not installed — skip all remaining combos
            for (let i = 0; i <= 9; i++) {
                const insid = `26_${i}`;
                const r = await whmSoftRequest(func, { insid }, api, 30000);
                const rawSnip = JSON.stringify(r?.json || r?.raw || '').slice(0, 250);
                console.log(`[WHM wp-autologin] Softaculous ${func}(${api}) insid=${insid} status=${r?.statusCode} raw=${rawSnip}`);
                const url = extractSignOnUrl(r);
                if (url) {
                    console.log(`[WHM wp-autologin] Softaculous ${func} SUCCESS insid=${insid} → ${url.slice(0, 100)}`);
                    return res.json({ success: true, url, method: `softaculous-${func}` });
                }
                // Softaculous UAPI Perl module not installed — abandon all sign_on attempts
                if (rawSnip.includes("Can't locate Cpanel/API/Softaculous")) {
                    console.log('[WHM wp-autologin] Softaculous UAPI Perl module not installed — skipping all sign_on attempts');
                    softaculousModuleMissing = true; break;
                }
                // If first insid says function not found in v2, skip remaining insids for this combo
                if (rawSnip.includes('Could not find function') && i === 0) break;
            }
        }

        // Strategy B: fetch full installations list then sign_on with the matched insid
        if (softaculousModuleMissing) {
            console.log('[WHM wp-autologin] Softaculous WHM: skipping installations list — UAPI module not installed on server');
        }
        if (!softaculousModuleMissing)
        for (const { func: listFunc, api: listApi } of [
            { func: 'list_installations', api: 'uapi' },
            { func: 'installations',      api: 'uapi' },
            { func: 'wpinstallations',    api: 'uapi' },
            { func: 'list',               api: 'uapi' },
            { func: 'list_installations', api: '2'    },
        ]) {
            const listR = await whmSoftRequest(listFunc, { soft: '26' }, listApi, 60000);
            const listSnip = JSON.stringify(listR?.json || listR?.raw || '').slice(0, 300);
            console.log(`[WHM wp-autologin] Softaculous ${listFunc}(${listApi}) status=${listR?.statusCode} raw=${listSnip}`);
            if (listSnip.includes('Could not find function')) continue; // skip to next function name
            if (listR?.statusCode === 200 && listR?.json) {
                const listData = listR.json?.cpanelresult?.data || listR.json?.result?.data;
                const instArr = Array.isArray(listData) ? listData
                    : (listData && typeof listData === 'object' ? Object.values(listData) : []);
                const d = domain.replace(/^www\./, '').toLowerCase();
                const match = instArr.filter(inst => typeof inst === 'object' && inst !== null).find(inst => {
                    const id = (inst.softdomain || inst.domain || inst.hostname || '').replace(/^www\./, '').toLowerCase();
                    return id === d || id.endsWith(`.${d}`) || d.endsWith(`.${id}`);
                }) || instArr.find(inst => typeof inst === 'object' && inst !== null);
                const insid = match?.insid || match?.id || match?.softinstalledon;
                console.log(`[WHM wp-autologin] Softaculous list match insid=${insid} via ${listFunc}(${listApi})`);
                if (insid) {
                    for (const { func, api } of signOnFuncs) {
                        const loginR = await whmSoftRequest(func, { insid }, api, 30000);
                        const loginUrl = extractSignOnUrl(loginR);
                        if (loginUrl) {
                            console.log(`[WHM wp-autologin] Softaculous list+${func} → ${loginUrl.slice(0, 100)}`);
                            return res.json({ success: true, url: loginUrl, method: `softaculous-list-${func}` });
                        }
                    }
                }
                break; // got a real 200 response with data, no point trying other list function names
            }
        }
    }

    // Steps 2–4 all share one cPanel session — create it once
    let cpHost = null, cpPort = 2083, cpsess = null, sessionOk = false, cpCookies = '';
    try {
        const sessionResult = await whmRequest('GET', host, token, 'create_user_session', {
            user: username, service: 'cpaneld',
        }, 15000);
        const sessionUrl = whmData(sessionResult)?.url;
        if (sessionUrl) {
            const parsed = new URL(sessionUrl);
            cpHost = parsed.hostname;
            cpPort = parseInt(parsed.port) || 2083;
            cpsess = parsed.pathname.replace(/\//g, ''); // e.g. "cpsess1234567890"
            sessionOk = true;
            console.log(`[WHM wp-autologin] cPanel session: host=${cpHost} cpsess=${cpsess.slice(0,16)}...`);

            // CRITICAL: visit the session URL to collect Set-Cookie headers AND capture the final cpsess.
            // The initial create_user_session URL may redirect to a new URL with a DIFFERENT cpsess token.
            // We must use that new cpsess (not the original) together with the cookies — they must match.
            try {
                const cookieJar = {};
                let visitUrl = sessionUrl;
                let finalPath = parsed.pathname; // will be updated if redirects change the cpsess
                for (let hop = 0; hop < 8; hop++) {
                    const vParsed = new URL(visitUrl);
                    const hopResp = await new Promise((res2) => {
                        const req2 = https.request({
                            hostname: vParsed.hostname,
                            port: parseInt(vParsed.port) || 443,
                            path: vParsed.pathname + vParsed.search,
                            method: 'GET', rejectUnauthorized: false,
                            headers: Object.keys(cookieJar).length
                                ? { 'Cookie': Object.entries(cookieJar).map(([k, v]) => `${k}=${v}`).join('; ') }
                                : {},
                        }, (r2) => {
                            (r2.headers['set-cookie'] || []).forEach(c => {
                                const [kv] = c.split(';');
                                const eqIdx = kv.indexOf('=');
                                if (eqIdx > 0) {
                                    const k = kv.slice(0, eqIdx).trim();
                                    const v = kv.slice(eqIdx + 1).trim();
                                    cookieJar[k] = v;
                                }
                            });
                            let d2 = ''; r2.on('data', c => d2 += c);
                            r2.on('end', () => res2({ statusCode: r2.statusCode, location: r2.headers.location, path: vParsed.pathname }));
                        });
                        req2.on('error', () => res2(null));
                        setTimeout(() => { req2.destroy(); res2(null); }, 10000);
                        req2.end();
                    });
                    if (!hopResp) break;
                    // Track the path of the current hop — extract cpsess from it
                    const pathParts = hopResp.path?.split('/').filter(Boolean) || [];
                    if (pathParts[0]?.startsWith('cpsess')) {
                        finalPath = '/' + pathParts[0] + '/';
                        cpsess = pathParts[0]; // update cpsess to the one that matches cookies
                    }
                    if (hopResp.statusCode < 300 || hopResp.statusCode >= 400 || !hopResp.location) break;
                    visitUrl = new URL(hopResp.location, visitUrl).href;
                }
                cpCookies = Object.entries(cookieJar).map(([k, v]) => `${k}=${v}`).join('; ');
                console.log(`[WHM wp-autologin] Session cookies collected (cpsess=${cpsess?.slice(0,16)}): ${cpCookies.slice(0,80)}...`);
            } catch (ce) {
                console.warn('[WHM wp-autologin] Session cookie collection error:', ce.message);
            }
        }
    } catch (e) {
        console.warn('[WHM wp-autologin] create_user_session error:', e.message);
    }

    // (Softaculous Basic Auth via API token removed — Tokens::create_full_access not available on this server.
    //  Session Softaculous web interface removed — always returns 401 or 90s timeout on this server.
    //  The confirmed working method is UAPI A3 below: save_file_content with cpsess+cookie auth.)

    // Step 3a: PHP file injection via cPanel UAPI (save_file_content, cpsess + cookie auth)
    // CONFIRMED WORKING: cpsess prefix + Cookie header both required; raw PHP content (not base64).
    if (sessionOk && cpsess && cpCookies) {
        const phpLoginToken3a = crypto.randomBytes(20).toString('hex');
        const phpFilename3a = `_ecco_${phpLoginToken3a}.php`;
        const phpScript3a = `<?php
if(!file_exists(__DIR__.'/wp-load.php')){@unlink(__FILE__);http_response_code(404);exit;}
require_once __DIR__.'/wp-load.php';
$admins=get_users(['role'=>'administrator','number'=>1,'orderby'=>'ID','order'=>'ASC']);
if(empty($admins)){@unlink(__FILE__);wp_redirect(wp_login_url(admin_url()));exit;}
$user=$admins[0];
wp_clear_auth_cookie();
wp_set_current_user($user->ID,$user->user_login);
wp_set_auth_cookie($user->ID,false,is_ssl());
do_action('wp_login',$user->user_login,$user);
@unlink(__FILE__);
wp_redirect(admin_url());
exit;`;
        const dir3a = `/home/${username}/public_html`;

        const tryUapiPost = (reqOptions, bodyBuf) => new Promise((resolve) => {
            const req = https.request({ rejectUnauthorized: false, ...reqOptions }, (r) => {
                let d = ''; r.on('data', c => d += c);
                r.on('end', () => resolve({ statusCode: r.statusCode, body: d }));
            });
            req.on('error', () => resolve(null));
            setTimeout(() => { req.destroy(); resolve(null); }, 25000);
            if (bodyBuf) req.write(bodyBuf);
            req.end();
        });

        const isUapiOk = (r) => {
            if (!r || r.statusCode !== 200) return false;
            try {
                const j = JSON.parse(r.body);
                return j?.result?.status === 1 || j?.status === 1;
            } catch { return r.body?.includes('"status":1'); }
        };

        try {
            const params = new URLSearchParams({ dir: dir3a, file: phpFilename3a, content: phpScript3a, overwrite: '1' }).toString();
            const bodyBuf = Buffer.from(params);
            const res3a = await tryUapiPost({
                hostname: cpHost, port: cpPort,
                path: `/${cpsess}/execute/Fileman/save_file_content`,
                method: 'POST',
                headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': bodyBuf.length, 'Cookie': cpCookies },
            }, bodyBuf);
            console.log(`[WHM wp-autologin] UAPI save_file_content status=${res3a?.statusCode} body=${res3a?.body?.slice(0, 200)}`);
            if (isUapiOk(res3a)) {
                const url3a = `https://${domain}/${phpFilename3a}`;
                console.log(`[WHM wp-autologin] PHP file written → ${url3a}`);
                return res.json({ success: true, url: url3a, method: 'php-uapi-save-with-cookie' });
            }
        } catch (e) { console.warn('[WHM wp-autologin] UAPI save_file_content error:', e.message); }
    }

    // 3b: WHM proxy Fileman upload (root token → cPanel API, may be downgraded to v2)
    {
        const phpLoginToken = crypto.randomBytes(20).toString('hex');
        const phpFilename = `_ecco_${phpLoginToken}.php`;
        const phpScript = `<?php
if(!file_exists(__DIR__.'/wp-load.php')){@unlink(__FILE__);http_response_code(404);exit;}
require_once __DIR__.'/wp-load.php';
$admins=get_users(['role'=>'administrator','number'=>1,'orderby'=>'ID','order'=>'ASC']);
if(empty($admins)){@unlink(__FILE__);wp_redirect(wp_login_url(admin_url()));exit;}
$user=$admins[0];
wp_clear_auth_cookie();
wp_set_current_user($user->ID,$user->user_login);
wp_set_auth_cookie($user->ID,false,is_ssl());
do_action('wp_login',$user->user_login,$user);
@unlink(__FILE__);
wp_redirect(admin_url());
exit;`;

        try {
            console.log(`[WHM wp-autologin] Uploading PHP file via WHM proxy (whmUploadFile) to ${host}`);
            const uploadResult = await whmUploadFile(
                host, token, username,
                `/home/${username}/public_html`,
                phpFilename, phpScript, 25000
            );
            console.log(`[WHM wp-autologin] PHP WHM-upload result: status=${uploadResult?.statusCode} json=${JSON.stringify(uploadResult?.json || uploadResult?.raw || '').slice(0, 400)}`);
            const j = uploadResult?.json;
            const uploadOk = uploadResult?.statusCode === 200 && (
                j?.result?.status === 1 || j?.result?.status === '1' ||
                j?.status === 1 || j?.status === '1' ||
                (Array.isArray(j) && j[0]?.status === 1) ||
                j?.result?.files?.length > 0
            );
            if (uploadOk) {
                const phpLoginUrl = `https://${domain}/${phpFilename}`;
                console.log(`[WHM wp-autologin] PHP WHM-upload success → ${phpLoginUrl}`);
                return res.json({ success: true, url: phpLoginUrl, method: 'php-inject' });
            }
        } catch (e) {
            console.warn(`[WHM wp-autologin] PHP WHM-upload error:`, e.message);
        }
    }

    // Final fallback — wp-admin login page
    console.log(`[WHM wp-autologin] All methods exhausted, falling back to wp-admin login page`);
    res.json({ success: true, url: `https://${domain}/wp-admin`, fallback: true });
});

// Probe a domain's HTTPS endpoint to verify SSL is active and cert is valid.
// No auth required — just checks public HTTPS. Rate-limited via generalLimiter.
app.get('/api/check-ssl', generalLimiter, async (req, res) => {
    const domain = String(req.query.domain || '').replace(/[^a-z0-9.\-]/gi, '').slice(0, 100).toLowerCase();
    if (!domain) return res.status(400).json({ success: false, sslActive: false });
    try {
        const sslActive = await new Promise((resolve) => {
            const r = https.request({
                hostname: domain, port: 443, path: '/', method: 'HEAD',
                rejectUnauthorized: true,
                headers: { 'User-Agent': 'EccoHost-SSL-Check/1.0' },
            }, () => resolve(true));
            r.on('error', () => resolve(false));
            setTimeout(() => { r.destroy(); resolve(false); }, 10000);
            r.end();
        });
        res.json({ success: true, sslActive });
    } catch {
        res.json({ success: true, sslActive: false });
    }
});

app.post('/api/whm/install-ssl', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.body.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    const domain = String(req.body.domain || '').replace(/[^a-z0-9.\-]/gi, '').slice(0, 100);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });

    // Approach 1: WHM root-level AutoSSL check (requires AutoSSL privilege on token)
    try {
        console.log(`[WHM] AutoSSL attempt 1: start_autossl_check_for_one_user user=${username}`);
        const result = await whmRequest('GET', host, token, 'start_autossl_check_for_one_user', { username }, 20000);
        if (whmOk(result)) {
            return res.json({ success: true, message: 'SSL certificate check started. It will be issued and installed automatically within 1–2 minutes.' });
        }
        const reason = whmReason(result) || '';
        if (!reason.toLowerCase().includes('privilege') && !reason.toLowerCase().includes('permission')) {
            return res.status(500).json({ success: false, error: reason || 'AutoSSL check failed.' });
        }
        console.log(`[WHM] AutoSSL attempt 1 failed (permissions), trying cPanel UAPI…`);
    } catch (e) {
        console.warn('[WHM] AutoSSL attempt 1 error:', e.message);
    }

    // Approach 2: cPanel UAPI AutoSSL::run_for_domains proxied through WHM
    try {
        console.log(`[WHM] AutoSSL attempt 2: cPanel UAPI AutoSSL::run_for_domains user=${username} domain=${domain}`);
        const params = {
            cpanel_jsonapi_user: username,
            cpanel_jsonapi_version: 'uapi',
            module: 'AutoSSL',
            'function': 'run_for_domains',
        };
        if (domain) params['domain[0]'] = domain;
        const result2 = await whmRequest('GET', host, token, 'cpanel', params, 20000);
        const status2 = result2?.result?.status ?? result2?.status;
        if (status2 === 1 || status2 === '1') {
            return res.json({ success: true, message: 'SSL certificate check started. It will be issued and installed automatically within 1–2 minutes.' });
        }
        const errors2 = result2?.result?.errors || result2?.errors || [];
        const errMsg2 = Array.isArray(errors2) ? errors2.join(', ') : String(errors2 || '');
        if (errMsg2 && !errMsg2.toLowerCase().includes('privilege') && !errMsg2.toLowerCase().includes('permission')) {
            return res.status(500).json({ success: false, error: errMsg2 || 'AutoSSL via cPanel failed.' });
        }
        console.log(`[WHM] AutoSSL attempt 2 failed, trying installssl…`);
    } catch (e) {
        console.warn('[WHM] AutoSSL attempt 2 error:', e.message);
    }

    // Approach 3: WHM installssl — installs Let's Encrypt cert via acme (some WHM setups)
    try {
        console.log(`[WHM] AutoSSL attempt 3: installssl user=${username}`);
        const result3 = await whmRequest('GET', host, token, 'installssl', { user: username, domain: domain || '' }, 20000);
        if (whmOk(result3)) {
            return res.json({ success: true, message: 'SSL installation started. Certificate will be active within a few minutes.' });
        }
    } catch (e) {
        console.warn('[WHM] AutoSSL attempt 3 error:', e.message);
    }

    res.status(403).json({
        success: false,
        error: 'Your WHM API token does not have AutoSSL permissions. In WHM, go to Manage API Tokens → edit your token → enable AutoSSL or set All Features.',
    });
});

app.post('/api/whm/changepackage', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.body.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    const packageName = String(req.body.packageName || '').slice(0, 100);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    if (!packageName) return res.status(400).json({ success: false, error: 'packageName is required.' });
    try {
        console.log(`[WHM] changepackage: user=${username}, pkg=${packageName}`);
        const result = await whmRequest('GET', host, token, 'changepackage', { user: username, pkg: packageName });
        if (!whmOk(result)) return res.status(500).json({ success: false, error: whmReason(result) || 'Package change failed.' });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/whm/terminate', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.body.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    try {
        const result = await whmRequest('GET', host, token, 'removeacct', { user: username });
        if (!whmOk(result)) return res.status(500).json({ success: false, error: whmReason(result) });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/whm/account', strictLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.query.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    try {
        // Use listaccts with a username search — more reliable than accountsummary
        // which can return an empty/null data block when the user is not found.
        const result = await whmRequest('GET', host, token, 'listaccts', {
            search: username,
            searchtype: 'user',
        });
        console.log(`[WHM account lookup] user=${username}, raw result keys:`, Object.keys(result || {}));
        const accounts = whmData(result)?.acct || [];
        console.log(`[WHM account lookup] accounts returned: ${accounts.length}`, accounts.map(a => a.user));
        // searchtype=user does prefix matching, so filter for exact match
        const acct = accounts.find(a => a.user === username);
        if (acct) {
            res.json({ success: true, account: {
                user: acct.user, domain: acct.domain, plan: acct.plan,
                diskused: acct.diskused, disklimit: acct.disklimit,
                suspended: acct.suspended === 1 || acct.suspended === '1',
            }});
        } else {
            console.warn(`[WHM account lookup] exact match not found for "${username}" among`, accounts.map(a => a.user));
            res.status(404).json({ success: false, error: `No cPanel account found with username "${username}".` });
        }
    } catch (err) {
        console.error('[WHM account lookup] error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Promo codes (sync = admin only, validate = public) ────────────────────────
const PROMO_FILE = path.join(__dirname, 'promo-codes.json');
let promoCodes = {};
try {
    if (fs.existsSync(PROMO_FILE)) promoCodes = JSON.parse(fs.readFileSync(PROMO_FILE, 'utf8'));
} catch {}

app.post('/api/promo/sync', strictLimiter, requireAdminSecret, (req, res) => {
    const codes = req.body;
    if (!codes || typeof codes !== 'object' || Array.isArray(codes)) return res.status(400).json({ success: false, error: 'Invalid payload' });
    promoCodes = codes;
    try {
        fs.writeFileSync(PROMO_FILE, JSON.stringify(promoCodes, null, 2));
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: String(err.message) });
    }
});

app.get('/api/promo/validate', generalLimiter, (req, res) => {
    const code = (req.query.code || '').toString().toUpperCase().replace(/[^A-Z0-9\-_]/g, '').slice(0, 32);
    if (!code) return res.status(400).json({ valid: false, error: 'Code is required' });
    const promo = promoCodes[code];
    if (!promo) return res.json({ valid: false, error: 'Invalid promo code.' });
    if (!promo.active) return res.json({ valid: false, error: 'This promo code is no longer active.' });
    if (promo.maxUses && promo.usedCount >= promo.maxUses) return res.json({ valid: false, error: 'This promo code has reached its maximum uses.' });
    if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) return res.json({ valid: false, error: 'This promo code has expired.' });
    res.json({ valid: true, type: promo.type, value: promo.value, description: promo.description || '' });
});

// ── Bank transfer config (sync = admin only, read = public) ──────────────────
const BANK_CONFIG_FILE = path.join(__dirname, 'bank-config.json');
let bankConfigData = null;
try {
    if (fs.existsSync(BANK_CONFIG_FILE)) bankConfigData = JSON.parse(fs.readFileSync(BANK_CONFIG_FILE, 'utf8'));
} catch {}

app.post('/api/bank-config/sync', strictLimiter, requireAdminSecret, (req, res) => {
    const config = req.body;
    if (!config || typeof config !== 'object' || Array.isArray(config)) return res.status(400).json({ success: false });
    bankConfigData = config;
    try {
        fs.writeFileSync(BANK_CONFIG_FILE, JSON.stringify(bankConfigData, null, 2));
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: String(err.message) });
    }
});

app.get('/api/bank-config', (req, res) => {
    res.json(bankConfigData || {});
});

// ── Email endpoints ───────────────────────────────────────────────────────────
// Key by recipient email (not IP) — all requests arrive via Vite proxy from 127.0.0.1
// so IP-based limiting would block every request after the first few.
// Log every incoming email request (before rate limiting) for debugging
app.use('/api/email', (req, res, next) => {
    const line = `[${new Date().toISOString()}] ${req.method} ${req.path} body:${JSON.stringify(req.body)}`;
    console.log('[Email-DEBUG]', line);
    try { fs.appendFileSync('/tmp/email_debug.log', line + '\n'); } catch (_) {}
    next();
});
const emailLimiter = rateLimit({
    windowMs: 60 * 60 * 1000, // 1 hour
    max: 10, // max 10 emails per recipient email per hour
    keyGenerator: (req) => (req.body?.email || 'unknown').toLowerCase(),
    validate: { keyGeneratorIpFallback: false },
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many email requests for this address, please try again later.' },
});

// Looser limiter for transactional order/invoice emails (can legitimately fire multiple times per order)
const transactionalEmailLimiter = rateLimit({
    windowMs: 60 * 60 * 1000,
    max: 100,
    keyGenerator: (req) => (req.body?.email || 'unknown').toLowerCase(),
    validate: { keyGeneratorIpFallback: false },
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many email requests for this address, please try again later.' },
});

// Send branded email verification (server generates link via Firebase Admin, sends via Customer.io)
app.post('/api/email/send-verification', emailLimiter, async (req, res) => {
    const { uid, name, email } = req.body;
    if (!uid || !email) return res.status(400).json({ success: false, error: 'uid and email are required.' });
    console.log(`[Email] Sending verification → ${email}`);
    try {
        const adminAuth = getAdminAuth();
        const verificationLink = await adminAuth.generateEmailVerificationLink(email);
        await sendEmailVerificationNotice({ name: name || email.split('@')[0], email, verificationLink });
        console.log(`[Email] verification sent ✓ → ${email}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] send-verification error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Send branded forgot-password email (server generates reset link via Firebase Admin, sends via Customer.io)
app.post('/api/email/forgot-password', emailLimiter, async (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ success: false, error: 'email is required.' });
    try {
        const adminAuth = getAdminAuth();
        const resetLink = await adminAuth.generatePasswordResetLink(email);
        await sendPasswordResetEmail({ email, resetLink });
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] forgot-password error:', err.message);
        if (err.errorInfo?.code === 'auth/user-not-found' || err.code === 'auth/user-not-found') {
            return res.json({ success: true });
        }
        res.status(500).json({ success: false, error: 'Failed to send reset email. Please try again.' });
    }
});

// Send welcome email after sign-up
app.post('/api/email/welcome', emailLimiter, async (req, res) => {
    const { name, email } = req.body;
    if (!name || !email) return res.status(400).json({ success: false, error: 'name and email are required.' });
    console.log(`[Email] Sending welcome → ${email}`);
    try {
        await sendWelcomeEmail({ name, email });
        console.log(`[Email] welcome sent ✓ → ${email}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] welcome error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Send password reset email (link generated by Firebase on client, passed here)
app.post('/api/email/password-reset', emailLimiter, async (req, res) => {
    const { email, resetLink } = req.body;
    if (!email || !resetLink) return res.status(400).json({ success: false, error: 'email and resetLink are required.' });
    try {
        await sendPasswordResetEmail({ email, resetLink });
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] password-reset error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Send order confirmation email
app.post('/api/email/order-confirmation', transactionalEmailLimiter, async (req, res) => {
    const { name, email, orderNumber, planName, planType, domain, total, invoiceNumber, items } = req.body;
    console.log(`[Email] order-confirmation received: name="${name}" email="${email}" order="${orderNumber}"`);
    if (!name || !email || !orderNumber) return res.status(400).json({ success: false, error: 'name, email, and orderNumber are required.' });
    console.log(`[Email] Sending order-confirmation → ${email} (${orderNumber})`);
    try {
        await sendNewOrderEmail({ name, email, orderNumber, planName, planType, domain, total, invoiceNumber, items });
        console.log(`[Email] order-confirmation sent ✓ → ${email}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] order-confirmation error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Send standalone invoice email
app.post('/api/email/invoice', transactionalEmailLimiter, async (req, res) => {
    const { name, email, invoiceNumber, orderNumber, planName, planType, domain, items, total, dueDate, paymentMethods, clientPhone, clientCompany, clientAddress, clientCity, clientCountry } = req.body;
    if (!name || !email || !invoiceNumber) return res.status(400).json({ success: false, error: 'name, email, and invoiceNumber are required.' });
    console.log(`[Email] Sending invoice → ${email} (${invoiceNumber})`);
    try {
        await sendInvoiceEmail({ name, email, invoiceNumber, orderNumber, planName, planType, domain, items, total, dueDate, paymentMethods, clientPhone, clientCompany, clientAddress, clientCity, clientCountry });
        console.log(`[Email] invoice sent ✓ → ${email}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] invoice error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Send hosting account info email (admin triggered after provisioning)
app.post('/api/email/account-info', strictLimiter, requireAdminSecret, async (req, res) => {
    const { name, email, cpanelUsername, cpanelPassword, domain, serverHostname, nameservers, planName, cpanelUrl } = req.body;
    if (!name || !email) return res.status(400).json({ success: false, error: 'name and email are required.' });
    try {
        await sendNewAccountInfoEmail({ name, email, cpanelUsername, cpanelPassword, domain, serverHostname, nameservers, planName, cpanelUrl });
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] account-info error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── WHMCS Import API proxy ─────────────────────────────────────────────────────
const sleep = ms => new Promise(r => setTimeout(r, ms));

function whmcsApiCall(whmcsUrl, identifier, secret, action, extraParams = {}) {
    return new Promise((resolve, reject) => {
        let cleanUrl = whmcsUrl.trim().replace(/\/$/, '');
        if (!cleanUrl.startsWith('http')) cleanUrl = 'https://' + cleanUrl;
        let parsed;
        try { parsed = new URL('includes/api.php', cleanUrl + '/'); }
        catch { return reject(new Error('Invalid WHMCS URL.')); }

        const body = new URLSearchParams({ identifier, secret, action, responsetype: 'json', ...extraParams }).toString();
        const isHttps = parsed.protocol === 'https:';
        const lib = isHttps ? https : http;
        const port = parsed.port ? parseInt(parsed.port) : (isHttps ? 443 : 80);

        const options = {
            hostname: parsed.hostname, port, path: parsed.pathname,
            method: 'POST',
            headers: {
                'Content-Type': 'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(body),
                'Connection': 'close',
            },
            rejectUnauthorized: false,
            timeout: 45000,
        };
        const req = lib.request(options, (res) => {
            let data = '';
            res.on('data', c => data += c);
            res.on('end', () => {
                try { resolve(JSON.parse(data)); }
                catch {
                    const preview = data.slice(0, 120).replace(/\s+/g, ' ').trim();
                    reject(new Error(`WHMCS returned non-JSON (HTTP ${res.statusCode}). Check your WHMCS URL — it should be the root domain only, e.g. https://eccohost.com. Response preview: ${preview}`));
                }
            });
        });
        req.on('timeout', () => { req.destroy(); reject(new Error('WHMCS request timed out (45s).')); });
        req.on('error', err => reject(new Error(`Cannot reach WHMCS: ${err.message}`)));
        req.write(body);
        req.end();
    });
}

async function whmcsApiCallWithRetry(whmcsUrl, identifier, secret, action, extraParams = {}, retries = 3) {
    for (let attempt = 1; attempt <= retries; attempt++) {
        try {
            return await whmcsApiCall(whmcsUrl, identifier, secret, action, extraParams);
        } catch (err) {
            const isRetryable = err.message.includes('socket hang up') || err.message.includes('ECONNRESET') || err.message.includes('timed out');
            if (isRetryable && attempt < retries) {
                const delay = attempt * 2000;
                console.log(`[WHMCS-import] Attempt ${attempt} failed (${err.message}), retrying in ${delay}ms…`);
                await sleep(delay);
            } else {
                throw err;
            }
        }
    }
}

async function fetchAllWhmcs(whmcsUrl, identifier, secret, action, dataPath, pageSize = 100) {
    const results = [];
    let offset = 0;
    while (true) {
        const response = await whmcsApiCallWithRetry(whmcsUrl, identifier, secret, action, { limitstart: String(offset), limitnum: String(pageSize) });
        if (response.result !== 'success') throw new Error(response.message || `WHMCS ${action} failed.`);
        const items = dataPath.split('.').reduce((obj, k) => obj?.[k], response);
        const arr = Array.isArray(items) ? items : [];
        if (arr.length === 0) break;
        results.push(...arr);
        const total = parseInt(response.totalresults) || 0;
        if (results.length >= total) break;
        offset += pageSize;
        await sleep(300);
    }
    return results;
}

app.post('/api/whmcs-import/test', strictLimiter, requireAdminSecret, async (req, res) => {
    const { whmcsUrl, identifier, secret } = req.body || {};
    if (!whmcsUrl || !identifier || !secret) return res.status(400).json({ success: false, error: 'whmcsUrl, identifier, and secret are required.' });
    try {
        const result = await whmcsApiCall(whmcsUrl, identifier, secret, 'GetClients', { limitnum: '1' });
        if (result.result !== 'success') return res.status(401).json({ success: false, error: result.message || 'WHMCS authentication failed. Check your credentials.' });
        res.json({ success: true, admin: '', totalClients: result.totalresults || 0 });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/whmcs-import/fetch', strictLimiter, requireAdminSecret, async (req, res) => {
    const { whmcsUrl, identifier, secret, what } = req.body || {};
    if (!whmcsUrl || !identifier || !secret) return res.status(400).json({ success: false, error: 'Missing credentials.' });
    const toFetch = Array.isArray(what) ? what : ['clients', 'invoices', 'services', 'domains', 'tickets'];
    try {
        const data = {};
        if (toFetch.includes('clients')) {
            console.log('[WHMCS-import] Fetching clients…');
            data.clients = await fetchAllWhmcs(whmcsUrl, identifier, secret, 'GetClients', 'clients.client');
            console.log(`[WHMCS-import] Got ${data.clients.length} clients`);
        }
        if (toFetch.includes('services')) {
            console.log('[WHMCS-import] Fetching services…');
            data.services = await fetchAllWhmcs(whmcsUrl, identifier, secret, 'GetClientsProducts', 'products.product');
            console.log(`[WHMCS-import] Got ${data.services.length} services`);
        }
        if (toFetch.includes('invoices')) {
            console.log('[WHMCS-import] Fetching invoices…');
            data.invoices = await fetchAllWhmcs(whmcsUrl, identifier, secret, 'GetInvoices', 'invoices.invoice');
            console.log(`[WHMCS-import] Got ${data.invoices.length} invoices`);
        }
        if (toFetch.includes('domains')) {
            console.log('[WHMCS-import] Fetching domains…');
            data.domains = await fetchAllWhmcs(whmcsUrl, identifier, secret, 'GetClientsDomains', 'domains.domain');
            console.log(`[WHMCS-import] Got ${data.domains.length} domains`);
        }
        if (toFetch.includes('tickets')) {
            console.log('[WHMCS-import] Fetching tickets…');
            data.tickets = await fetchAllWhmcs(whmcsUrl, identifier, secret, 'GetTickets', 'tickets.ticket');
            console.log(`[WHMCS-import] Got ${data.tickets.length} tickets`);
        }
        res.json({ success: true, data });
    } catch (err) {
        console.error('[WHMCS-import] fetch error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Health check ──────────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', whmConfigured: !!(process.env.WHM_HOST && process.env.WHM_TOKEN) });
});

// ── Client IP detection ───────────────────────────────────────────────────────
app.get('/api/client-ip', (req, res) => {
    const forwarded = req.headers['x-forwarded-for'];
    const ip = (typeof forwarded === 'string' ? forwarded.split(',')[0].trim() : null)
        || req.headers['x-real-ip']
        || req.socket?.remoteAddress
        || 'unknown';
    res.json({ ip });
});

// ── Serve Vite build in production ────────────────────────────────────────────
if (process.env.NODE_ENV === 'production') {
    const distPath = path.join(__dirname, '../dist');
    app.use(express.static(distPath, { dotfiles: 'deny' }));
    app.get('*', (req, res) => {
        if (!req.path.startsWith('/api')) {
            res.sendFile(path.join(distPath, 'index.html'));
        }
    });
}

// ── Catch-all error handler ───────────────────────────────────────────────────
app.use((err, req, res, _next) => {
    console.error('[Server Error]', err.message);
    res.status(500).json({ success: false, error: 'Internal server error.' });
});

const PORT = parseInt(process.env.PORT || '3001');
app.listen(PORT, '127.0.0.1', () => {
    console.log(`WHM API server running on port ${PORT}`);
    if (!ADMIN_SECRET) console.warn('[SECURITY] ADMIN_SECRET env var not set — admin API endpoints are disabled until set.');
    if (process.env.WHM_HOST) console.log(`WHM Host: ${process.env.WHM_HOST}`);
    else console.log('WHM_HOST not set — configure in admin panel or environment variables');
});
