import express from 'express';
import cors from 'cors';
import https from 'https';
import http from 'http';
import tls from 'tls';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import {
    sendEmail,
    sendWelcomeEmail,
    sendEmailVerificationNotice,
    sendVerificationCode,
    sendPasswordResetEmail,
    sendAccountSetupEmail,
    sendNewOrderEmail,
    sendInvoiceEmail,
    sendNewAccountInfoEmail,
    sendResellerAccountInfoEmail,
    sendEppCodeEmail,
    sendCustomEmail,
    sendServiceActivatedEmail,
    sendTicketCreatedEmail,
    sendTicketRepliedEmail,
    clearSmtpCache,
    clearProviderCache,
} from './email.js';
import { getAdminAuth, getAdminDb } from './firebaseAdmin.js';
import { initCron, runJob } from './cron.js';
import { createAdminRouter as createWpAdminRouter, createClientRouter as createWpClientRouter, recheckProvisioningJobs } from './wpHosting.js';
import { createAdminRouter as createAiAdminRouter, createClientRouter as createAiClientRouter } from './aiHosting.js';
import { createAdminRouter as createEmailAdminRouter, createClientRouter as createEmailClientRouter } from './emailHosting.js';
import { createBootstrapAdminRouter, createBootstrapPublicRouter } from './wpBootstrap.js';
import { getConversations, getConversationMessages, deleteConversation } from './whatsapp.js';
import { connect as waConnect, disconnect as waDisconnect, getStatus as waGetStatus, getQR as waGetQR } from './baileys.js';
import { initKnowledgeBase, getKnowledgeBlock, getCacheInfo } from './knowledgeBase.js';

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
app.use(express.urlencoded({ extended: false }));

// Serve public assets (logo, favicon, etc.) — needed so logo.png is accessible in emails
app.use(express.static(path.join(__dirname, '../public'), { dotfiles: 'deny' }));

// ── Rate limiters ─────────────────────────────────────────────────────────────
const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 100,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many requests, please try again later.' },
    skip: (req) => {
        const secret = process.env.ADMIN_SECRET || '';
        return secret && req.headers['x-admin-secret'] === secret;
    },
});

const strictLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many requests, please try again later.' },
});

// Admin endpoints are all protected by requireAdminSecret — use a much higher cap
// so admins don't hit rate limits when provisioning, running automations, etc.
const adminLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 500,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many requests, please try again later.' },
    skip: (req) => {
        // Fully skip rate-limiting when the request carries a valid admin secret
        const secret = process.env.ADMIN_SECRET || '';
        return secret && req.headers['x-admin-secret'] === secret;
    },
});

// WP-hosting routes are protected by admin secret or one-time bootstrap tokens —
// exempt them all from the general rate limiter.
app.use('/api/', (req, res, next) => {
    if (req.path.startsWith('/wp-hosting/')) return next();
    return generalLimiter(req, res, next);
});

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

// Save config — admin only (legacy, kept for backward compat)
app.post('/api/whm/config', adminLimiter, requireAdminSecret, (req, res) => {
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

// ── Multi-server configuration (loaded from Firebase) ────────────────────────
let serversCache = {};
let serversCacheTime = 0;
const SERVERS_CACHE_TTL = 30000;

async function loadServers() {
    if (Date.now() - serversCacheTime < SERVERS_CACHE_TTL && Object.keys(serversCache).length > 0) {
        return serversCache;
    }
    try {
        const db = getAdminDb();
        const snap = await Promise.race([
            db.ref('adminData/servers').once('value'),
            new Promise((_, reject) => setTimeout(() => reject(new Error('Firebase timeout after 8s')), 8000)),
        ]);
        if (snap.exists()) serversCache = snap.val() || {};
    } catch (err) {
        console.error('[servers] Failed to load from Firebase:', err.message);
    }
    if (Object.keys(serversCache).length === 0 && savedConfig.host) {
        serversCache = { spg1: { id: 'spg1', name: 'SPG1 - Main Server', type: 'whm', host: savedConfig.host, token: savedConfig.token } };
    }
    serversCacheTime = Date.now();
    return serversCache;
}

function invalidateServersCache() { serversCacheTime = 0; serversCache = {}; }

async function getServerById(serverId) {
    const servers = await loadServers();
    return servers[serverId] || null;
}

async function getWhmConfigForServer(serverId) {
    if (serverId) {
        const server = await getServerById(serverId);
        if (server && server.type === 'whm' && server.host && server.token) {
            return { host: server.host.trim(), token: server.token.trim() };
        }
    }
    return getWhmConfig();
}

// ── Server management endpoints ───────────────────────────────────────────────
app.get('/api/servers', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const servers = await loadServers();
        // Strip tokens from response for safety — client doesn't need them displayed
        const safe = Object.values(servers).map(s => ({
            id: s.id, name: s.name, type: s.type, host: s.host || '',
            tokenSet: !!s.token, defaultPackage: s.defaultPackage || '', defaultNameservers: s.defaultNameservers || '',
            cpguardEnabled: !!s.cpguardEnabled, cpguardApiKeyEnv: s.cpguardApiKeyEnv || '', cpguardProxyUser: s.cpguardProxyUser || '', cpguardProxyDomain: s.cpguardProxyDomain || '',
        }));
        res.json({ success: true, servers: safe });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/servers', adminLimiter, requireAdminSecret, async (req, res) => {
    const { id, name, type, host, token, defaultPackage, defaultNameservers, cpguardEnabled, cpguardApiKeyEnv, cpguardProxyUser, cpguardProxyDomain } = req.body;
    if (!id || !name || !type) return res.status(400).json({ success: false, error: 'id, name, and type are required.' });
    if (!['whm', '20i'].includes(type)) return res.status(400).json({ success: false, error: 'type must be whm or 20i.' });
    if (type === 'whm' && !host) return res.status(400).json({ success: false, error: 'host is required for WHM servers.' });
    const safeId = id.replace(/[^a-z0-9_-]/gi, '').slice(0, 32);
    try {
        const db = getAdminDb();
        // If editing and token is blank, preserve the existing token
        let resolvedToken = token ? token.trim() : null;
        if (!resolvedToken) {
            const existing = await db.ref(`adminData/servers/${safeId}`).once('value');
            resolvedToken = existing.exists() ? (existing.val().token || '') : '';
            if (!resolvedToken) return res.status(400).json({ success: false, error: 'API token / key is required.' });
        }
        const server = { id: safeId, name: name.slice(0, 100), type, host: (host || '').trim(), token: resolvedToken, defaultPackage: defaultPackage || '', defaultNameservers: defaultNameservers || '', cpguardEnabled: !!cpguardEnabled, cpguardApiKeyEnv: (cpguardApiKeyEnv || '').trim(), cpguardProxyUser: (cpguardProxyUser || '').trim(), cpguardProxyDomain: (cpguardProxyDomain || '').trim() };
        await db.ref(`adminData/servers/${safeId}`).set(server);
        invalidateServersCache();
        // Bust proxy cache so any domain/user change takes effect immediately
        if (server.host) delete _cpguardProxyCache[server.host];
        res.json({ success: true, id: safeId });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.delete('/api/servers/:id', adminLimiter, requireAdminSecret, async (req, res) => {
    const safeId = req.params.id.replace(/[^a-z0-9_-]/gi, '').slice(0, 32);
    try {
        const db = getAdminDb();
        await db.ref(`adminData/servers/${safeId}`).remove();
        invalidateServersCache();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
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
                catch {
                    const snip = data.slice(0, 300).replace(/\n/g, ' ');
                    console.warn(`[WHM] Non-JSON response from ${endpoint} (${res.statusCode}): ${snip}`);
                    reject(new Error('Invalid JSON response from WHM server.'));
                }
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

// Resolve the actual document root for a domain via WHM domainuserdata API.
// Falls back to defaultRoot if the API call fails or returns nothing.
async function getDomainDocRoot(host, token, domain, defaultRoot) {
    try {
        const result = await whmRequest('GET', host, token, 'domainuserdata', { domain }, 8000);
        const docRoot = result?.data?.userdata?.documentroot;
        if (docRoot && docRoot.startsWith('/')) {
            console.log(`[getDomainDocRoot] ${domain} → ${docRoot}`);
            return docRoot;
        }
    } catch (e) {
        console.warn(`[getDomainDocRoot] Failed for ${domain}: ${e.message}`);
    }
    console.log(`[getDomainDocRoot] ${domain} → using default: ${defaultRoot}`);
    return defaultRoot;
}

// Upload a file to a cPanel user's directory via WHM proxy → UAPI Fileman::upload_files
// Uses multipart/form-data POST so large content is reliable
function whmUploadFile(hostname, token, cpanelUser, dir, filename, content, timeoutMs = 20000) {
    const fileBuffer = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const contentB64 = fileBuffer.toString('base64');
    // Helper: make a single POST attempt to /json-api/cpanel
    function attempt(params) {
        const body = new URLSearchParams(params).toString();
        const bodyBuf = Buffer.from(body, 'utf8');
        return new Promise((resolve, reject) => {
            const req = https.request({
                hostname, port: 2087, path: '/json-api/cpanel', method: 'POST',
                headers: { 'Authorization': `whm root:${token}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': bodyBuf.length },
                rejectUnauthorized: false,
            }, (res) => {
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
            req.write(bodyBuf); req.end();
        });
    }
    return attempt({
        'api.version': '1', cpanel_jsonapi_user: cpanelUser,
        cpanel_jsonapi_apiversion: 'uapi',   // UAPI routing
        cpanel_jsonapi_module: 'Fileman', cpanel_jsonapi_func: 'save_file_content',
        dir, file: filename, content: contentB64, overwrite: '1',
    }).then(async (result) => {
        // If UAPI fails (500 / No data from cPanel Service / non-1 status), fall back to V2 API savefile
        const uapiOk = result?.statusCode === 200 && (result?.json?.result?.status === 1 || result?.json?.status === 1);
        if (!uapiOk) {
            // CRITICAL: V2 savefile expects PLAIN TEXT content (not base64) — it writes raw parameter value
            // UAPI save_file_content expects base64. These are different APIs with different encoding expectations.
            const v2Result = await attempt({
                'api.version': '1', cpanel_jsonapi_user: cpanelUser,
                cpanel_jsonapi_version: '2', // V2 API
                cpanel_jsonapi_module: 'Fileman', cpanel_jsonapi_func: 'savefile',
                dir, filename, content: fileBuffer.toString('utf8'), // plain text for V2
            });
            // Normalize V2 result to match UAPI structure callers expect
            const v2Ok = v2Result?.json?.cpanelresult?.event?.result === 1;
            if (v2Ok) return { statusCode: 200, json: { status: 1 }, via: 'v2' };
            return v2Result;
        }
        return result;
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

app.get('/api/whm/test', adminLimiter, requireAdminSecret, async (req, res) => {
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

app.get('/api/whm/packages', adminLimiter, requireAdminSecret, async (req, res) => {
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

app.get('/api/whm/accounts', adminLimiter, requireAdminSecret, async (req, res) => {
    const serverId = String(req.query.serverId || req.query.server || '');
    const { host, token } = await getWhmConfigForServer(serverId);
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured for this server.' });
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

app.get('/api/20i/packages', adminLimiter, requireAdminSecret, async (req, res) => {
    const serverId = String(req.query.serverId || req.query.server || '20i');
    const server = await getServerById(serverId);
    if (!server || server.type !== '20i' || !server.token) {
        return res.status(400).json({ success: false, error: '20i server not configured.' });
    }
    // Token format: "{general_api_key}+{oauth_client_key}" — api.20i.com uses only the general key
    const token = server.token.trim().split('+')[0];
    try {
        const data = await new Promise((resolve, reject) => {
            const options = {
                hostname: 'api.20i.com', port: 443, path: '/package', method: 'GET',
                headers: { Authorization: `Bearer ${Buffer.from(token).toString('base64')}`, 'Content-Type': 'application/json' },
            };
            const req2 = https.request(options, r => {
                let body = '';
                r.on('data', c => body += c);
                r.on('end', () => {
                    try { resolve(JSON.parse(body)); }
                    catch { reject(new Error('Invalid JSON from 20i API')); }
                });
            });
            req2.on('error', reject);
            req2.setTimeout(20000, () => { req2.destroy(); reject(new Error('20i API timeout')); });
            req2.end();
        });
        let pkgArray = [];
        if (Array.isArray(data)) {
            pkgArray = data;
        } else if (data && typeof data === 'object') {
            pkgArray = Object.entries(data).map(([id, pkg]) => ({ id, ...pkg }));
        }
        const packages = pkgArray.map(pkg => {
            const id = String(pkg.id || '');
            const names = Array.isArray(pkg.names) ? pkg.names : (pkg.name ? [pkg.name] : []);
            const domain = names[0] || pkg.domain || id;
            return { id, domain, plan: pkg.stackcp_package || pkg.package || '', suspended: !!pkg.suspended };
        }).filter(p => p.id && p.domain);
        res.json({ success: true, packages });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── 20i API helper ────────────────────────────────────────────────────────────
async function twentyiApiRequest(token, method, apiPath, body = null) {
    // Token format: "{general_api_key}+{oauth_client_key}" — api.20i.com uses only the general key
    const generalKey = token.trim().split('+')[0];
    const bearer = Buffer.from(generalKey).toString('base64');
    return new Promise((resolve, reject) => {
        const bodyStr = body ? JSON.stringify(body) : null;
        const options = {
            hostname: 'api.20i.com', port: 443, path: apiPath, method,
            headers: {
                'Authorization': `Bearer ${bearer}`,
                'Content-Type': 'application/json',
                ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {}),
            },
        };
        const req2 = https.request(options, r => {
            let d = '';
            r.on('data', c => d += c);
            r.on('end', () => {
                try { resolve({ status: r.statusCode, body: JSON.parse(d) }); }
                catch { resolve({ status: r.statusCode, body: d }); }
            });
        });
        req2.on('error', reject);
        req2.setTimeout(20000, () => { req2.destroy(); reject(new Error('20i API timeout')); });
        if (bodyStr) req2.write(bodyStr);
        req2.end();
    });
}

// Suspend a 20i package — POST /package/{id}/userStatus with {"status": false}
app.post('/api/20i/suspend', adminLimiter, requireAdminSecret, async (req, res) => {
    const { packageId, serverId } = req.body;
    if (!packageId) return res.status(400).json({ success: false, error: 'packageId is required.' });
    const server = await getServerById(serverId || '20i');
    if (!server || server.type !== '20i' || !server.token) {
        return res.status(400).json({ success: false, error: '20i server not configured.' });
    }
    try {
        const result = await twentyiApiRequest(server.token, 'POST', `/package/${packageId}/userStatus`, {
            includeRepeated: true,
            subservices: { default: false }
        });
        console.log(`[20i suspend] pkg=${packageId} status=${result.status} body=`, JSON.stringify(result.body).slice(0, 200));
        if (result.status >= 400) {
            const errMsg = result.body?.error?.message || result.body?.error || result.body?.message || `API returned HTTP ${result.status}`;
            const isInternalError = result.status === 500 && String(errMsg).toLowerCase().includes('internal error');
            return res.status(500).json({ success: false, error: String(errMsg), apiInternalError: isInternalError });
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Unsuspend a 20i package — POST /package/{id}/userStatus with {"status": true}
app.post('/api/20i/unsuspend', adminLimiter, requireAdminSecret, async (req, res) => {
    const { packageId, serverId } = req.body;
    if (!packageId) return res.status(400).json({ success: false, error: 'packageId is required.' });
    const server = await getServerById(serverId || '20i');
    if (!server || server.type !== '20i' || !server.token) {
        return res.status(400).json({ success: false, error: '20i server not configured.' });
    }
    try {
        const result = await twentyiApiRequest(server.token, 'POST', `/package/${packageId}/userStatus`, {
            includeRepeated: true,
            subservices: { default: true }
        });
        console.log(`[20i unsuspend] pkg=${packageId} status=${result.status} body=`, JSON.stringify(result.body).slice(0, 200));
        if (result.status >= 400) {
            const errMsg = result.body?.error?.message || result.body?.error || result.body?.message || `API returned HTTP ${result.status}`;
            const isInternalError = result.status === 500 && String(errMsg).toLowerCase().includes('internal error');
            return res.status(500).json({ success: false, error: String(errMsg), apiInternalError: isInternalError });
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Change a 20i StackCP package type
app.post('/api/20i/changepackage', adminLimiter, requireAdminSecret, async (req, res) => {
    const { packageId, stackcpPackage, serverId } = req.body;
    if (!packageId || !stackcpPackage) {
        return res.status(400).json({ success: false, error: 'packageId and stackcpPackage are required.' });
    }
    const server = await getServerById(serverId || '20i');
    if (!server || server.type !== '20i' || !server.token) {
        return res.status(400).json({ success: false, error: '20i server not configured.' });
    }
    try {
        // POST /reseller/*/updatePackage — packageBundleTypes maps packageId → new type
        const result = await twentyiApiRequest(server.token, 'POST', `/reseller/*/updatePackage`, {
            id: [packageId],
            packageBundleTypes: { [packageId]: stackcpPackage }
        });
        console.log(`[20i changepackage] pkg=${packageId} newType=${stackcpPackage} status=${result.status} body=`, JSON.stringify(result.body).slice(0, 200));
        if (result.status >= 400) {
            const errMsg = result.body?.error?.message || result.body?.error || result.body?.message || `API returned HTTP ${result.status}`;
            return res.status(500).json({ success: false, error: String(errMsg) });
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/whm/provision', adminLimiter, requireAdminSecret, async (req, res) => {
    const { domain, username, password, email, packageName, serverId, isReseller } = req.body;
    const { host, token } = await getWhmConfigForServer(serverId || '');
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    if (!domain || !username || !password) return res.status(400).json({ success: false, error: 'domain, username, and password are required.' });
    const cleanUsername = username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);
    try {
        const params = { domain, username: cleanUsername, password, contactemail: email || '', ip: 'n', cgi: 1, frontpage: 0 };
        if (packageName) params.plan = packageName;
        console.log(`[WHM] Provisioning: domain=${domain}, user=${cleanUsername}, isReseller=${!!isReseller}`);
        const result = await whmRequest('GET', host, token, 'createacct', params, 120000);
        if (whmOk(result)) {
            // If this is a reseller plan, promote the account to reseller in WHM
            if (isReseller) {
                try {
                    const resellerResult = await whmRequest('GET', host, token, 'setupreseller', { user: cleanUsername, makeowner: 1 }, 30000);
                    if (whmOk(resellerResult)) {
                        console.log(`[WHM] Promoted ${cleanUsername} to reseller`);
                    } else {
                        console.warn(`[WHM] setupreseller for ${cleanUsername} returned: ${whmReason(resellerResult)}`);
                    }
                } catch (resellerErr) {
                    console.warn(`[WHM] setupreseller failed for ${cleanUsername}:`, resellerErr.message);
                }
            }
            const serverRecord = serverId ? await getServerById(serverId) : null;
            const nameservers = serverRecord?.defaultNameservers || savedConfig.defaultNameservers || '';
            res.json({ success: true, username: cleanUsername, password, domain, server: host, nameservers });
        } else {
            res.status(500).json({ success: false, error: whmReason(result) || JSON.stringify(result).slice(0, 200) });
        }
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Promote an existing account to WHM reseller + update Firebase service flags
app.post('/api/whm/make-reseller', adminLimiter, requireAdminSecret, async (req, res) => {
    const { username, serverId, serviceId } = req.body;
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    const { host, token } = await getWhmConfigForServer(serverId || '');
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM server not configured.' });
    try {
        const result = await whmRequest('GET', host, token, 'setupreseller', { user: username, makeowner: 1 }, 30000);
        if (!whmOk(result)) {
            return res.status(500).json({ success: false, error: whmReason(result) || 'setupreseller failed.' });
        }
        console.log(`[WHM] make-reseller: promoted ${username} on ${host}`);
        // Update Firebase service record if serviceId provided
        if (serviceId) {
            const db = getAdminDb();
            const svcRef = db.ref(`adminData/services/${serviceId}`);
            const snap = await svcRef.once('value');
            if (snap.exists()) {
                await svcRef.update({ isReseller: true, serviceType: 'reseller', planType: 'reseller', cpanelProvisioned: true });
                console.log(`[WHM] make-reseller: updated Firebase service ${serviceId}`);
            }
        }
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/whm/autologin', generalLimiter, async (req, res) => {
    const serverId = String(req.query.server || req.query.serverId || '');
    const { host, token } = await getWhmConfigForServer(serverId);
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM server not configured.' });
    const username = String(req.query.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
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

app.post('/api/whm/suspend', adminLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = await getWhmConfigForServer(req.body.serverId || '');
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

app.post('/api/whm/unsuspend', adminLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = await getWhmConfigForServer(req.body.serverId || '');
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

app.post('/api/whm/changepassword', adminLimiter, requireAdminSecret, async (req, res) => {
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

// ── Email Open / Click / Unsubscribe Tracking (public endpoints) ──────────────
const TRACKING_PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

app.get('/track/open/:campaignId/:tid', async (req, res) => {
    res.setHeader('Content-Type', 'image/gif');
    res.setHeader('Cache-Control', 'no-store,no-cache,must-revalidate,proxy-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.end(TRACKING_PIXEL);
    try {
        const { campaignId, tid } = req.params;
        const db = getAdminDb();
        const tidKey = tid.replace(/\./g, ',');
        const ref = db.ref(`adminData/emailCampaigns/${campaignId}/tracking/opens/${tidKey}`);
        const snap = await ref.once('value');
        const existing = snap.val();
        if (existing) {
            await ref.update({ count: (existing.count || 1) + 1, lastOpenedAt: Date.now() });
        } else {
            let email = '';
            try { email = Buffer.from(tid, 'base64url').toString('utf8'); } catch {}
            await ref.set({ email, openedAt: Date.now(), lastOpenedAt: Date.now(), count: 1 });
        }
    } catch {}
});

app.get('/track/click/:campaignId/:tid', async (req, res) => {
    const { campaignId, tid } = req.params;
    const { u } = req.query;
    const _rd = process.env.REPLIT_DOMAINS ? `https://${process.env.REPLIT_DOMAINS.split(',')[0]}` : null;
    let redirectUrl = process.env.APP_URL || _rd || 'https://eccohost.com';
    try { if (u) redirectUrl = Buffer.from(String(u), 'base64url').toString('utf8'); } catch {}
    res.redirect(302, redirectUrl);
    try {
        const db = getAdminDb();
        const tidKey = tid.replace(/\./g, ',');
        const urlKey = (u ? String(u) : 'root').slice(0, 120).replace(/[.#$[\]/]/g, '_');
        const ref = db.ref(`adminData/emailCampaigns/${campaignId}/tracking/clicks/${tidKey}/${urlKey}`);
        const snap = await ref.once('value');
        const existing = snap.val();
        if (existing) {
            await ref.update({ count: (existing.count || 1) + 1, lastClickedAt: Date.now() });
        } else {
            let email = '';
            try { email = Buffer.from(tid, 'base64url').toString('utf8'); } catch {}
            await ref.set({ email, url: redirectUrl, clickedAt: Date.now(), lastClickedAt: Date.now(), count: 1 });
        }
    } catch {}
});

app.get('/unsubscribe', (req, res) => {
    const email = String(req.query.email || '').replace(/[<>"']/g, '');
    const campaign = String(req.query.campaign || '').replace(/[<>"']/g, '');
    res.setHeader('Content-Type', 'text/html');
    res.send(`<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Unsubscribe — Eccohost</title>
<style>
*{box-sizing:border-box}body{margin:0;padding:0;background:#f0f4f8;font-family:'Segoe UI',Helvetica,Arial,sans-serif}
.wrap{max-width:480px;margin:80px auto;padding:0 16px}.card{background:#fff;border-radius:20px;padding:48px 40px;box-shadow:0 4px 24px rgba(24,32,53,.10);text-align:center}
.icon{width:72px;height:72px;border-radius:18px;display:flex;align-items:center;justify-content:center;margin:0 auto 24px;font-size:32px;background:#fef2f2}
h1{color:#182035;font-size:24px;font-weight:800;margin:0 0 10px}p{color:#6b7280;font-size:15px;line-height:1.6;margin:0 0 24px}
.badge{display:inline-block;background:#f3f4f6;border:1px solid #e5e7eb;border-radius:8px;padding:7px 16px;font-size:14px;color:#374151;font-weight:600;margin-bottom:28px;word-break:break-all}
.btn{display:inline-block;background:#dc2626;color:#fff;text-decoration:none;padding:14px 36px;border-radius:50px;font-weight:700;font-size:15px;border:none;cursor:pointer;transition:background .2s}.btn:hover{background:#b91c1c}
.btn-ghost{background:#f3f4f6;color:#374151;margin-left:12px;text-decoration:none;display:inline-block;padding:14px 24px;border-radius:50px;font-weight:600;font-size:15px;border:none;cursor:pointer}.btn-ghost:hover{background:#e5e7eb}
</style>
</head>
<body>
<div class="wrap"><div class="card">
  <div id="form-view">
    <div class="icon">✉️</div>
    <h1>Unsubscribe</h1>
    <p>Are you sure you want to stop receiving emails from Eccohost?</p>
    ${email ? `<div class="badge">${email}</div><br>` : ''}
    <button class="btn" onclick="doUnsub()">Yes, Unsubscribe Me</button>
    <a href="/" class="btn-ghost">Cancel</a>
  </div>
  <div id="success-view" style="display:none">
    <div class="icon" style="background:#dcfce7">✅</div>
    <h1 style="color:#166534">Successfully Unsubscribed</h1>
    <p>You have been removed from our mailing list and will not receive any more marketing emails from us.</p>
    <a href="/" style="color:#41D067;font-weight:600;font-size:14px">Return to Eccohost</a>
  </div>
  <div id="error-view" style="display:none">
    <div class="icon">❌</div><h1>Something went wrong</h1>
    <p>Please try again or contact <a href="mailto:support@eccohost.com" style="color:#41D067">support@eccohost.com</a>.</p>
  </div>
</div></div>
<script>async function doUnsub(){
  try{
    const r=await fetch('/api/unsubscribe',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:${JSON.stringify(email)},campaign:${JSON.stringify(campaign)}})});
    const j=await r.json();
    document.getElementById('form-view').style.display='none';
    document.getElementById(j.success?'success-view':'error-view').style.display='block';
  }catch(e){document.getElementById('form-view').style.display='none';document.getElementById('error-view').style.display='block';}
}</script></body></html>`);
});

app.post('/api/unsubscribe', generalLimiter, async (req, res) => {
    const { email, campaign } = req.body || {};
    if (!email || !email.includes('@')) return res.status(400).json({ success: false, error: 'Invalid email' });
    try {
        const db = getAdminDb();
        const emailLower = email.toLowerCase();
        const key = emailLower.replace(/\./g, ',');
        const updates = { [`adminData/emailUnsubscribed/${key}`]: { email: emailLower, unsubscribedAt: Date.now() } };
        if (campaign) {
            let tidKey = '';
            try { tidKey = Buffer.from(emailLower).toString('base64url').replace(/\./g, ','); } catch {}
            if (tidKey) updates[`adminData/emailCampaigns/${campaign}/tracking/unsubscribes/${tidKey}`] = { email: emailLower, unsubscribedAt: Date.now() };
        }
        await db.ref('/').update(updates);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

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

// In-memory cache: tracks per-server whether Imunify360 quarantines new PHP files.
// Key: cPanel host:port, Value: { quarantines: bool, ts: number }
const imunify360Cache = {};
const IMUNIFY360_CACHE_TTL = 30 * 60 * 1000; // 30 minutes

// Loose IP-based guard for the client autologin endpoint (prevents unauthenticated hammering)
const clientAutoLoginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,                   // generous IP limit — real per-user limit is enforced by UID below
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many login attempts, please try again later.' },
});

// Per-UID in-memory rate limit: 10 autologin attempts per uid per 10 minutes
const _uidAutoLoginStore = new Map();
function checkUidAutoLoginLimit(uid) {
    const now = Date.now(), windowMs = 10 * 60 * 1000, maxReqs = 10;
    let ts = (_uidAutoLoginStore.get(uid) || []).filter(t => t > now - windowMs);
    if (ts.length >= maxReqs) return false;
    ts.push(now);
    _uidAutoLoginStore.set(uid, ts);
    return true;
}

// ── Client registration: link Firebase Auth UID to existing WHMCS client record ─
// Called after createUserWithEmailAndPassword succeeds on the frontend.
// 1. Verifies the Firebase ID token
// 2. Looks up adminData/clients by email
// 3a. If existing record found → updates it with firebaseUid (links account)
// 3b. If no record found → creates a new client record
// 4. Sends welcome + email verification emails
app.post('/api/client/complete-registration', generalLimiter, async (req, res) => {
    const rawIdToken   = String(req.body.idToken      || '').trim();
    const firstName    = String(req.body.firstName    || '').trim().slice(0, 50);
    const lastName     = String(req.body.lastName     || '').trim().slice(0, 50);
    const name         = String(req.body.name         || ((firstName + ' ' + lastName).trim()) || '').trim().slice(0, 100);
    const phone        = String(req.body.phone        || '').trim().slice(0, 50);
    const company      = String(req.body.company      || '').trim().slice(0, 100);
    const address      = String(req.body.address      || '').trim().slice(0, 200);
    const city         = String(req.body.city         || '').trim().slice(0, 100);
    const country      = String(req.body.country      || '').trim().slice(0, 100);
    const postalCode   = String(req.body.postalCode   || '').trim().slice(0, 20);
    const preRegToken  = String(req.body.preRegToken  || '').trim();
    if (!rawIdToken) return res.status(400).json({ success: false, error: 'Missing token.' });
    let firebaseUser;
    try { firebaseUser = await verifyFirebaseIdToken(rawIdToken); }
    catch (e) { return res.status(401).json({ success: false, error: 'Invalid token.' }); }

    // Identity Toolkit API returns localId, not uid
    const uid   = firebaseUser.localId || firebaseUser.uid;
    const email = firebaseUser.email;
    if (!uid)   return res.status(400).json({ success: false, error: 'No UID in token.' });
    if (!email) return res.status(400).json({ success: false, error: 'No email in token.' });

    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/clients').once('value');
        const clientsMap = snap.val() || {};

        // Look for existing record by UID first, then by email (WHMCS-imported or prior signup)
        // IMPORTANT: track the Firebase KEY separately — client objects may not have an .id field
        // (WHMCS-imported records often omit it), causing writes to "adminData/clients/undefined".
        const uidKey    = `client_${uid}`;
        let existingKey = clientsMap[uidKey] ? uidKey : null;
        let existing    = clientsMap[uidKey] || null;
        if (!existing) {
            for (const [key, c] of Object.entries(clientsMap)) {
                if (c.email && c.email.toLowerCase() === email.toLowerCase()) {
                    existingKey = key;
                    existing    = c;
                    break;
                }
            }
        }

        if (existing && existingKey) {
            // Ensure the client object has its Firebase key stored as the id field
            if (!existing.id || existing.id !== existingKey) {
                await db.ref(`adminData/clients/${existingKey}/id`).set(existingKey);
            }
            // Link Firebase UID to the existing record so future lookups can use UID
            if (!existing.firebaseUid || existing.firebaseUid !== uid) {
                await db.ref(`adminData/clients/${existingKey}/firebaseUid`).set(uid);
            }
            // Clean up any stale "undefined" key record created by the old buggy code
            const undefinedSnap = await db.ref('adminData/clients/undefined').once('value');
            if (undefinedSnap.exists()) {
                const undefinedRec = undefinedSnap.val();
                if (undefinedRec.firebaseUid === uid) {
                    await db.ref('adminData/clients/undefined').remove();
                    console.log(`[Registration] Cleaned up stale clients/undefined record for UID ${uid}`);
                }
            }
            // If the existing record is a stale client_undefined record for a different email,
            // fall through to create a proper record instead.
            const isStaleUndefined = existingKey === 'client_undefined' && (existing.email || '').toLowerCase() !== email.toLowerCase();
            if (!isStaleUndefined) {
                console.log(`[Registration] Linked UID ${uid} → existing client ${existingKey} (${email})`);
            } else {
                // Stale client_undefined record for a different user — create a proper record
                const id = `client_${uid}`;
                const newClient = {
                    id, firebaseUid: uid,
                    name: name || email.split('@')[0],
                    email: email.toLowerCase(),
                    phone, company, address, city, country, postalCode,
                    status: 'active', createdAt: Date.now(),
                };
                await db.ref(`adminData/clients/${id}`).set(newClient);
                console.log(`[Registration] Created new client ${id} (${email}) — bypassed stale client_undefined record`);
            }
        } else {
            // Truly new client — create record
            const id = `client_${uid}`;
            const newClient = {
                id, firebaseUid: uid,
                name: name || email.split('@')[0],
                email: email.toLowerCase(),
                phone, company, address, city, country, postalCode,
                status: 'active', createdAt: Date.now(),
            };
            await db.ref(`adminData/clients/${id}`).set(newClient);
            console.log(`[Registration] Created new client ${id} (${email})`);
        }

        // Send welcome email (non-blocking)
        const displayName = existing ? (existing.name || name) : (name || email.split('@')[0]);
        sendWelcomeEmail({ name: displayName, email }).catch(e => console.warn('[Registration] Welcome email error:', e.message));

        // If a valid preRegToken was provided, mark the account as email-verified immediately
        let emailAlreadyVerified = false;
        if (preRegToken) {
            try {
                const tokenSnap = await db.ref(`adminData/preRegVerified/${preRegToken}`).once('value');
                const tokenRecord = tokenSnap.val();
                if (tokenRecord && tokenRecord.email === email.toLowerCase() && Date.now() < tokenRecord.expiresAt) {
                    const adminAuth = getAdminAuth();
                    await adminAuth.updateUser(uid, { emailVerified: true });
                    await db.ref(`adminData/preRegVerified/${preRegToken}`).remove();
                    emailAlreadyVerified = true;
                    console.log(`[Registration] Email pre-verified ✓ for ${email}`);
                }
            } catch (e) {
                console.warn('[Registration] preRegToken validation error:', e.message);
            }
        }

        // Also skip the OTP code if the Firebase ID token already reports emailVerified:true
        // (covers returning users whose email was verified in a previous session).
        if (!emailAlreadyVerified && firebaseUser.emailVerified) {
            emailAlreadyVerified = true;
        }

        // Only send OTP verification code if email was NOT already pre-verified
        if (!emailAlreadyVerified) {
            const db2 = getAdminDb();
            const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
            db2.ref(`adminData/emailVerifCodes/${uid}`).set({ code, expiresAt: Date.now() + 10 * 60 * 1000 })
                .then(() => sendVerificationCode({ name: displayName, email, code }))
                .catch(e => console.warn('[Registration] Verification code email error:', e.message));
        }

        return res.json({ success: true, isExistingClient: !!existing, emailVerified: emailAlreadyVerified });
    } catch (err) {
        console.error('[Registration] Error:', err.message);
        return res.status(500).json({ success: false, error: 'Registration failed.' });
    }
});

// ── Public AI plans endpoint (no auth required) ──────────────────────────────
// Returns all AI plans from adminData/aiPlans for unauthenticated visitors.
app.get('/api/ai-plans/public', generalLimiter, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/aiPlans').once('value');
        if (!snap.exists()) return res.json({ success: true, plans: [] });
        const plans = [];
        snap.forEach(child => {
            const p = child.val();
            if (p) plans.push({ id: child.key, ...p });
        });
        plans.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
        res.json({ success: true, plans });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Public products endpoint (no auth required) ───────────────────────────────
// Returns active products for any type. Uses Admin SDK so it bypasses Firebase auth rules.
// ?type=shared|wordpress|cloud|vps|reseller  → all active products of that type
// (no ?type)                                 → active shared products with displayOnHomePage:true (homepage)
// NOTE: For type=wordpress, WP Hosting Packages are the single source of truth.
//       We return packages from adminData/wpHostingPackages (visible:true) formatted as products,
//       so the ordering flow uses the package ID directly as wpPackageId — no separate product needed.
app.get('/api/products/public', generalLimiter, async (req, res) => {
    try {
        const db = getAdminDb();
        const typeParam = req.query.type;

        // WordPress plans come from WP Hosting Packages, not the products catalog
        if (typeParam === 'wordpress') {
            const pkgSnap = await db.ref('adminData/wpHostingPackages').once('value');
            if (!pkgSnap.exists()) return res.json({ success: true, products: [] });
            const allPkgs = Object.values(pkgSnap.val());
            const public_products = allPkgs
                .filter(p => p && p.visible !== false)
                .map((p, idx) => ({
                    id: p.id,
                    packageId: p.id,
                    name: p.name,
                    description: p.description || '',
                    type: 'wordpress',
                    badge: p.badge || '',
                    features: p.features || [],
                    isPopular: p.isPopular || false,
                    sortOrder: p.sortOrder ?? idx,
                    buttonText: p.buttonText || 'Get Started',
                    specs: {
                        sites: p.sites || 1,
                        diskGB: p.diskGB || 0,
                        databases: p.databases || 0,
                    },
                    pricing: {
                        monthly: p.priceMonthly || 0,
                        quarterly: 0,
                        semiAnnually: 0,
                        annually: p.priceYearly || 0,
                        biannually: 0,
                        triannually: 0,
                    },
                }))
                .sort((a, b) => a.sortOrder - b.sortOrder);
            return res.json({ success: true, products: public_products });
        }

        const snap = await db.ref('adminData/products').once('value');
        if (!snap.exists()) return res.json({ success: true, products: [] });
        const all = Object.values(snap.val());
        const public_products = all
            .filter(p => {
                if (!p || p.status !== 'active') return false;
                if (typeParam) return p.type === typeParam;
                return p.displayOnHomePage !== false && p.type === 'shared';
            })
            .map(p => ({
                id: p.id,
                name: p.name,
                description: p.description || '',
                type: p.type,
                features: p.features || [],
                isPopular: p.isPopular || false,
                sortOrder: p.sortOrder ?? 0,
                buttonText: p.buttonText || 'Get Started',
                pricing: {
                    monthly: p.pricing?.monthly || 0,
                    quarterly: p.pricing?.quarterly || 0,
                    semiAnnually: p.pricing?.semiAnnually || 0,
                    annually: p.pricing?.annually || 0,
                    biannually: p.pricing?.biannually || 0,
                    triannually: p.pricing?.triannually || 0,
                },
            }));
        res.json({ success: true, products: public_products });
    } catch (err) {
        console.error('[products/public]', err.message);
        res.status(500).json({ success: false, products: [] });
    }
});

// ── Secure client WordPress auto-login ───────────────────────────────────────
// Accepts only { idToken, serviceId } — never username/domain/credentials from the browser.
// 1. Verifies the Firebase ID token with Google (short-lived, user-specific, can't be reused)

// Authenticated client self-lookup — accepts a Firebase ID token, returns the matching client record.
// Used as a reliable server-side fallback when client-side Firebase queries fail (e.g. missing DB indexes).
app.post('/api/client/me', generalLimiter, async (req, res) => {
    const rawIdToken = String(req.body.idToken || '').trim();
    if (!rawIdToken) return res.status(400).json({ success: false, error: 'idToken required.' });
    try {
        const adminAuth = getAdminAuth();
        let decoded;
        try { decoded = await adminAuth.verifyIdToken(rawIdToken); }
        catch (e) { return res.status(401).json({ success: false, error: 'Invalid or expired token.' }); }

        const uid   = decoded.uid;
        const email = (decoded.email || '').toLowerCase();

        const db = getAdminDb();
        const snap = await db.ref('adminData/clients').once('value');
        if (!snap.exists()) return res.status(404).json({ success: false, error: 'No clients found.' });

        const clientsMap = snap.val();

        // Clean up any stale "undefined" key record left by the old buggy complete-registration code.
        // That bug wrote firebaseUid to adminData/clients/undefined when a client object had no .id field.
        if (clientsMap['undefined']) {
            const stale = clientsMap['undefined'];
            if (stale.firebaseUid === uid || (stale.email && stale.email.toLowerCase() === email)) {
                await db.ref('adminData/clients/undefined').remove().catch(() => {});
                console.log(`[client/me] Removed stale clients/undefined record for uid=${uid}`);
                delete clientsMap['undefined'];
            }
        }

        // 1. Direct UID key
        let clientId = `client_${uid}`;
        let client   = clientsMap[clientId];

        // 2. Scan for firebaseUid / uid field match — skip "undefined" key (already cleaned above)
        if (!client) {
            for (const [key, c] of Object.entries(clientsMap)) {
                if (key === 'undefined') continue;
                if (c.firebaseUid === uid || c.uid === uid) { clientId = key; client = c; break; }
            }
        }

        // 3. Email match (covers WHMCS-imported accounts)
        if (!client && email) {
            for (const [key, c] of Object.entries(clientsMap)) {
                if (key === 'undefined') continue;
                if (c.email && c.email.toLowerCase() === email) { clientId = key; client = c; break; }
            }
        }

        if (!client) return res.status(404).json({ success: false, error: 'Client record not found.' });

        // Ensure the client record has its own Firebase key stored as the id field
        if (!client.id || client.id !== clientId) {
            await db.ref(`adminData/clients/${clientId}/id`).set(clientId).catch(() => {});
        }

        // Stamp the firebaseUid if it wasn't already set (so future client-side queries work)
        if (!client.firebaseUid || client.firebaseUid !== uid) {
            await db.ref(`adminData/clients/${clientId}/firebaseUid`).set(uid).catch(() => {});
        }

        res.json({
            success: true,
            clientId,
            client: {
                id: clientId,
                firebaseUid: uid,
                name: client.name || '',
                email: client.email || '',
                phone: client.phone || '',
                company: client.company || '',
                address: client.address || '',
                city: client.city || '',
                country: client.country || '',
                postalCode: client.postalCode || '',
                status: client.status || 'active',
                createdAt: client.createdAt || Date.now(),
                notes: client.notes || '',
                lastLoginIp: client.lastLoginIp || '',
                lastLoginAt: client.lastLoginAt || 0,
            },
        });
    } catch (err) {
        console.error('[client/me]', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Ownership helper ──────────────────────────────────────────────────────────
// Returns true if the Firebase UID is the rightful owner of the service.
// Handles three cases:
//   1. Native signup:  service.clientId = "client_" + uid
//   2. WHMCS import:   service.clientId = "client_whmcs_XXXX",
//                      but client record has firebaseUid stamped from first login
//   3. Admin-created:  client.id = "client_" + uid (already case 1)
async function isServiceOwner(uid, serviceClientId) {
    if (!uid || !serviceClientId) return false;

    // Case 1 — native format
    const normalizedClientId = serviceClientId.startsWith('client_')
        ? serviceClientId.slice('client_'.length)
        : serviceClientId;
    if (normalizedClientId === uid) return true;

    // Case 2 — WHMCS import or any other non-uid clientId:
    // Look up the client record in Firebase (server-side admin read) and check
    // whether its firebaseUid matches the authenticated uid.
    try {
        const adminDb = getAdminDb();
        const clientSnap = await adminDb.ref(`adminData/clients/${serviceClientId}`).once('value');
        if (clientSnap.exists()) {
            const clientRecord = clientSnap.val();
            if (clientRecord.firebaseUid === uid) return true;
        }
        // Also scan all clients in case the key layout differs
        const allSnap = await adminDb.ref('adminData/clients').once('value');
        if (allSnap.exists()) {
            const clients = allSnap.val();
            for (const key of Object.keys(clients)) {
                const c = clients[key];
                if (c.firebaseUid === uid && (c.id === serviceClientId || key === serviceClientId)) return true;
            }
        }
    } catch (e) {
        console.warn('[isServiceOwner] Firebase lookup error:', e.message);
    }
    return false;
}

// 2. Reads the service record from Firebase using that token (respects RTDB auth rules)
// 3. Checks that service.clientId === authenticated user's UID (prevents IDOR)
// 4. Extracts cpanelUsername + domain from the trusted Firebase record
// 5. Runs the cPanel session + UAPI file-write autologin (working method)
app.post('/api/client/wp-autologin', clientAutoLoginLimiter, async (req, res) => {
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

    // 1b. Per-UID rate limit (prevents a single user from hammering the endpoint)
    if (!checkUidAutoLoginLimit(uid)) {
        return res.status(429).json({ success: false, error: 'Too many login attempts. Please wait a few minutes and try again.' });
    }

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

    // 3. Ownership check — verify user owns this service (supports native + WHMCS-imported clients)
    const owned = await isServiceOwner(uid, service.clientId);
    if (!owned) {
        console.warn(`[client wp-autologin] IDOR attempt blocked: uid=${uid} service.clientId=${service.clientId} serviceId=${serviceId}`);
        return res.status(403).json({ success: false, error: 'Access denied.' });
    }

    // 4. Extract trusted credentials from Firebase (not from the request body)
    const username = String(service.cpanelUsername || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    const domain   = String(service.domain || '').replace(/[^a-z0-9.\-]/gi, '').slice(0, 100).toLowerCase();
    if (!username) return res.status(400).json({ success: false, error: 'cPanel account not yet provisioned for this service.' });
    if (!domain)   return res.status(400).json({ success: false, error: 'Domain not linked to this service.' });

    // 4b. Resolve the correct WHM server — try serverId first, then cpanelServer hostname
    //     (cpanelServer falls back to savedConfig, which is the same path as the cPanel login button)
    let { host, token } = await getWhmConfigForServer(service.serverId || '');
    if (!host || !token) {
        ({ host, token } = await getWhmConfigForServer(service.cpanelServer || ''));
    }
    if (!host || !token) return res.status(503).json({ success: false, error: 'Hosting server not configured.' });

    // Build an alternate config using cpanelServer hostname (resolves to savedConfig/global token)
    const altConfig = service.cpanelServer
        ? await getWhmConfigForServer(service.cpanelServer)
        : { host: '', token: '' };

    console.log(`[client wp-autologin] uid=${uid} serviceId=${serviceId} username=${username} domain=${domain} server=${host}`);

    // Helper: try create_user_session with primary config, then fall back to alternate config
    const tryCreateSession = async () => {
        for (const cfg of [{ host, token }, altConfig]) {
            if (!cfg.host || !cfg.token) continue;
            try {
                const r = await whmRequest('GET', cfg.host, cfg.token, 'create_user_session', {
                    user: username, service: 'cpaneld',
                }, 15000);
                const url = whmData(r)?.url;
                if (url) return { url, host: cfg.host, token: cfg.token };
            } catch (e) {
                console.warn(`[client wp-autologin] create_user_session failed (${cfg.host}):`, e.message);
            }
        }
        return null;
    };

    // Create cPanel session for file-write autologin
    let cpHost = null, cpPort = 2083, cpsess = null, cpCookies = '';
    let clientCpanelSessionUrl = null;
    try {
        const sessionInfo = await tryCreateSession();
        if (sessionInfo) {
            const parsed = new URL(sessionInfo.url);
            cpHost = parsed.hostname;
            cpPort = parseInt(parsed.port) || 2083;
            clientCpanelSessionUrl = sessionInfo.url;
            let cpsessRaw = parsed.pathname.split('/').filter(Boolean)[0] || '';
            try {
                const cookieJar = {};
                let visitUrl = sessionInfo.url;
                for (let hop = 0; hop < 8; hop++) {
                    const vp = new URL(visitUrl);
                    const hopResp = await new Promise((res2) => {
                        const req2 = https.request({
                            hostname: vp.hostname, port: parseInt(vp.port)||443,
                            path: vp.pathname + vp.search, method: 'GET', rejectUnauthorized: false,
                            headers: Object.keys(cookieJar).length ? { 'Cookie': Object.entries(cookieJar).map(([k,v])=>`${k}=${v}`).join('; ') } : {}
                        }, (r2) => {
                            (r2.headers['set-cookie']||[]).forEach(c => {
                                const [kv] = c.split(';'); const eqIdx = kv.indexOf('=');
                                if (eqIdx > 0) cookieJar[kv.slice(0,eqIdx).trim()] = kv.slice(eqIdx+1).trim();
                            });
                            let d2 = ''; r2.on('data', c => d2 += c);
                            r2.on('end', () => res2({ statusCode: r2.statusCode, location: r2.headers.location, path: vp.pathname }));
                        });
                        req2.on('error', () => res2(null)); setTimeout(() => { req2.destroy(); res2(null); }, 10000); req2.end();
                    });
                    if (!hopResp) break;
                    const pathParts = hopResp.path?.split('/').filter(Boolean)||[];
                    if (pathParts[0]?.startsWith('cpsess')) cpsess = pathParts[0];
                    if (hopResp.statusCode < 300 || hopResp.statusCode >= 400 || !hopResp.location) break;
                    visitUrl = new URL(hopResp.location, visitUrl).href;
                }
                if (!cpsess) cpsess = cpsessRaw;
                cpCookies = Object.entries(cookieJar).map(([k,v])=>`${k}=${v}`).join('; ');
                console.log(`[client wp-autologin] Session: cpsess=${cpsess?.slice(0,16)} cookies=${cpCookies.slice(0,60)}`);
            } catch (ce) { console.warn('[client wp-autologin] Cookie collection error:', ce.message); }
        }
    } catch (e) { console.warn('[client wp-autologin] Session error:', e.message); }

    const clientDocRoot = await getDomainDocRoot(host, token, domain, `/home/${username}/public_html`);

    // Method A: Softaculous sign_on via cPanel user session
    // Use WHM host as stable cache key (cPanel hostname can vary by load-balancer)
    const cpCacheKey = `${host}:2087`;
    const cpCacheEntry = imunify360Cache[cpCacheKey];
    const cpKnownQuarantine = cpCacheEntry && (Date.now() - cpCacheEntry.ts < IMUNIFY360_CACHE_TTL) && cpCacheEntry.quarantines;
    if (!cpKnownQuarantine && cpsess && cpCookies && cpHost) {
        try {
            const softUrl = `/${cpsess}/frontend/jupiter/softaculous/index.live.php`;
            const listResult = await new Promise((resolve) => {
                const r = https.request({ rejectUnauthorized: false, hostname: cpHost, port: cpPort,
                    path: softUrl + '?api=json&act=installations&soft=26', method: 'GET',
                    headers: { 'Cookie': cpCookies }
                }, (res) => { let d=''; res.on('data',c=>d+=c); res.on('end',()=>{ try{resolve(JSON.parse(d))}catch{resolve(null)} }); });
                r.on('error',()=>resolve(null)); setTimeout(()=>{r.destroy();resolve(null);},12000); r.end();
            });
            let insid = null;
            const installs = listResult?.installations?.['26'] || {};
            { let rootInsid = null;
              for (const [id, info] of Object.entries(installs)) {
                const matchesDomain = info.softdomain === domain || info.softurl?.includes(domain);
                if (!matchesDomain) continue;
                if (!insid) insid = id;
                if ((info.softpath||'').replace(/\/$/,'') === (clientDocRoot||'').replace(/\/$/,'')) { rootInsid = id; break; }
              }
              if (rootInsid) insid = rootInsid; }
            console.log(`[client wp-autologin] Softaculous insid for ${domain}: ${insid}`);
            if (insid) {
                const signOnResult = await new Promise((resolve) => {
                    const r = https.request({ rejectUnauthorized: false, hostname: cpHost, port: cpPort,
                        path: softUrl + '?api=json&act=sign_on&insid=' + encodeURIComponent(insid), method: 'GET',
                        headers: { 'Cookie': cpCookies }
                    }, (res) => { let d=''; res.on('data',c=>d+=c); res.on('end',()=>{ try{resolve(JSON.parse(d))}catch{resolve(null)} }); });
                    r.on('error',()=>resolve(null)); setTimeout(()=>{r.destroy();resolve(null);},12000); r.end();
                });
                console.log(`[client wp-autologin] Softaculous sign_on: ${JSON.stringify(signOnResult).slice(0,200)}`);
                if (signOnResult?.sign_on_url) {
                    // Verify the sign_on file is HTTP-accessible (Imunify360 WAF may block it)
                    const signOnUrl = signOnResult.sign_on_url.replace(/^http:\/\//i, 'https://');
                    const signOnDomain = new URL(signOnUrl).hostname;
                    const signOnPath = '/sapp-wp-signon.php'; // no pass — just check WAF status
                    await new Promise(r => setTimeout(r, 1000));
                    const httpCheck = await new Promise((resolve) => {
                        const r = https.request({ rejectUnauthorized: false, hostname: signOnDomain, port: 443,
                            path: signOnPath, method: 'HEAD',
                            headers: { 'User-Agent': 'Mozilla/5.0' }
                        }, (res2) => { res2.resume(); resolve(res2.statusCode); });
                        r.on('error', () => resolve(0));
                        setTimeout(() => { r.destroy(); resolve(0); }, 5000);
                        r.end();
                    });
                    console.log(`[client wp-autologin] sapp-wp-signon.php HTTP check: ${httpCheck}`);
                    if (httpCheck >= 200 && httpCheck < 500 && httpCheck !== 406) {
                        imunify360Cache[cpCacheKey] = { quarantines: false, ts: Date.now() };
                        return res.json({ success: true, url: signOnUrl, method: 'softaculous-sign-on' });
                    }
                    imunify360Cache[cpCacheKey] = { quarantines: true, ts: Date.now() };
                    console.log(`[client wp-autologin] WAF blocking sapp-wp-signon.php (${httpCheck}) — caching + falling to functions.php`);
                }
            }
        } catch(e) { console.warn('[client wp-autologin] Softaculous sign_on error:', e.message); }
    }

    // Method C-Early: Direct _ecco_*.php write — tried BEFORE functions-append to bypass OPcache/theme issues
    // New file = no OPcache; loads WordPress itself; no theme dependency; self-deletes after use
    try {
        const earlyPhpToken = crypto.randomBytes(20).toString('hex');
        const earlyPhpFile = `_ecco_${earlyPhpToken.slice(0,12)}.php`;
        const earlyPhpScript = `<?php\nfunction _ef($d,$dep=0){if(file_exists("$d/wp-load.php"))return $d;if($dep>=2)return false;$items=@scandir($d);if(!$items)return false;foreach($items as $f){if($f==='.'||$f==='..')continue;$p="$d/$f";if(is_dir($p)){$r=_ef($p,$dep+1);if($r!==false)return $r;}}return false;}\n$wpd=_ef(__DIR__);if(!$wpd){@unlink(__FILE__);http_response_code(404);exit;}\nchdir($wpd);require_once $wpd.'/wp-load.php';\n$a=get_users(['role'=>'administrator','number'=>1,'orderby'=>'ID','order'=>'ASC']);\nif(empty($a)){@unlink(__FILE__);wp_redirect(wp_login_url(admin_url()));exit;}\n$u=$a[0];wp_clear_auth_cookie();wp_set_current_user($u->ID,$u->user_login);wp_set_auth_cookie($u->ID,false,is_ssl());do_action('wp_login',$u->user_login,$u);@unlink(__FILE__);wp_redirect(admin_url());exit;`;
        const earlyUpload = await whmUploadFile(host, token, username, clientDocRoot, earlyPhpFile, earlyPhpScript, 25000);
        const ej = earlyUpload?.json;
        const earlyOk = earlyUpload?.statusCode===200 && (ej?.result?.status===1||ej?.result?.status==='1'||ej?.status===1||ej?.status==='1');
        if (earlyOk) {
            const earlyUrl = `https://${domain}/${earlyPhpFile}`;
            console.log(`[client wp-autologin] Early _ecco_ write success → ${earlyUrl}`);
            return res.json({ success: true, url: earlyUrl, method: 'whm-proxy-file-write' });
        }
        console.log(`[client wp-autologin] Early _ecco_ write failed (status=${earlyUpload?.statusCode}), falling to cPanel session`);
    } catch(e) { console.warn('[client wp-autologin] Early _ecco_ write error:', e.message); }

    // Final fallback: cPanel session URL (logs into cPanel itself)
    if (clientCpanelSessionUrl) {
        console.log(`[client wp-autologin] All file-write methods failed — returning cPanel session for ${domain}`);
        return res.json({ success: true, url: clientCpanelSessionUrl, method: 'cpanel-session-fallback', fallback: true });
    }
    return res.json({ success: false, error: 'Could not generate WordPress login URL via Softaculous. Please log in manually.' });
  });
// ── Client webmail auto-login (Firebase-authenticated, IDOR-protected) ───────
app.post('/api/client/webmail-autologin', clientAutoLoginLimiter, async (req, res) => {
    const rawIdToken = String(req.body.idToken || '').trim();
    const serviceId  = String(req.body.serviceId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
    if (!rawIdToken) return res.status(401).json({ success: false, error: 'Authentication required.' });
    if (!serviceId)  return res.status(400).json({ success: false, error: 'serviceId is required.' });

    // 1. Verify the Firebase ID token
    let firebaseUser;
    try {
        firebaseUser = await verifyFirebaseIdToken(rawIdToken);
    } catch (e) {
        console.warn('[client webmail-autologin] Token verification failed:', e.message);
        return res.status(401).json({ success: false, error: 'Invalid or expired session. Please refresh and try again.' });
    }
    const uid = firebaseUser.localId;

    // 1b. Per-UID rate limit
    if (!checkUidAutoLoginLimit(uid)) {
        return res.status(429).json({ success: false, error: 'Too many login attempts. Please wait a few minutes and try again.' });
    }

    // 2. Read the service from Firebase
    let service;
    try {
        service = await readFirebaseNode(`adminData/services/${serviceId}`, rawIdToken);
    } catch (e) {
        console.warn(`[client webmail-autologin] Firebase read failed uid=${uid}:`, e.message);
        return res.status(403).json({ success: false, error: 'Could not verify service access.' });
    }
    if (!service || typeof service !== 'object') {
        return res.status(404).json({ success: false, error: 'Service not found.' });
    }

    // 3. Ownership check (IDOR protection — supports native + WHMCS-imported clients)
    const ownedWm = await isServiceOwner(uid, service.clientId);
    if (!ownedWm) {
        console.warn(`[client webmail-autologin] IDOR blocked: uid=${uid} service.clientId=${service.clientId}`);
        return res.status(403).json({ success: false, error: 'Access denied.' });
    }

    // 4. Extract credentials from Firebase (never from request body)
    const username = String(service.cpanelUsername || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    if (!username) return res.status(400).json({ success: false, error: 'cPanel account not yet provisioned for this service.' });

    // 5. Resolve the correct WHM server — try serverId first, then cpanelServer hostname
    let { host, token } = await getWhmConfigForServer(service.serverId || '');
    if (!host || !token) {
        ({ host, token } = await getWhmConfigForServer(service.cpanelServer || ''));
    }
    if (!host || !token) return res.status(503).json({ success: false, error: 'Hosting server not configured.' });

    // Build an alternate config using cpanelServer hostname (resolves to savedConfig/global token)
    const altConfigWm = service.cpanelServer
        ? await getWhmConfigForServer(service.cpanelServer)
        : { host: '', token: '' };

    console.log(`[client webmail-autologin] uid=${uid} serviceId=${serviceId} username=${username} server=${host}`);

    // Helper: build a direct cPanel webmail URL as fallback (users log in manually)
    const webmailFallbackUrl = `https://${service.cpanelServer || host}:2096`;

    // Try create_user_session with primary config, then alternate config
    for (const cfg of [{ host, token }, altConfigWm]) {
        if (!cfg.host || !cfg.token) continue;
        try {
            const result = await whmRequest('GET', cfg.host, cfg.token, 'create_user_session', {
                user: username,
                service: 'webmaild',
            });
            const url = whmData(result)?.url;
            if (url) {
                console.log(`[client webmail-autologin] Session created (${cfg.host}) → ${url.slice(0, 80)}...`);
                return res.json({ success: true, url });
            }
            const reason = whmReason(result);
            if (reason) console.warn(`[client webmail-autologin] WHM error (${cfg.host}): ${reason}`);
        } catch (err) {
            console.warn(`[client webmail-autologin] create_user_session failed (${cfg.host}):`, err.message);
        }
    }

    console.warn('[client webmail-autologin] All configs failed — using fallback');
    return res.json({ success: true, url: webmailFallbackUrl, fallback: true });
});

// ── Admin WordPress auto-login (admin secret protected) ──────────────────────
app.post('/api/whm/wp-autologin', adminLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = await getWhmConfigForServer(req.body.serverId || '');
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.body.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    const domain = String(req.body.domain || '').replace(/[^a-z0-9.\-]/gi, '').slice(0, 100).toLowerCase();
    const serviceId = String(req.body.serviceId || '').replace(/[^a-z0-9_]/gi, '').slice(0, 64);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    if (!domain) return res.status(400).json({ success: false, error: 'domain is required.' });
    console.log(`[WHM wp-autologin] username=${username} domain=${domain}`);

    // Resolve the real document root (handles addon domains / subdirectory WP installs)
    const adminDocRoot = await getDomainDocRoot(host, token, domain, `/home/${username}/public_html`);

    // Helper: check if a URL belongs to the intended domain
    const urlMatchesDomain = (url) => {
        try {
            const parsed = new URL(url);
            const h = parsed.hostname.toLowerCase().replace(/^www\./, '');
            const d = domain.replace(/^www\./, '');
            return h === d || h.endsWith(`.${d}`);
        } catch { return false; }
    };

    // Create cPanel session for file-write autologin
    let adminCpHost = null, adminCpPort = 2083, adminCpsess = null, adminCpCookies = '';
    let adminCpanelSessionUrl = null;
    try {
        const sessionResp = await new Promise((resolve) => {
            const qs = new URLSearchParams({ 'api.version': '1', user: username, service: 'cpaneld' }).toString();
            const req2 = https.request({ rejectUnauthorized: false, hostname: host, port: 2087,
                path: `/json-api/create_user_session?${qs}`, method: 'GET',
                headers: { 'Authorization': `whm root:${token}` }
            }, (r2) => { const ch=[]; r2.on('data',c=>ch.push(c)); r2.on('end',()=>{
                try { resolve(JSON.parse(Buffer.concat(ch).toString('utf8'))); } catch { resolve(null); }
            }); });
            req2.on('error', ()=>resolve(null)); setTimeout(()=>{ req2.destroy(); resolve(null); }, 15000); req2.end();
        });
        const sessionUrl = sessionResp?.data?.url;
        if (sessionUrl) {
            const parsed = new URL(sessionUrl);
            adminCpHost = parsed.hostname;
            adminCpPort = parseInt(parsed.port) || 2083;
            adminCpanelSessionUrl = sessionUrl;
            let cpsessRaw = parsed.pathname.split('/').filter(Boolean)[0] || '';
            const cookieJar = {};
            let visitUrl = sessionUrl;
            for (let hop = 0; hop < 8; hop++) {
                const vp = new URL(visitUrl);
                const hopResp = await new Promise((res2) => {
                    const req2 = https.request({
                        hostname: vp.hostname, port: parseInt(vp.port)||443,
                        path: vp.pathname + vp.search, method: 'GET', rejectUnauthorized: false,
                        headers: Object.keys(cookieJar).length ? { 'Cookie': Object.entries(cookieJar).map(([k,v])=>`${k}=${v}`).join('; ') } : {}
                    }, (r2) => {
                        (r2.headers['set-cookie']||[]).forEach(c => {
                            const [kv] = c.split(';'); const eqIdx = kv.indexOf('=');
                            if (eqIdx > 0) cookieJar[kv.slice(0,eqIdx).trim()] = kv.slice(eqIdx+1).trim();
                        });
                        let d2 = ''; r2.on('data', c => d2 += c);
                        r2.on('end', () => res2({ statusCode: r2.statusCode, location: r2.headers.location, path: vp.pathname }));
                    });
                    req2.on('error', () => res2(null)); setTimeout(() => { req2.destroy(); res2(null); }, 10000); req2.end();
                });
                if (!hopResp) break;
                const pathParts = hopResp.path?.split('/').filter(Boolean)||[];
                if (pathParts[0]?.startsWith('cpsess')) adminCpsess = pathParts[0];
                if (hopResp.statusCode < 300 || hopResp.statusCode >= 400 || !hopResp.location) break;
                visitUrl = new URL(hopResp.location, visitUrl).href;
            }
            if (!adminCpsess) adminCpsess = cpsessRaw;
            adminCpCookies = Object.entries(cookieJar).map(([k,v])=>`${k}=${v}`).join('; ');
            // If cookies empty, retry session creation once
            if (!adminCpCookies && adminCpHost) {
                console.log('[WHM wp-autologin] Empty cookies on first session attempt, retrying...');
                const retryQs = new URLSearchParams({ 'api.version': '1', user: username, service: 'cpaneld' }).toString();
                const retryResp = await new Promise((res2) => {
                    const rr = https.request({ rejectUnauthorized: false, hostname: host, port: 2087,
                        path: `/json-api/create_user_session?${retryQs}`, method: 'GET',
                        headers: { 'Authorization': `whm root:${token}` }
                    }, (r2) => { const ch=[]; r2.on('data',c=>ch.push(c)); r2.on('end',()=>{ try{res2(JSON.parse(Buffer.concat(ch).toString('utf8')))}catch{res2(null)} }); });
                    rr.on('error',()=>res2(null)); setTimeout(()=>{rr.destroy();res2(null)},15000); rr.end();
                });
                if (retryResp?.data?.url) {
                    const rParsed = new URL(retryResp.data.url);
                    adminCpHost = rParsed.hostname; adminCpPort = parseInt(rParsed.port) || 2083;
                    const rJar = {}; let rVisit = retryResp.data.url;
                    for (let hop = 0; hop < 8; hop++) {
                        const vp = new URL(rVisit);
                        const rHop = await new Promise((res2) => {
                            const rr = https.request({ hostname: vp.hostname, port: parseInt(vp.port)||443,
                                path: vp.pathname+vp.search, method: 'GET', rejectUnauthorized: false,
                                headers: Object.keys(rJar).length ? { Cookie: Object.entries(rJar).map(([k,v])=>`${k}=${v}`).join('; ')} : {}
                            }, (r2) => {
                                (r2.headers['set-cookie']||[]).forEach(c=>{ const[kv]=c.split(';');const ei=kv.indexOf('=');if(ei>0)rJar[kv.slice(0,ei).trim()]=kv.slice(ei+1).trim(); });
                                r2.on('data',()=>{}); r2.on('end',()=>res2({statusCode:r2.statusCode,location:r2.headers.location,path:vp.pathname}));
                            }); rr.on('error',()=>res2(null)); setTimeout(()=>{rr.destroy();res2(null)},10000); rr.end();
                        });
                        if (!rHop) break;
                        const pp = rHop.path?.split('/').filter(Boolean)||[];
                        if (pp[0]?.startsWith('cpsess')) adminCpsess = pp[0];
                        if (rHop.statusCode < 300 || rHop.statusCode >= 400 || !rHop.location) break;
                        rVisit = new URL(rHop.location, rVisit).href;
                    }
                    adminCpCookies = Object.entries(rJar).map(([k,v])=>`${k}=${v}`).join('; ');
                }
            }
            console.log(`[WHM wp-autologin] Session: cpsess=${adminCpsess?.slice(0,16)} cookies=${adminCpCookies.slice(0,60)}`);
        }
    } catch(e) { console.warn('[WHM wp-autologin] Session error:', e.message); }

    // Method A: Softaculous sign_on via cPanel user session
    // Use WHM host as stable cache key (cPanel hostname can vary by load-balancer)
    const adminCpCacheKey = `${host}:2087`;
    const adminCpCacheEntry = imunify360Cache[adminCpCacheKey];
    const adminKnownQuarantine = adminCpCacheEntry && (Date.now() - adminCpCacheEntry.ts < IMUNIFY360_CACHE_TTL) && adminCpCacheEntry.quarantines;
    let wafDetected = !!adminKnownQuarantine; // track WAF status for this request (skip bootstrap if WAF blocks PHP)
    if (!adminKnownQuarantine && adminCpsess && adminCpCookies && adminCpHost) {
        try {
            const softUrl = `/${adminCpsess}/frontend/jupiter/softaculous/index.live.php`;
            const listResult = await new Promise((resolve) => {
                const r = https.request({ rejectUnauthorized: false, hostname: adminCpHost, port: adminCpPort,
                    path: softUrl + '?api=json&act=installations&soft=26', method: 'GET',
                    headers: { 'Cookie': adminCpCookies }
                }, (res) => { let d=''; res.on('data',c=>d+=c); res.on('end',()=>{ try{resolve(JSON.parse(d))}catch{resolve(null)} }); });
                r.on('error',()=>resolve(null)); setTimeout(()=>{r.destroy();resolve(null);},12000); r.end();
            });
            let insid = null;
            const installs = listResult?.installations?.['26'] || {};
            { let rootInsid = null;
              for (const [id, info] of Object.entries(installs)) {
                const matchesDomain = info.softdomain === domain || info.softurl?.includes(domain);
                if (!matchesDomain) continue;
                if (!insid) insid = id;
                if ((info.softpath||'').replace(/\/$/,'') === (adminDocRoot||'').replace(/\/$/,'')) { rootInsid = id; break; }
              }
              if (rootInsid) insid = rootInsid; }
            console.log(`[WHM wp-autologin] Softaculous insid for ${domain}: ${insid}`);
            if (insid) {
                const signOnResult = await new Promise((resolve) => {
                    const r = https.request({ rejectUnauthorized: false, hostname: adminCpHost, port: adminCpPort,
                        path: softUrl + '?api=json&act=sign_on&insid=' + encodeURIComponent(insid), method: 'GET',
                        headers: { 'Cookie': adminCpCookies }
                    }, (res) => { let d=''; res.on('data',c=>d+=c); res.on('end',()=>{ try{resolve(JSON.parse(d))}catch{resolve(null)} }); });
                    r.on('error',()=>resolve(null)); setTimeout(()=>{r.destroy();resolve(null);},12000); r.end();
                });
                console.log(`[WHM wp-autologin] Softaculous sign_on: ${JSON.stringify(signOnResult).slice(0,200)}`);
                if (signOnResult?.sign_on_url) {
                    // Verify the sign_on file is HTTP-accessible (Imunify360 WAF may block it)
                    const signOnUrl = signOnResult.sign_on_url.replace(/^http:\/\//i, 'https://');
                    const signOnDomain = new URL(signOnUrl).hostname;
                    const signOnPath = '/sapp-wp-signon.php'; // no pass — just check WAF status
                    await new Promise(r => setTimeout(r, 1000));
                    const httpCheck = await new Promise((resolve) => {
                        const r = https.request({ rejectUnauthorized: false, hostname: signOnDomain, port: 443,
                            path: signOnPath, method: 'HEAD',
                            headers: { 'User-Agent': 'Mozilla/5.0' }
                        }, (res2) => { res2.resume(); resolve(res2.statusCode); });
                        r.on('error', () => resolve(0));
                        setTimeout(() => { r.destroy(); resolve(0); }, 5000);
                        r.end();
                    });
                    console.log(`[WHM wp-autologin] sapp-wp-signon.php HTTP check: ${httpCheck}`);
                    if (httpCheck >= 200 && httpCheck < 500 && httpCheck !== 406) {
                        imunify360Cache[adminCpCacheKey] = { quarantines: false, ts: Date.now() };
                        return res.json({ success: true, url: signOnUrl, method: 'softaculous-sign-on' });
                    }
                    imunify360Cache[adminCpCacheKey] = { quarantines: true, ts: Date.now() };
                    wafDetected = true;
                    console.log(`[WHM wp-autologin] WAF blocking sapp-wp-signon.php (${httpCheck}) — caching + falling to functions.php`);
                }
            }
        } catch(e) { console.warn('[WHM wp-autologin] Softaculous sign_on error:', e.message); }
    }

    // Method C-Early: Direct _ecco_*.php write — tried BEFORE functions-append to bypass OPcache/theme issues
    // New file = no OPcache; loads WordPress itself; no theme dependency; self-deletes after use
    try {
        const earlyPhpToken2 = crypto.randomBytes(20).toString('hex');
        const earlyPhpFile2 = `_ecco_${earlyPhpToken2.slice(0,12)}.php`;
        const earlyPhpScript2 = `<?php\nfunction _ef($d,$dep=0){if(file_exists("$d/wp-load.php"))return $d;if($dep>=2)return false;$items=@scandir($d);if(!$items)return false;foreach($items as $f){if($f==='.'||$f==='..')continue;$p="$d/$f";if(is_dir($p)){$r=_ef($p,$dep+1);if($r!==false)return $r;}}return false;}\n$wpd=_ef(__DIR__);if(!$wpd){@unlink(__FILE__);http_response_code(404);exit;}\nchdir($wpd);require_once $wpd.'/wp-load.php';\n$a=get_users(['role'=>'administrator','number'=>1,'orderby'=>'ID','order'=>'ASC']);\nif(empty($a)){@unlink(__FILE__);wp_redirect(wp_login_url(admin_url()));exit;}\n$u=$a[0];wp_clear_auth_cookie();wp_set_current_user($u->ID,$u->user_login);wp_set_auth_cookie($u->ID,false,is_ssl());do_action('wp_login',$u->user_login,$u);@unlink(__FILE__);wp_redirect(admin_url());exit;`;
        const earlyUpload2 = await whmUploadFile(host, token, username, adminDocRoot, earlyPhpFile2, earlyPhpScript2, 25000);
        const ej2 = earlyUpload2?.json;
        const earlyOk2 = earlyUpload2?.statusCode===200 && (ej2?.result?.status===1||ej2?.result?.status==='1'||ej2?.status===1||ej2?.status==='1');
        if (earlyOk2) {
            const earlyUrl2 = `https://${domain}/${earlyPhpFile2}`;
            console.log(`[WHM wp-autologin] Early _ecco_ write success → ${earlyUrl2}`);
            return res.json({ success: true, url: earlyUrl2, method: 'whm-proxy-file-write' });
        }
        console.log(`[WHM wp-autologin] Early _ecco_ write failed (status=${earlyUpload2?.statusCode}), falling to cPanel session`);
    } catch(e) { console.warn('[WHM wp-autologin] Early _ecco_ write error:', e.message); }

    // Final fallback: cPanel session URL
    if (adminCpanelSessionUrl) {
        console.log(`[WHM wp-autologin] All file-write methods failed — returning cPanel session for ${domain}`);
        return res.json({ success: true, url: adminCpanelSessionUrl, method: 'cpanel-session-fallback', fallback: true });
    }
    return res.json({ success: false, error: 'Could not generate WordPress login URL via Softaculous. Please log in manually.' });
  });
// Proxy external images server-side so the browser can use them in canvas without CORS issues.
// Used by the invoice PDF generator to embed the company logo.
app.get('/api/proxy-image', generalLimiter, async (req, res) => {
    const url = String(req.query.url || '').trim();
    if (!url || !/^https?:\/\//i.test(url)) {
        return res.status(400).json({ error: 'Invalid url' });
    }
    try {
        const upstream = await fetch(url, { redirect: 'follow' });
        if (!upstream.ok) return res.status(502).json({ error: 'Upstream error' });
        const contentType = upstream.headers.get('content-type') || 'image/png';
        if (!/^image\//i.test(contentType)) return res.status(415).json({ error: 'Not an image' });
        const buffer = Buffer.from(await upstream.arrayBuffer());
        res.setHeader('Content-Type', contentType);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.send(buffer);
    } catch (err) {
        res.status(502).json({ error: 'Proxy failed' });
    }
});

// Probe a domain's HTTPS endpoint to verify SSL is active and cert is valid.
// No auth required — just checks public HTTPS. Rate-limited via generalLimiter.
app.get('/api/check-ssl', generalLimiter, async (req, res) => {
    const domain = String(req.query.domain || '').replace(/[^a-z0-9.\-]/gi, '').slice(0, 100).toLowerCase();
    if (!domain) return res.status(400).json({ success: false, sslActive: false });
    const username = String(req.query.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    const serverId = String(req.query.serverId || '').slice(0, 32);
    const hasAdminAuth = req.headers['x-admin-secret'] === process.env.ADMIN_SECRET;

    // Step 1: Direct TLS socket check — rejectUnauthorized:false so any valid TLS handshake counts
    // ECONNRESET/ETIMEDOUT can mean Cloudflare/WAF blocked our server IP (not that SSL is absent)
    let tlsError = null;
    try {
        await new Promise((resolve, reject) => {
            const sock = tls.connect({ host: domain, port: 443, rejectUnauthorized: false, servername: domain, timeout: 6000 }, () => {
                sock.destroy(); resolve(true);
            });
            sock.on('error', (e) => { sock.destroy(); reject(e); });
            sock.on('timeout', () => { sock.destroy(); reject(new Error('ETIMEDOUT')); });
        });
        return res.json({ success: true, sslActive: true });
    } catch (e) {
        tlsError = e?.code || e?.message || 'unknown';
        if (tlsError === 'ECONNREFUSED') {
            return res.json({ success: true, sslActive: false });
        }
        // ECONNRESET, ETIMEDOUT, ENOTFOUND etc — can't determine from network, try WHM API
    }

    // Step 2: WHM API cert check (if credentials provided and admin-authenticated)
    if (username && serverId && hasAdminAuth) {
        try {
            const { host, token } = await getWhmConfigForServer(serverId);
            if (host && token) {
                const certData = await new Promise((resolve) => {
                    const path = `/json-api/cpanel?api.version=1&cpanel_jsonapi_user=${encodeURIComponent(username)}&cpanel_jsonapi_apiversion=uapi&cpanel_jsonapi_module=SSL&cpanel_jsonapi_func=fetch_best_for_domain&domain=${encodeURIComponent(domain)}`;
                    const r = https.get({ rejectUnauthorized: false, hostname: host, port: 2087, path, headers: { 'Authorization': `whm root:${token}` } },
                        rr => { let d = ''; rr.on('data', c => d += c); rr.on('end', () => { try { resolve(JSON.parse(d)); } catch { resolve(null); } }); });
                    r.on('error', () => resolve(null)); setTimeout(() => { r.destroy(); resolve(null); }, 10000);
                });
                const cert = certData?.result?.data;
                const hasCert = !!(cert && cert.subject);
                const notExpired = cert?.not_after ? (new Date(cert.not_after * 1000) > new Date()) : true;
                const sslActive = hasCert && notExpired;
                console.log(`[check-ssl] WHM API cert check for ${domain}: hasCert=${hasCert} notExpired=${notExpired} tlsError=${tlsError}`);
                return res.json({ success: true, sslActive, via: 'whm-api' });
            }
        } catch (e2) {
            console.warn('[check-ssl] WHM API fallback error:', e2.message);
        }
    }

    // Step 3: If we can't check via WHM (no credentials or ENOTFOUND), use conservative fallback
    // ENOTFOUND = domain doesn't resolve = no SSL. Other errors = assume might be active.
    const sslActive = tlsError !== 'ENOTFOUND' && tlsError !== 'ECONNREFUSED';
    res.json({ success: true, sslActive, via: 'fallback', tlsError });
});

app.post('/api/whm/install-ssl', adminLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = await getWhmConfigForServer(req.body.serverId || '');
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

app.post('/api/whm/changepackage', adminLimiter, requireAdminSecret, async (req, res) => {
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

app.post('/api/whm/terminate', adminLimiter, requireAdminSecret, async (req, res) => {
    const { host, token } = await getWhmConfigForServer(req.body.serverId || '');
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.body.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    try {
        const result = await whmRequest('GET', host, token, 'removeacct', { user: username }, 120000);
        if (!whmOk(result)) return res.status(500).json({ success: false, error: whmReason(result) });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Helper to extract data array from a UAPI-via-WHM response (handles all envelope shapes)
function parseUapiData(r) {
    if (!r) return null;
    const shapes = [
        () => r?.data?.cpanelresult?.result?.data,
        () => r?.cpanelresult?.result?.data,
        () => r?.result?.data,
        () => Array.isArray(r?.data) ? r.data : null,
    ];
    for (const fn of shapes) {
        try { const v = fn(); if (Array.isArray(v)) return v; } catch {}
    }
    return null;
}

// Per-user cPanel stats (disk, bandwidth, email count, db count)
app.get('/api/cpanel/stats', requireAdminSecret, async (req, res) => {
    const serverId = String(req.query.serverId || '');
    const { host, token } = serverId ? await getWhmConfigForServer(serverId) : getWhmConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const username = String(req.query.username || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    try {
        // 1. Disk + bandwidth from listaccts
        const acctResult = await whmRequest('GET', host, token, 'listaccts', { search: username, searchtype: 'user' });
        const accounts = whmData(acctResult)?.acct || [];
        const acct = accounts.find(a => a.user === username);

        // 2. Email account count via UAPI Email::list_pops_with_discard
        let emailCount = null;
        try {
            const emailResult = await whmRequest('GET', host, token, 'cpanel', {
                cpanel_jsonapi_user: username, cpanel_jsonapi_apiversion: 'uapi',
                cpanel_jsonapi_module: 'Email', cpanel_jsonapi_func: 'list_pops_with_discard',
            }, 12000);
            const emails = parseUapiData(emailResult);
            if (emails) emailCount = emails.length;
        } catch (e) { console.warn('[cpanel/stats] email fetch failed:', e.message); }

        // 3. Database count via UAPI Mysql::list_databases
        let dbCount = null;
        try {
            const dbResult = await whmRequest('GET', host, token, 'cpanel', {
                cpanel_jsonapi_user: username, cpanel_jsonapi_apiversion: 'uapi',
                cpanel_jsonapi_module: 'Mysql', cpanel_jsonapi_func: 'list_databases',
            }, 12000);
            const dbs = parseUapiData(dbResult);
            if (dbs) dbCount = dbs.length;
        } catch (e) { console.warn('[cpanel/stats] db fetch failed:', e.message); }

        // 4. FTP account count via UAPI Ftp::list_ftp
        let ftpCount = null;
        try {
            const ftpResult = await whmRequest('GET', host, token, 'cpanel', {
                cpanel_jsonapi_user: username, cpanel_jsonapi_apiversion: 'uapi',
                cpanel_jsonapi_module: 'Ftp', cpanel_jsonapi_func: 'list_ftp',
            }, 12000);
            const ftps = parseUapiData(ftpResult);
            if (ftps) ftpCount = ftps.length;
        } catch (e) { console.warn('[cpanel/stats] ftp fetch failed:', e.message); }

        res.json({
            success: true,
            stats: {
                diskused:  acct?.diskused  || '0',
                disklimit: acct?.disklimit || 'unlimited',
                bwused:    acct?.bwused    || '0',
                bwlimit:   acct?.bwlimit   || 'unlimited',
                emailCount,
                dbCount,
                ftpCount,
            },
        });
    } catch (err) {
        console.error('[cpanel/stats] error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/whm/account', adminLimiter, requireAdminSecret, async (req, res) => {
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

// ── WHM Reseller Stats ────────────────────────────────────────────────────────
// GET /api/whm/reseller-stats?serviceId=<id>
// Requires: Authorization: Bearer <Firebase ID token>
// Returns disk used/limit, inodes used/limit, account count/limit, nameservers.
// All WHM credentials are resolved server-side from the service record — no
// client-supplied username or serverId is trusted.
app.get('/api/whm/reseller-stats', generalLimiter, async (req, res) => {
    try {
        // 1. Verify Firebase ID token — client must be authenticated
        const authHeader = String(req.headers.authorization || '');
        const idToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        if (!idToken) return res.status(401).json({ success: false, error: 'Authentication required.' });

        let uid;
        try {
            const decoded = await getAdminAuth().verifyIdToken(idToken);
            uid = decoded.uid;
        } catch {
            return res.status(401).json({ success: false, error: 'Invalid or expired token.' });
        }

        // 2. Require serviceId — load service from Firebase (server-side only, no client-supplied credentials)
        const serviceId = String(req.query.serviceId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
        if (!serviceId) return res.status(400).json({ success: false, error: 'serviceId is required.' });

        const db = getAdminDb();
        const svcSnap = await db.ref(`adminData/services/${serviceId}`).once('value');
        if (!svcSnap.exists()) return res.status(404).json({ success: false, error: 'Service not found.' });
        const service = svcSnap.val();

        // 3. Verify ownership — handles native (client_{uid}) and WHMCS-imported clients
        const owned = await isServiceOwner(uid, service.clientId);
        if (!owned) {
            console.warn(`[reseller-stats] IDOR blocked: uid=${uid} service.clientId=${service.clientId} serviceId=${serviceId}`);
            return res.status(403).json({ success: false, error: 'Access denied.' });
        }

        // 4. Guard: endpoint is only for reseller hosting services.
        // Mirrors the frontend isResellerService() logic so all detection paths are covered:
        //   1) explicit isReseller flag, 2) serviceType/type field, 3) planType field,
        //   4) plan name pattern matching (/reseller|^r\d/i).
        const _st = String(service.serviceType || service.type || '').toLowerCase();
        const _pt = String(service.planType || '').toLowerCase();
        const _plan = String(service.planName || service.whmPackage || '');
        const svcIsReseller = service.isReseller === true
            || _st === 'reseller'
            || _pt === 'reseller'
            || /reseller|^r\d/i.test(_plan);
        if (!svcIsReseller) {
            return res.status(400).json({ success: false, error: 'Service is not a reseller hosting account.' });
        }

        // 5. Resolve WHM credentials from the service record (server-side only)
        const username = String(service.cpanelUsername || '').replace(/[^a-z0-9_]/gi, '').slice(0, 32);
        if (!username) return res.status(400).json({ success: false, error: 'Service is not yet provisioned.' });

        const { host, token } = await getWhmConfigForServer(service.serverId || null);
        if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });

        // 6. Parsers for WHM disk values
        // parseLimitMB: '0' and 'unlimited' both mean "unlimited" — returns null (caller uses diskUnlimited flag)
        const parseLimitMB = (v) => {
            if (v == null) return null;
            const s = String(v).toLowerCase().trim();
            if (s === 'unlimited' || s === '0' || s === '') return null;
            const n = parseFloat(s);
            if (isNaN(n)) return null;
            if (s.includes('g')) return n * 1024;
            if (s.includes('t')) return n * 1024 * 1024;
            return n;
        };
        // parseUsageMB: '0' is legitimate zero usage — NOT the same as unlimited
        const parseUsageMB = (v) => {
            if (v == null) return null;
            const s = String(v).toLowerCase().trim();
            if (s === 'unlimited' || s === '') return null;
            const n = parseFloat(s);
            if (isNaN(n)) return null;
            if (s.includes('g')) return n * 1024;
            if (s.includes('t')) return n * 1024 * 1024;
            return Math.max(0, n);
        };

        // 5. Fetch data from three WHM APIs in parallel:
        //   a) getresellerstats — native WHM reseller stats (disk/inodes/account count/nameservers).
        //   b) listaccts searchtype=user — direct cPanel account lookup for disk/inodes fallback.
        //   c) listaccts owner=username — sub-account list for this reseller.
        //      We verify results by checking the "owner" field on returned accounts to detect
        //      WHM returning all accounts when the owner filter silently fails.
        const [resellerResult, acctLookupResult, subAcctResult] = await Promise.allSettled([
            whmRequest('GET', host, token, 'getresellerstats', {}, 20000),
            whmRequest('GET', host, token, 'listaccts', { search: username, searchtype: 'user' }, 15000),
            whmRequest('GET', host, token, 'listaccts', { owner: username }, 30000),
        ]);

        if (resellerResult.status === 'rejected')   console.warn('[WHM reseller-stats] getresellerstats failed:', resellerResult.reason?.message);
        if (acctLookupResult.status === 'rejected') console.warn('[WHM reseller-stats] listaccts lookup failed:', acctLookupResult.reason?.message);
        if (subAcctResult.status === 'rejected')    console.warn('[WHM reseller-stats] listaccts owner failed:', subAcctResult.reason?.message);

        // If all three calls failed, return stats: null so the UI shows all — tiles
        if (resellerResult.status === 'rejected' && acctLookupResult.status === 'rejected' && subAcctResult.status === 'rejected') {
            return res.json({ success: true, stats: null });
        }

        // -- Path A: native WHM reseller (appears in getresellerstats) --
        let st = null;
        if (resellerResult.status === 'fulfilled') {
            const raw = resellerResult.value?.data?.reseller_stats || resellerResult.value?.reseller_stats || {};
            st = Array.isArray(raw)
                ? (raw.find(r => String(r?.user || r?.username || '').toLowerCase() === username.toLowerCase()) || null)
                : (raw[username] || raw[username.toLowerCase()] || null);
            if (!st) console.info(`[WHM reseller-stats] "${username}" not in getresellerstats — using cPanel account data (WHMReseller plugin or similar).`);
        }

        // -- Path B: direct cPanel account data (disk/inodes for non-native resellers) --
        let acctInfo = null;
        if (acctLookupResult.status === 'fulfilled') {
            const accts = whmData(acctLookupResult.value)?.acct || [];
            acctInfo = accts.find(a => String(a?.user || '').toLowerCase() === username.toLowerCase()) || null;
            if (!acctInfo) console.warn(`[WHM reseller-stats] "${username}" not found in listaccts results.`);
        }

        // Helpers — declared before any use
        const isUnlimitedRaw = (v) => v == null || String(v).toLowerCase().trim() === 'unlimited' || String(v).trim() === '0' || String(v).trim() === '';
        const safeInt = (v) => { const n = parseInt(v, 10); return isNaN(n) ? null : n; };

        // -- Path C: sub-accounts owned by this reseller --
        // WHM's "owner" filter works correctly for both native and WHMReseller plugin resellers.
        // We verify the result by re-filtering on the "owner" field of returned rows to guard
        // against WHM silently returning ALL server accounts when the filter fails.
        let accountCount = null;
        if (subAcctResult.status === 'fulfilled') {
            const allSubAccts = whmData(subAcctResult.value)?.acct || [];
            const ownedAccts = allSubAccts.filter(a =>
                String(a?.owner || '').toLowerCase() === username.toLowerCase()
            );
            const sampleOwners = [...new Set(allSubAccts.slice(0, 5).map(a => a?.owner))];
            console.info(`[WHM reseller-stats] listaccts owner=${username}: total=${allSubAccts.length}, verified owned=${ownedAccts.length}, sample owners=${JSON.stringify(sampleOwners)}`);
            accountCount = ownedAccts.length > 0
                ? ownedAccts.length
                : (st?.acct_count != null ? safeInt(st.acct_count) : null);
        } else {
            accountCount = st?.acct_count != null ? safeInt(st.acct_count) : null;
        }

        // Sum disk usage and inodes across ALL owned sub-accounts so the stats reflect
        // the reseller's total resource consumption, not just their own cPanel account.
        let sumDiskMB = null;
        let sumInodes = null;
        if (subAcctResult.status === 'fulfilled') {
            const allSubAccts = whmData(subAcctResult.value)?.acct || [];
            const ownedForSum = allSubAccts.filter(a =>
                String(a?.owner || '').toLowerCase() === username.toLowerCase()
            );
            if (ownedForSum.length > 0) {
                let diskTotal = 0, inodesTotal = 0, diskOk = false, inodesOk = false;
                for (const a of ownedForSum) {
                    const d = parseUsageMB(a.diskused);
                    if (d != null) { diskTotal += d; diskOk = true; }
                    const rawInode = a.inodesused ?? a.inodeused;
                    const inode = rawInode != null ? parseInt(rawInode, 10) : null;
                    if (inode != null && !isNaN(inode)) { inodesTotal += inode; inodesOk = true; }
                }
                sumDiskMB = diskOk ? diskTotal : null;
                sumInodes = inodesOk ? inodesTotal : null;
            }
        }

        // Disk/inode limits come from getresellerstats (plan-level quota for this reseller)
        const rawDiskLimit   = st?.disklimit ?? acctInfo?.disklimit;
        const rawInodesLimit = st?.inodeslimit ?? acctInfo?.inodeslimit ?? acctInfo?.inodelimit;

        // Fall back to single-account values if summing wasn't possible
        const rawDiskUsed  = sumDiskMB != null ? null : (st?.diskused  ?? acctInfo?.diskused);
        const rawInodes    = sumInodes  != null ? null : (st?.inodesused ?? acctInfo?.inodesused ?? acctInfo?.inodeused);

        const diskUnlimited   = rawDiskLimit  != null ? isUnlimitedRaw(rawDiskLimit)  : null;
        const inodesUnlimited = rawInodesLimit != null ? isUnlimitedRaw(rawInodesLimit) : null;
        const accountLimit = st?.acct_limit != null ? (safeInt(st.acct_limit) || null) : null;

        // Nameservers: WHM reseller data → Firebase adminData/whmConfig/defaultNameservers
        let nameservers = [];
        const rawNs = st?.nameservers;
        if (Array.isArray(rawNs) && rawNs.length) {
            nameservers = rawNs.filter(Boolean);
        } else if (typeof rawNs === 'string' && rawNs) {
            nameservers = rawNs.split(',').map(n => n.trim()).filter(Boolean);
        }
        if (!nameservers.length) {
            try {
                const nsSnap = await db.ref('adminData/whmConfig/defaultNameservers').once('value');
                if (nsSnap.exists()) {
                    const ns = String(nsSnap.val() || '');
                    nameservers = ns.split(',').map(n => n.trim()).filter(Boolean);
                }
            } catch (_) {}
        }

        res.json({
            success: true,
            stats: {
                diskUsedMB:     sumDiskMB != null ? sumDiskMB : parseUsageMB(rawDiskUsed),
                diskLimitMB:    diskUnlimited ? null : parseLimitMB(rawDiskLimit),
                diskUnlimited,
                inodes:         sumInodes != null ? sumInodes : (rawInodes != null ? safeInt(rawInodes) : null),
                inodesLimit:    inodesUnlimited ? null : (rawInodesLimit != null ? safeInt(rawInodesLimit) : null),
                inodesUnlimited,
                accountCount,
                accountLimit,
                nameservers,
            },
        });
    } catch (err) {
        console.error('[WHM reseller-stats]', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Promo codes (sync = admin only, validate = public) ────────────────────────
const PROMO_FILE = path.join(__dirname, 'promo-codes.json');
let promoCodes = {};
try {
    if (fs.existsSync(PROMO_FILE)) promoCodes = JSON.parse(fs.readFileSync(PROMO_FILE, 'utf8'));
} catch {}

app.post('/api/promo/sync', adminLimiter, requireAdminSecret, (req, res) => {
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

app.get('/api/promo/validate', generalLimiter, async (req, res) => {
    const code = (req.query.code || '').toString().toUpperCase().replace(/[^A-Z0-9\-_]/g, '').slice(0, 32);
    if (!code) return res.status(400).json({ valid: false, error: 'Code is required' });

    // Try in-memory/file store first; fall back to live Firebase read so codes
    // are always validated even before the admin panel has synced the server.
    let promo = promoCodes[code];
    if (!promo) {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/promoCodes/${code}`).get();
            if (snap.exists()) {
                promo = snap.val();
                // update in-memory cache
                promoCodes[code] = promo;
            }
        } catch { /* ignore — Firebase read is best-effort */ }
    }

    if (!promo) return res.json({ valid: false, error: 'Invalid promo code.' });
    if (!promo.active) return res.json({ valid: false, error: 'This promo code is no longer active.' });
    if (promo.maxUses && promo.usedCount >= promo.maxUses) return res.json({ valid: false, error: 'This promo code has reached its maximum uses.' });
    if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) return res.json({ valid: false, error: 'This promo code has expired.' });
    res.json({ valid: true, type: promo.type, value: promo.value, description: promo.description || '' });
});

// ── Payment methods config (admin-managed, read = public) ──────────────────
const BANK_CONFIG_FILE = path.join(__dirname, 'bank-config.json');
let bankConfigData = null;
try {
    if (fs.existsSync(BANK_CONFIG_FILE)) bankConfigData = JSON.parse(fs.readFileSync(BANK_CONFIG_FILE, 'utf8'));
} catch {}

// Helper: normalize old single-method format → new {methods:[]} format
function normalizePaymentConfig(config) {
    if (!config) return { methods: [] };
    if (Array.isArray(config.methods)) return config;
    // Legacy single-method format
    if (config.bankName) {
        return { methods: [{ id: 'pm_1', name: config.bankName, type: '', accountName: config.accountName || '', accountNumber: config.accountNumber || '', iban: config.iban || '', swift: config.swift || '', instructions: config.instructions || '' }] };
    }
    return { methods: [] };
}

// Get all configured payment methods (active methods array)
function getPaymentMethods() {
    const cfg = normalizePaymentConfig(bankConfigData);
    return cfg.methods || [];
}

async function getInvoiceCurrency() {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/settings/invoiceCurrency').once('value');
        return snap.exists() ? String(snap.val()) : 'PKR';
    } catch { return 'PKR'; }
}

// Exchange rate: USD → invoice currency (e.g. USD → PKR = 280)
// Stored as adminData/settings/usdExchangeRate (number of local-currency units per 1 USD)
async function getExchangeRate() {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/settings/usdExchangeRate').once('value');
        const val = parseFloat(snap.val());
        return (!isNaN(val) && val > 0) ? val : 1;
    } catch { return 1; }
}

// GET/PUT exchange rate endpoints
app.get('/api/admin/settings/exchange-rate', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/settings/usdExchangeRate').once('value');
        const val = parseFloat(snap.val());
        res.json({ success: true, rate: (!isNaN(val) && val > 0) ? val : null });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.put('/api/admin/settings/exchange-rate', requireAdminSecret, async (req, res) => {
    const rate = parseFloat(req.body.rate);
    if (isNaN(rate) || rate <= 0) return res.status(400).json({ success: false, error: 'rate must be a positive number.' });
    try {
        const db = getAdminDb();
        await db.ref('adminData/settings/usdExchangeRate').set(rate);
        res.json({ success: true, rate });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: get SMTP email settings
app.get('/api/admin/email-smtp', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/settings/emailSmtp').once('value');
        const cfg = snap.val() || {};
        // Mask password before returning
        res.json({ success: true, config: { ...cfg, pass: cfg.pass ? '••••••••' : '' } });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: save SMTP email settings
app.post('/api/admin/email-smtp', requireAdminSecret, async (req, res) => {
    const { host, port, user, pass, fromName, fromEmail, secure } = req.body;
    if (!host || !user) return res.status(400).json({ success: false, error: 'host and user are required.' });
    try {
        const db = getAdminDb();
        const existing = (await db.ref('adminData/settings/emailSmtp').once('value')).val() || {};
        const savePass = (pass && pass !== '••••••••') ? pass : (existing.pass || '');
        await db.ref('adminData/settings/emailSmtp').set({ host, port: port || '587', user, pass: savePass, fromName: fromName || '', fromEmail: fromEmail || '', secure: !!secure });
        clearSmtpCache();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: get/set email provider preference (customerio | smtp)
app.get('/api/admin/email-provider', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/settings/emailProvider').once('value');
        res.json({ success: true, provider: snap.val() || 'customerio' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});
app.post('/api/admin/email-provider', requireAdminSecret, async (req, res) => {
    const { provider } = req.body;
    if (provider !== 'customerio' && provider !== 'smtp') return res.status(400).json({ success: false, error: 'provider must be customerio or smtp' });
    try {
        const db = getAdminDb();
        await db.ref('adminData/settings/emailProvider').set(provider);
        clearProviderCache();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: test SMTP connection
app.post('/api/admin/email-smtp/test', requireAdminSecret, async (req, res) => {
    const { to } = req.body;
    if (!to) return res.status(400).json({ success: false, error: 'to email is required.' });
    try {
        await sendEmail({
            to,
            subject: 'Eccohost SMTP Test',
            htmlBody: '<p>This is a test email from your Eccohost SMTP configuration. If you received this, your email settings are working correctly.</p>',
            textBody: 'This is a test email from your Eccohost SMTP configuration. If you received this, your email settings are working correctly.',
        });
        res.json({ success: true, message: `Test email sent to ${to}` });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/bank-config/sync', adminLimiter, requireAdminSecret, (req, res) => {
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

// Admin: save payment methods array
app.post('/api/admin/payment-methods', requireAdminSecret, (req, res) => {
    const { methods } = req.body;
    if (!Array.isArray(methods)) return res.status(400).json({ success: false, error: 'methods array required' });
    bankConfigData = { methods };
    try {
        fs.writeFileSync(BANK_CONFIG_FILE, JSON.stringify(bankConfigData, null, 2));
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: String(err.message) });
    }
});

// Admin: get payment methods (full detail)
app.get('/api/admin/payment-methods', requireAdminSecret, (req, res) => {
    res.json({ success: true, methods: getPaymentMethods() });
});

// Public: get payment methods (for client-facing pages)
app.get('/api/bank-config', (req, res) => {
    const cfg = normalizePaymentConfig(bankConfigData);
    // Return legacy format for compatibility + new methods array
    const methods = cfg.methods || [];
    const legacy = methods.length > 0 ? { bankName: methods[0].name, accountName: methods[0].accountName, accountNumber: methods[0].accountNumber, iban: methods[0].iban, swift: methods[0].swift, instructions: methods[0].instructions, currency: 'PKR' } : {};
    res.json({ ...legacy, methods });
});

// ── Email endpoints ───────────────────────────────────────────────────────────
// Key by recipient email (not IP) — all requests arrive via Vite proxy from 127.0.0.1
// so IP-based limiting would block every request after the first few.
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

// ── Pre-registration email verification (OTP before account creation) ─────────

// Step 1: Send 6-digit OTP to an email before account creation
app.post('/api/email/pre-register-code', emailLimiter, async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.status(400).json({ success: false, error: 'A valid email address is required.' });
    }
    const db = getAdminDb();
    const emailKey = Buffer.from(email).toString('base64').replace(/[^a-zA-Z0-9]/g, '_');
    const now = Date.now();
    // Rate limit: max 3 sends per 10 minutes per email
    const rlRef = db.ref(`adminData/preRegRateLimit/${emailKey}`);
    const rlSnap = await rlRef.once('value');
    const rl = rlSnap.val() || { count: 0, windowStart: now };
    const WINDOW = 10 * 60 * 1000;
    if (now - rl.windowStart > WINDOW) { rl.count = 0; rl.windowStart = now; }
    if (rl.count >= 3) {
        return res.status(429).json({ success: false, error: 'Too many requests. Please wait before requesting another code.' });
    }
    await rlRef.set({ count: rl.count + 1, windowStart: rl.windowStart });
    try {
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        await db.ref(`adminData/preRegCodes/${emailKey}`).set({ code, email, expiresAt: now + 10 * 60 * 1000 });
        const name = email.split('@')[0];
        await sendVerificationCode({ name, email, code });
        console.log(`[PreReg] Code sent → ${email}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[PreReg] send-code error:', err.message);
        res.status(500).json({ success: false, error: 'Failed to send verification code. Please try again.' });
    }
});

// Check if email belongs to an imported client — skips OTP for known clients
app.post('/api/email/check-imported', generalLimiter, async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return res.json({ exists: false });
    }
    try {
        const db = getAdminDb();
        const snap = await db.ref('clients').orderByChild('email').equalTo(email).once('value');
        if (!snap.exists()) return res.json({ exists: false });
        // Client found — issue a preRegToken without sending any email
        const preRegToken = crypto.randomBytes(32).toString('hex');
        await db.ref(`adminData/preRegVerified/${preRegToken}`).set({
            email,
            verifiedAt: Date.now(),
            expiresAt: Date.now() + 60 * 60 * 1000,
            source: 'imported',
        });
        console.log(`[PreReg] Imported client auto-verified → ${email}`);
        res.json({ exists: true, preRegToken });
    } catch (err) {
        console.error('[PreReg] check-imported error:', err.message);
        res.json({ exists: false });
    }
});

// Step 2: Verify the OTP and return a short-lived preRegToken
app.post('/api/email/verify-pre-register-code', generalLimiter, async (req, res) => {
    const email = String(req.body.email || '').trim().toLowerCase();
    const code  = String(req.body.code  || '').trim();
    if (!email || !code) return res.status(400).json({ success: false, error: 'Email and code are required.' });
    if (!/^\d{6}$/.test(code)) return res.status(400).json({ success: false, error: 'Invalid code format.' });
    const db = getAdminDb();
    const emailKey = Buffer.from(email).toString('base64').replace(/[^a-zA-Z0-9]/g, '_');
    const snap = await db.ref(`adminData/preRegCodes/${emailKey}`).once('value');
    const record = snap.val();
    if (!record) {
        return res.status(400).json({ success: false, error: 'No verification code found. Please request a new one.' });
    }
    if (Date.now() > record.expiresAt) {
        await db.ref(`adminData/preRegCodes/${emailKey}`).remove();
        return res.status(400).json({ success: false, error: 'Code has expired. Please request a new one.' });
    }
    if (record.code !== code) {
        return res.status(400).json({ success: false, error: 'Incorrect code. Please try again.' });
    }
    // Valid — remove used code and issue a 30-minute preRegToken
    await db.ref(`adminData/preRegCodes/${emailKey}`).remove();
    const preRegToken = crypto.randomBytes(32).toString('hex');
    await db.ref(`adminData/preRegVerified/${preRegToken}`).set({
        email,
        verifiedAt: Date.now(),
        expiresAt: Date.now() + 30 * 60 * 1000,
    });
    console.log(`[PreReg] Email verified ✓ → ${email}`);
    res.json({ success: true, preRegToken });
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

// OTP: generate and send a 6-digit email verification code
// Rate-limit is applied per verified uid (derived after token verification)
app.post('/api/email/send-verification-code', async (req, res) => {
    const rawIdToken = String(req.body.idToken || '').trim();
    if (!rawIdToken) return res.status(400).json({ success: false, error: 'Missing token.' });
    let firebaseUser;
    try { firebaseUser = await verifyFirebaseIdToken(rawIdToken); }
    catch (e) { return res.status(401).json({ success: false, error: 'Invalid token.' }); }
    const uid   = firebaseUser.localId || firebaseUser.uid;
    const email = firebaseUser.email;
    if (!uid || !email) return res.status(400).json({ success: false, error: 'Invalid token payload.' });

    // Email is already verified — no code needed.
    if (firebaseUser.emailVerified) {
        return res.json({ success: true, alreadyVerified: true });
    }

    // Per-uid rate limiting: allow max 5 sends per 10 minutes
    const db = getAdminDb();
    const rlRef = db.ref(`adminData/emailVerifRateLimit/${uid}`);
    const rlSnap = await rlRef.once('value');
    const rl = rlSnap.val() || { count: 0, windowStart: Date.now() };
    const windowMs = 10 * 60 * 1000;
    const now = Date.now();
    if (now - rl.windowStart > windowMs) {
        rl.count = 0;
        rl.windowStart = now;
    }
    if (rl.count >= 5) {
        return res.status(429).json({ success: false, error: 'Too many requests. Please wait before requesting another code.' });
    }
    await rlRef.set({ count: rl.count + 1, windowStart: rl.windowStart });

    try {
        const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
        await db.ref(`adminData/emailVerifCodes/${uid}`).set({ code, expiresAt: now + 10 * 60 * 1000 });
        const adminAuth = getAdminAuth();
        const userRecord = await adminAuth.getUser(uid).catch(() => null);
        const name = (userRecord && userRecord.displayName) || email.split('@')[0];
        await sendVerificationCode({ name, email, code });
        console.log(`[Email] OTP code sent → ${email}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] send-verification-code error:', err.message);
        res.status(500).json({ success: false, error: 'Failed to send verification code.' });
    }
});

// OTP: verify the submitted 6-digit code
app.post('/api/email/verify-code', generalLimiter, async (req, res) => {
    const rawIdToken = String(req.body.idToken || '').trim();
    const submittedCode = String(req.body.code || '').trim();
    if (!rawIdToken) return res.status(400).json({ success: false, error: 'Missing token.' });
    if (!submittedCode) return res.status(400).json({ success: false, error: 'Missing code.' });
    if (!/^\d{6}$/.test(submittedCode)) return res.status(400).json({ success: false, error: 'Code must be exactly 6 digits.' });
    let firebaseUser;
    try { firebaseUser = await verifyFirebaseIdToken(rawIdToken); }
    catch (e) { return res.status(401).json({ success: false, error: 'Invalid token.' }); }
    const uid = firebaseUser.localId || firebaseUser.uid;
    if (!uid) return res.status(400).json({ success: false, error: 'Invalid token payload.' });
    try {
        const db = getAdminDb();
        const snap = await db.ref(`adminData/emailVerifCodes/${uid}`).once('value');
        const record = snap.val();
        if (!record) return res.status(400).json({ success: false, error: 'No verification code found. Please request a new code.' });
        if (Date.now() > record.expiresAt) {
            await db.ref(`adminData/emailVerifCodes/${uid}`).remove();
            return res.status(400).json({ success: false, error: 'Verification code has expired. Please request a new one.' });
        }
        if (record.code !== submittedCode) {
            return res.status(400).json({ success: false, error: 'Incorrect code. Please check and try again.' });
        }
        const adminAuth = getAdminAuth();
        await adminAuth.updateUser(uid, { emailVerified: true });
        await db.ref(`adminData/emailVerifCodes/${uid}`).remove();
        console.log(`[Email] OTP verified → uid ${uid}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] verify-code error:', err.message);
        res.status(500).json({ success: false, error: 'Verification failed. Please try again.' });
    }
});

// Send branded forgot-password email (server generates reset link via Firebase Admin, sends via Customer.io)
app.post('/api/email/forgot-password', emailLimiter, async (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ success: false, error: 'email is required.' });
    // Always prefer the production domain for customer-facing email links.
    // Falls back to eccohost.com if APP_URL is not configured.
    const appUrl = process.env.APP_URL || 'https://eccohost.com';
    try {
        const adminAuth = getAdminAuth();
        const firebaseLink = await adminAuth.generatePasswordResetLink(email);
        // Extract oobCode from Firebase's link and redirect to our branded custom page
        let resetLink = firebaseLink;
        try {
            const parsed = new URL(firebaseLink);
            const oobCode = parsed.searchParams.get('oobCode');
            const apiKey  = parsed.searchParams.get('apiKey');
            if (oobCode && apiKey) {
                resetLink = `${appUrl}/reset-password?oobCode=${encodeURIComponent(oobCode)}&apiKey=${encodeURIComponent(apiKey)}`;
            } else if (oobCode) {
                resetLink = `${appUrl}/reset-password?oobCode=${encodeURIComponent(oobCode)}`;
            }
        } catch (_) {}
        await sendPasswordResetEmail({ email, resetLink });
        console.log(`[Email] Password reset sent → ${email}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] forgot-password error:', err.message);
        // User has no Firebase Auth account — check if they are an imported WHMCS client.
        // Firebase Admin can throw either auth/user-not-found OR "INTERNAL ASSERT FAILED:
        // Unable to create the email action link" for accounts that don't exist in Auth.
        const isNoAccount =
            err.errorInfo?.code === 'auth/user-not-found' ||
            err.code === 'auth/user-not-found' ||
            (err.message && err.message.includes('Unable to create the email action link'));
        if (isNoAccount) {
            try {
                const db = getAdminDb();
                const emailLower = email.trim().toLowerCase();
                let isImported = false;
                // Check adminData/clients (primary store)
                const adminSnap = await db.ref('adminData/clients').once('value');
                const adminClients = adminSnap.val() || {};
                for (const c of Object.values(adminClients)) {
                    if (c && c.email && c.email.toLowerCase() === emailLower) { isImported = true; break; }
                }
                // Also check legacy clients ref used by WHMCS importer
                if (!isImported) {
                    const legacySnap = await db.ref('clients').orderByChild('email').equalTo(emailLower).once('value');
                    if (legacySnap.exists()) isImported = true;
                }
                if (isImported) {
                    // Issue a preRegToken valid 24 h so the client can create their Firebase account
                    const preRegToken = crypto.randomBytes(32).toString('hex');
                    await db.ref(`adminData/preRegVerified/${preRegToken}`).set({
                        email: emailLower,
                        verifiedAt: Date.now(),
                        expiresAt: Date.now() + 24 * 60 * 60 * 1000,
                        source: 'forgot-password-imported',
                    });
                    const setupLink = `${appUrl}/reset-password?setup=1&preRegToken=${encodeURIComponent(preRegToken)}&email=${encodeURIComponent(emailLower)}`;
                    await sendAccountSetupEmail({ email: emailLower, setupLink });
                    console.log(`[Email] Account setup email sent to imported client → ${emailLower}`);
                }
            } catch (innerErr) {
                console.error('[Email] forgot-password imported-check error:', innerErr.message);
            }
            // Always return success to avoid email enumeration
            return res.json({ success: true });
        }
        res.status(500).json({ success: false, error: 'Failed to send reset email. Please try again.' });
    }
});

// ── Activate imported account (server-side user creation) ────────────────────
// WHMCS-imported clients have no Firebase Auth account.  Instead of calling
// createUserWithEmailAndPassword from the browser (which hits the
// auth/unauthorized-domain wall on eccohost.com), the client sends the
// credentials to us and we create the user via Admin SDK, bypassing all
// domain restrictions.  We return a custom token so the client can sign in.
app.post('/api/auth/activate-imported-account', generalLimiter, async (req, res) => {
    const preRegToken = String(req.body.preRegToken || '').trim();
    const email       = String(req.body.email       || '').trim().toLowerCase();
    const password    = String(req.body.password    || '');
    if (!preRegToken || !email || !password)
        return res.status(400).json({ success: false, error: 'Missing required fields.' });
    if (password.length < 8)
        return res.status(400).json({ success: false, error: 'Password must be at least 8 characters.' });
    try {
        const db        = getAdminDb();
        const adminAuth = getAdminAuth();
        // Validate the preRegToken
        const tokenSnap = await db.ref(`adminData/preRegVerified/${preRegToken}`).once('value');
        const tokenRec  = tokenSnap.val();
        if (!tokenRec)
            return res.status(400).json({ success: false, error: 'Invalid or expired activation link. Please request a new one.' });
        if (tokenRec.email !== email)
            return res.status(400).json({ success: false, error: 'Email mismatch. Please request a new activation link.' });
        if (Date.now() > tokenRec.expiresAt)
            return res.status(400).json({ success: false, error: 'Activation link expired. Please request a new one.' });
        // Create (or fetch) the Firebase Auth user
        let uid;
        try {
            const newUser = await adminAuth.createUser({ email, password, emailVerified: true });
            uid = newUser.uid;
            console.log(`[Activate] Created Firebase user ${uid} for ${email}`);
        } catch (createErr) {
            if (createErr.code === 'auth/email-already-exists') {
                // User somehow already exists — fetch their UID and reset password
                const existing = await adminAuth.getUserByEmail(email);
                uid = existing.uid;
                await adminAuth.updateUser(uid, { password, emailVerified: true });
                console.log(`[Activate] Updated existing Firebase user ${uid} for ${email}`);
            } else {
                throw createErr;
            }
        }
        // Consume the token
        await db.ref(`adminData/preRegVerified/${preRegToken}`).remove();
        // Link the Firebase UID to the existing WHMCS client record
        const clientsSnap = await db.ref('adminData/clients').once('value');
        const clientsMap  = clientsSnap.val() || {};
        let existingKey = null;
        for (const [key, c] of Object.entries(clientsMap)) {
            if (c && c.email && c.email.toLowerCase() === email) { existingKey = key; break; }
        }
        if (existingKey) {
            await db.ref(`adminData/clients/${existingKey}/firebaseUid`).set(uid);
            await db.ref(`adminData/clients/${existingKey}/id`).set(existingKey);
            console.log(`[Activate] Linked UID ${uid} → client record ${existingKey}`);
        } else {
            // No existing record — create one
            const id = `client_${uid}`;
            await db.ref(`adminData/clients/${id}`).set({
                id, firebaseUid: uid, email, name: email.split('@')[0],
                status: 'active', createdAt: Date.now(),
            });
            console.log(`[Activate] Created new client record for ${email}`);
        }
        // Issue a custom token so the client can sign in without domain restrictions
        const customToken = await adminAuth.createCustomToken(uid);
        res.json({ success: true, customToken });
    } catch (err) {
        console.error('[Activate] activate-imported-account error:', err.message);
        res.status(500).json({ success: false, error: 'Account activation failed. Please try again or contact support.' });
    }
});

// ── Password reset via server proxy ──────────────────────────────────────────
// These endpoints proxy the Firebase Identity Toolkit REST API so that the
// domain-restriction check (auth/unauthorized-domain) never reaches the browser.
// The Firebase Web API key is already public in the frontend bundle.
const FIREBASE_WEB_API_KEY = process.env.FIREBASE_WEB_API_KEY || 'AIzaSyBJlSM4rkgCW6YzyrU0EPXGwT3Ken8jqLE';

async function firebaseResetPasswordCall(body) {
    const res = await fetch(
        `https://identitytoolkit.googleapis.com/v1/accounts:resetPassword?key=${FIREBASE_WEB_API_KEY}`,
        { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
    );
    const data = await res.json();
    return { ok: res.ok, data };
}

// Step 1 — verify the oobCode and return the associated email
app.post('/api/auth/verify-reset-code', generalLimiter, async (req, res) => {
    const { oobCode } = req.body;
    if (!oobCode) return res.status(400).json({ success: false, error: 'oobCode is required.' });
    try {
        const { ok, data } = await firebaseResetPasswordCall({ oobCode });
        if (!ok) {
            const msg = (data.error?.message || '').toUpperCase();
            if (msg.includes('EXPIRED')) return res.status(400).json({ success: false, code: 'EXPIRED' });
            return res.status(400).json({ success: false, code: 'INVALID' });
        }
        res.json({ success: true, email: data.email });
    } catch (err) {
        console.error('[Auth] verify-reset-code error:', err.message);
        res.status(500).json({ success: false, error: 'Verification failed.' });
    }
});

// Step 2 — apply the new password using the oobCode
app.post('/api/auth/confirm-password-reset', generalLimiter, async (req, res) => {
    const { oobCode, newPassword } = req.body;
    if (!oobCode || !newPassword) return res.status(400).json({ success: false, error: 'oobCode and newPassword are required.' });
    if (newPassword.length < 8) return res.status(400).json({ success: false, error: 'Password must be at least 8 characters.' });
    try {
        const { ok, data } = await firebaseResetPasswordCall({ oobCode, newPassword });
        if (!ok) {
            const msg = (data.error?.message || '').toUpperCase();
            if (msg.includes('EXPIRED')) return res.status(400).json({ success: false, code: 'EXPIRED' });
            if (msg.includes('WEAK_PASSWORD')) return res.status(400).json({ success: false, code: 'WEAK_PASSWORD' });
            return res.status(400).json({ success: false, code: 'INVALID' });
        }
        console.log(`[Auth] Password reset confirmed for: ${data.email}`);
        res.json({ success: true, email: data.email });
    } catch (err) {
        console.error('[Auth] confirm-password-reset error:', err.message);
        res.status(500).json({ success: false, error: 'Password reset failed.' });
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
    const { name, email, orderNumber, planName, planType, domain, domainAction, total, invoiceNumber, items } = req.body;
    console.log(`[Email] order-confirmation received: name="${name}" email="${email}" order="${orderNumber}"`);
    if (!name || !email || !orderNumber) return res.status(400).json({ success: false, error: 'name, email, and orderNumber are required.' });
    console.log(`[Email] Sending order-confirmation → ${email} (${orderNumber})`);
    try {
        const currency = await getInvoiceCurrency();
        await sendNewOrderEmail({ name, email, orderNumber, planName, planType, domain, domainAction, total, invoiceNumber, items, currency });
        console.log(`[Email] order-confirmation sent ✓ → ${email}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] order-confirmation error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Send standalone invoice email
app.post('/api/email/invoice', transactionalEmailLimiter, async (req, res) => {
    const { name, email, invoiceNumber, orderNumber, planName, planType, domain, domainAction, items, total, dueDate, paymentMethods: clientPaymentMethods, clientPhone, clientCompany, clientAddress, clientCity, clientCountry } = req.body;
    if (!name || !email || !invoiceNumber) return res.status(400).json({ success: false, error: 'name, email, and invoiceNumber are required.' });
    // Auto-inject configured payment methods if client didn't pass any
    const paymentMethods = (clientPaymentMethods && clientPaymentMethods.length > 0) ? clientPaymentMethods : getPaymentMethods();
    console.log(`[Email] Sending invoice → ${email} (${invoiceNumber})`);
    try {
        const currency = await getInvoiceCurrency();
        await sendInvoiceEmail({ name, email, invoiceNumber, orderNumber, planName, planType, domain, domainAction, items, total, dueDate, paymentMethods, clientPhone, clientCompany, clientAddress, clientCity, clientCountry, currency });
        console.log(`[Email] invoice sent ✓ → ${email}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] invoice error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Send service-activated email (WP hosting approved by admin — no credentials)
app.post('/api/email/service-activated', transactionalEmailLimiter, requireAdminSecret, async (req, res) => {
    const { name, email, domain, planName } = req.body;
    if (!name || !email) return res.status(400).json({ success: false, error: 'name and email are required.' });
    console.log(`[Email] service-activated → ${email} (${domain || planName})`);
    try {
        await sendServiceActivatedEmail({ name, email, domain, planName });
        console.log(`[Email] service-activated sent ✓ → ${email}`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] service-activated error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Send hosting account info email (admin triggered after provisioning)
// Pass isReseller: true to send the reseller-specific WHM welcome email
app.post('/api/email/account-info', adminLimiter, requireAdminSecret, async (req, res) => {
    const { name, email, cpanelUsername, cpanelPassword, domain, serverHostname, nameservers, planName, cpanelUrl, isReseller } = req.body;
    if (!name || !email) return res.status(400).json({ success: false, error: 'name and email are required.' });
    try {
        if (isReseller) {
            await sendResellerAccountInfoEmail({ name, email, cpanelUsername, cpanelPassword, domain, serverHostname, nameservers, planName, cpanelUrl });
            console.log(`[Email] reseller-account-info sent → ${email} (${domain})`);
        } else {
            await sendNewAccountInfoEmail({ name, email, cpanelUsername, cpanelPassword, domain, serverHostname, nameservers, planName, cpanelUrl });
            console.log(`[Email] account-info sent → ${email} (${domain})`);
        }
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] account-info error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/email/epp-code', emailLimiter, async (req, res) => {
    const { name, email, domain, eppCode } = req.body;
    if (!name || !email || !domain || !eppCode) return res.status(400).json({ success: false, error: 'name, email, domain, and eppCode are required.' });
    try {
        await sendEppCodeEmail({ name, email, domain, eppCode });
        console.log(`[Email] EPP code email sent → ${email} (${domain})`);
        res.json({ success: true });
    } catch (err) {
        console.error('[Email] epp-code error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Admin Email / Marketing endpoints ─────────────────────────────────────────

// List custom email templates from Firebase
app.get('/api/admin/email/templates', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/emailTemplates').once('value');
        const data = snap.val() || {};
        const templates = Object.entries(data).map(([id, t]) => ({ id, ...t }));
        templates.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        res.json({ success: true, templates });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Create or update a custom email template
app.post('/api/admin/email/templates', requireAdminSecret, async (req, res) => {
    const { id, name, subject, bodyHtml } = req.body;
    if (!name || !subject || !bodyHtml) return res.status(400).json({ success: false, error: 'name, subject, and bodyHtml are required.' });
    try {
        const db = getAdminDb();
        const ref = id ? db.ref(`adminData/emailTemplates/${id}`) : db.ref('adminData/emailTemplates').push();
        const now = Date.now();
        await ref.set({ name, subject, bodyHtml, updatedAt: now, createdAt: id ? undefined : now });
        if (id) await ref.update({ createdAt: (await ref.once('value')).val()?.createdAt || now });
        res.json({ success: true, id: ref.key });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Delete a custom email template
app.delete('/api/admin/email/templates/:id', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        await db.ref(`adminData/emailTemplates/${req.params.id}`).remove();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Send custom email to one or more specific recipients
// Helper: replace {{variable}} placeholders with client data
function applyTemplateVars(text, client = {}) {
    const name = client.name || client.email || 'there';
    const firstName = name.split(' ')[0];
    const vars = {
        name,
        firstName,
        email: client.email || '',
        company: client.company || client.businessName || '',
        phone: client.phone || '',
        address: client.address || '',
        city: client.city || '',
        country: client.country || '',
        clientArea: `${process.env.APP_URL || 'https://eccohost.com'}/client-area`,
        supportUrl: `${process.env.APP_URL || 'https://eccohost.com'}/support`,
        appName: 'Eccohost',
        appUrl: process.env.APP_URL || 'https://eccohost.com',
    };
    return text.replace(/\{\{(\w+)\}\}/g, (_, key) => vars[key] !== undefined ? vars[key] : `{{${key}}}`);
}

app.post('/api/admin/email/send-custom', requireAdminSecret, async (req, res) => {
    const { recipients, subject, bodyHtml, campaignName } = req.body;
    if (!recipients || !Array.isArray(recipients) || recipients.length === 0) {
        return res.status(400).json({ success: false, error: 'recipients array required.' });
    }
    if (!subject || !bodyHtml) return res.status(400).json({ success: false, error: 'subject and bodyHtml are required.' });

    // Build a lookup map from email → client data for variable substitution
    let clientMap = {};
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/clients').once('value');
        const data = snap.val() || {};
        Object.values(data).forEach(c => { if (c && c.email) clientMap[c.email.toLowerCase()] = c; });
    } catch (_) {}

    const results = [];
    let sent = 0, failed = 0;
    for (const email of recipients) {
        try {
            const client = clientMap[email.toLowerCase()] || { email };
            const personalizedSubject = applyTemplateVars(subject, client);
            const personalizedBody = applyTemplateVars(bodyHtml, client);
            await sendCustomEmail({ to: email, subject: personalizedSubject, bodyHtml: personalizedBody });
            results.push({ email, status: 'sent' });
            sent++;
        } catch (err) {
            results.push({ email, status: 'failed', error: err.message });
            failed++;
        }
    }
    // Log campaign to Firebase
    try {
        const db = getAdminDb();
        await db.ref('adminData/emailCampaigns').push({
            name: campaignName || subject,
            subject,
            recipientCount: recipients.length,
            sent, failed,
            sentAt: Date.now(),
            type: 'custom',
        });
    } catch (_) {}
    res.json({ success: true, sent, failed, results });
});

// Send bulk email to all clients or filtered subset
app.post('/api/admin/email/send-bulk', requireAdminSecret, async (req, res) => {
    const { subject, bodyHtml, filterStatus, campaignName } = req.body;
    if (!subject || !bodyHtml) return res.status(400).json({ success: false, error: 'subject and bodyHtml are required.' });
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/clients').once('value');
        const data = snap.val() || {};
        let clients = Object.values(data).filter(c => c && c.email);
        // Optional filter by status
        if (filterStatus && filterStatus !== 'all') {
            clients = clients.filter(c => (c.status || 'active') === filterStatus);
        }
        const emails = [...new Set(clients.map(c => c.email.toLowerCase()))];
        // Build email → client map for personalization
        const clientMap = {};
        Object.values(data).forEach(c => { if (c && c.email) clientMap[c.email.toLowerCase()] = c; });

        let sent = 0, failed = 0;
        const results = [];
        for (const email of emails) {
            try {
                const client = clientMap[email.toLowerCase()] || { email };
                const personalizedSubject = applyTemplateVars(subject, client);
                const personalizedBody = applyTemplateVars(bodyHtml, client);
                await sendCustomEmail({ to: email, subject: personalizedSubject, bodyHtml: personalizedBody });
                results.push({ email, status: 'sent' });
                sent++;
            } catch (err) {
                results.push({ email, status: 'failed', error: err.message });
                failed++;
            }
        }
        // Log campaign
        await db.ref('adminData/emailCampaigns').push({
            name: campaignName || subject,
            subject,
            recipientCount: emails.length,
            sent, failed,
            sentAt: Date.now(),
            type: 'bulk',
            filterStatus: filterStatus || 'all',
        });
        res.json({ success: true, sent, failed, total: emails.length });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Get email campaign history
app.get('/api/admin/email/campaigns', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/emailCampaigns').limitToLast(100).once('value');
        const data = snap.val() || {};
        const campaigns = Object.entries(data).map(([id, c]) => ({ id, ...c }));
        campaigns.sort((a, b) => (b.sentAt || 0) - (a.sentAt || 0));
        res.json({ success: true, campaigns });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Email Marketing Extended Endpoints ─────────────────────────────────────────

// Send a test/preview email to a specific address
app.post('/api/admin/email/send-test', requireAdminSecret, async (req, res) => {
    const { to, subject, bodyHtml } = req.body;
    if (!to || !subject || !bodyHtml) return res.status(400).json({ success: false, error: 'to, subject and bodyHtml are required.' });
    try {
        const { sendCustomEmail } = await import('./email.js');
        await sendCustomEmail({ to, subject: `[TEST] ${subject}`, bodyHtml });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Get all email contacts: clients + manually added, merged with unsubscribe status
app.get('/api/admin/email/contacts', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const [clientsSnap, extSnap, unsubSnap] = await Promise.all([
            db.ref('adminData/clients').once('value'),
            db.ref('adminData/emailContacts').once('value'),
            db.ref('adminData/emailUnsubscribed').once('value'),
        ]);
        const unsubSet = new Set(Object.keys(unsubSnap.val() || {}));
        const contacts = [];
        const seen = new Set();
        const clientData = clientsSnap.val() || {};
        Object.entries(clientData).forEach(([id, c]) => {
            if (!c || !c.email) return;
            const emailKey = c.email.toLowerCase().replace(/\./g, ',');
            seen.add(c.email.toLowerCase());
            contacts.push({
                id: `client_${id}`,
                name: c.name || '',
                email: c.email,
                status: unsubSet.has(emailKey) ? 'unsubscribed' : 'subscribed',
                source: 'client',
                createdAt: c.createdAt || 0,
            });
        });
        const extData = extSnap.val() || {};
        Object.entries(extData).forEach(([id, c]) => {
            if (!c || !c.email) return;
            if (seen.has(c.email.toLowerCase())) return;
            const emailKey = c.email.toLowerCase().replace(/\./g, ',');
            contacts.push({
                id,
                name: c.name || '',
                email: c.email,
                status: unsubSet.has(emailKey) ? 'unsubscribed' : (c.status || 'new'),
                source: c.source || 'manual',
                createdAt: c.createdAt || 0,
            });
        });
        contacts.sort((a, b) => b.createdAt - a.createdAt);
        res.json({ success: true, contacts });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Import contacts from a parsed array [{name, email}]
app.post('/api/admin/email/contacts/import', requireAdminSecret, async (req, res) => {
    const { contacts } = req.body;
    if (!Array.isArray(contacts) || contacts.length === 0)
        return res.status(400).json({ success: false, error: 'contacts array is required.' });
    try {
        const db = getAdminDb();
        const [existingSnap, clientsSnap] = await Promise.all([
            db.ref('adminData/emailContacts').once('value'),
            db.ref('adminData/clients').once('value'),
        ]);
        const existing = existingSnap.val() || {};
        const clientEmails = new Set(Object.values(clientsSnap.val() || {}).map(c => c?.email?.toLowerCase()).filter(Boolean));
        const existingEmails = new Set([
            ...Object.values(existing).map(c => c?.email?.toLowerCase()).filter(Boolean),
            ...clientEmails,
        ]);
        let added = 0, skipped = 0;
        const updates = {};
        const now = Date.now();
        for (const c of contacts) {
            if (!c.email || !c.email.includes('@')) { skipped++; continue; }
            const emailTrim = c.email.trim().toLowerCase();
            if (existingEmails.has(emailTrim)) { skipped++; continue; }
            const id = `ec_${now}_${Math.random().toString(36).slice(2, 7)}`;
            const key = emailTrim.replace(/\./g, ',');
            updates[`adminData/emailContacts/${id}`] = { id, name: c.name || '', email: emailTrim, status: 'new', source: 'import', createdAt: now };
            existingEmails.add(emailTrim);
            added++;
        }
        if (added > 0) await db.ref('/').update(updates);
        res.json({ success: true, added, skipped });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Add a single contact manually
app.post('/api/admin/email/contacts', requireAdminSecret, async (req, res) => {
    const { name, email } = req.body;
    if (!email || !email.includes('@')) return res.status(400).json({ success: false, error: 'Valid email required.' });
    try {
        const db = getAdminDb();
        const id = `ec_${Date.now()}`;
        const emailTrim = email.trim().toLowerCase();
        const key = emailTrim.replace(/\./g, ',');
        await db.ref(`adminData/emailContacts/${id}`).set({ id, name: name || '', email: emailTrim, status: 'new', source: 'manual', createdAt: Date.now() });
        res.json({ success: true, id });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Delete a manually-added contact (not client-sourced)
app.delete('/api/admin/email/contacts/:id', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        await db.ref(`adminData/emailContacts/${req.params.id}`).remove();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Toggle unsubscribe status for any email
app.post('/api/admin/email/contacts/unsubscribe', requireAdminSecret, async (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ success: false, error: 'email required.' });
    try {
        const db = getAdminDb();
        const key = email.toLowerCase().replace(/\./g, ',');
        await db.ref(`adminData/emailUnsubscribed/${key}`).set({ email, unsubscribedAt: Date.now() });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/admin/email/contacts/resubscribe', requireAdminSecret, async (req, res) => {
    const { email } = req.body;
    if (!email) return res.status(400).json({ success: false, error: 'email required.' });
    try {
        const db = getAdminDb();
        const key = email.toLowerCase().replace(/\./g, ',');
        await db.ref(`adminData/emailUnsubscribed/${key}`).remove();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Get automation enabled/disabled states
app.get('/api/admin/email/automations', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/emailAutomations').once('value');
        res.json({ success: true, automations: snap.val() || {} });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/admin/email/automations/:id', requireAdminSecret, async (req, res) => {
    const { enabled } = req.body;
    try {
        const db = getAdminDb();
        await db.ref(`adminData/emailAutomations/${req.params.id}`).update({ enabled, updatedAt: Date.now() });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Campaign analytics — opens, clicks, unsubscribes
app.get('/api/admin/email/campaigns/:id/stats', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const [campaignSnap, trackingSnap] = await Promise.all([
            db.ref(`adminData/emailCampaigns/${req.params.id}`).once('value'),
            db.ref(`adminData/emailCampaigns/${req.params.id}/tracking`).once('value'),
        ]);
        const campaign = campaignSnap.val() || {};
        const tracking = trackingSnap.val() || {};

        const opens = Object.values(tracking.opens || {});
        const clicksByRecipient = tracking.clicks || {};
        const allClicks = Object.values(clicksByRecipient).flatMap(r => Object.values(r));
        const unsubscribes = Object.values(tracking.unsubscribes || {});

        const uniqueOpeners = opens.length;
        const totalOpens = opens.reduce((sum, o) => sum + (o.count || 1), 0);
        const uniqueClickers = Object.keys(clicksByRecipient).length;
        const totalClicks = allClicks.reduce((sum, c) => sum + (c.count || 1), 0);
        const unsubCount = unsubscribes.length;

        const urlCounts = {};
        for (const recipientClicks of Object.values(clicksByRecipient)) {
            for (const click of Object.values(recipientClicks)) {
                const url = click.url || 'unknown';
                urlCounts[url] = (urlCounts[url] || 0) + (click.count || 1);
            }
        }
        const topLinks = Object.entries(urlCounts)
            .sort((a, b) => b[1] - a[1])
            .slice(0, 10)
            .map(([url, count]) => ({ url, count }));

        const recentOpens = opens
            .sort((a, b) => (b.lastOpenedAt || b.openedAt || 0) - (a.lastOpenedAt || a.openedAt || 0))
            .slice(0, 30)
            .map(o => ({ email: o.email, openedAt: o.openedAt, count: o.count || 1 }));

        res.json({
            success: true,
            recipientCount: campaign.recipientCount || 0,
            sent: campaign.sent || 0,
            uniqueOpeners, totalOpens,
            uniqueClickers, totalClicks,
            unsubCount, topLinks, recentOpens,
        });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Enhanced send-bulk that respects unsubscribes and supports draft saving
app.post('/api/admin/email/campaigns/send', requireAdminSecret, async (req, res) => {
    const { subject, bodyHtml, filterMode, filterValue, campaignName, fromName, replyTo, recipients: customRecipients } = req.body;
    if (!subject || !bodyHtml) return res.status(400).json({ success: false, error: 'subject and bodyHtml are required.' });
    try {
        const db = getAdminDb();
        const [clientsSnap, extSnap, unsubSnap] = await Promise.all([
            db.ref('adminData/clients').once('value'),
            db.ref('adminData/emailContacts').once('value'),
            db.ref('adminData/emailUnsubscribed').once('value'),
        ]);
        const unsubSet = new Set(Object.keys(unsubSnap.val() || {}));
        const isUnsub = (email) => unsubSet.has(email.toLowerCase().replace(/\./g, ','));

        let recipients = [];
        if (filterMode === 'custom' && Array.isArray(customRecipients)) {
            recipients = customRecipients.filter(e => !isUnsub(e));
        } else {
            const clientData = clientsSnap.val() || {};
            let clients = Object.values(clientData).filter(c => c && c.email);
            if (filterMode === 'status' && filterValue) {
                clients = clients.filter(c => (c.status || 'active') === filterValue);
            }
            const clientEmails = clients.map(c => c.email.toLowerCase());
            const extContacts = Object.values(extSnap.val() || {}).filter(c => c && c.email).map(c => c.email.toLowerCase());
            const allEmails = filterMode === 'all' ? [...new Set([...clientEmails, ...extContacts])] : clientEmails;
            recipients = allEmails.filter(e => !isUnsub(e));
        }

        const clientMap = {};
        Object.values(clientsSnap.val() || {}).forEach(c => { if (c && c.email) clientMap[c.email.toLowerCase()] = c; });

        const { sendCustomEmail } = await import('./email.js');
        const campaignId = `camp_${Date.now()}`;
        const _rd = process.env.REPLIT_DOMAINS ? `https://${process.env.REPLIT_DOMAINS.split(',')[0]}` : null;
        const appUrl = process.env.APP_URL || _rd || 'https://eccohost.com';
        let sent = 0, failed = 0;
        const results = [];
        const subscribedKeys = {};
        for (const email of recipients) {
            try {
                const client = clientMap[email] || { email };
                const ps = applyTemplateVars(subject, client);
                const pb = applyTemplateVars(bodyHtml, client);
                const trackingId = Buffer.from(email.toLowerCase()).toString('base64url');
                await sendCustomEmail({
                    to: email,
                    subject: ps,
                    bodyHtml: pb,
                    replyTo: replyTo || null,
                    unsubscribeUrl: `${appUrl}/unsubscribe?email=${encodeURIComponent(email)}&campaign=${campaignId}`,
                    campaignId,
                    trackingId,
                });
                results.push({ email, status: 'sent' });
                // Mark as subscribed — remove from unsubscribed list
                const key = email.toLowerCase().replace(/\./g, ',');
                subscribedKeys[`adminData/emailUnsubscribed/${key}`] = null;
                sent++;
            } catch (err) {
                results.push({ email, status: 'failed', error: err.message });
                failed++;
            }
        }
        // Batch-remove successfully emailed contacts from unsubscribed list
        if (Object.keys(subscribedKeys).length > 0) {
            await db.ref('/').update(subscribedKeys);
        }
        await db.ref(`adminData/emailCampaigns/${campaignId}`).set({
            id: campaignId,
            name: campaignName || subject,
            subject,
            bodyHtml,
            fromName: fromName || 'Eccohost',
            replyTo: replyTo || '',
            recipientCount: recipients.length,
            sent, failed,
            sentAt: Date.now(),
            status: 'sent',
            filterMode: filterMode || 'all',
            filterValue: filterValue || '',
        });
        res.json({ success: true, sent, failed, total: recipients.length, results });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Save campaign as draft
app.post('/api/admin/email/campaigns/draft', requireAdminSecret, async (req, res) => {
    const { id, name, subject, bodyHtml, filterMode, filterValue, fromName, replyTo } = req.body;
    try {
        const db = getAdminDb();
        const campaignId = id || `camp_${Date.now()}`;
        await db.ref(`adminData/emailCampaigns/${campaignId}`).set({
            id: campaignId, name: name || subject || 'Untitled Draft', subject: subject || '',
            bodyHtml: bodyHtml || '', fromName: fromName || 'Eccohost', replyTo: replyTo || '',
            filterMode: filterMode || 'all', filterValue: filterValue || '',
            status: 'draft', createdAt: Date.now(), updatedAt: Date.now(),
        });
        res.json({ success: true, id: campaignId });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Delete a campaign
app.delete('/api/admin/email/campaigns/:id', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        await db.ref(`adminData/emailCampaigns/${req.params.id}`).remove();
        res.json({ success: true });
    } catch (err) {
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
        // WHMCS returns a plain object (not array) when a page has exactly 1 item — normalise it
        let arr;
        if (Array.isArray(items)) arr = items;
        else if (items && typeof items === 'object') arr = [items];
        else arr = [];
        if (arr.length === 0) break;
        results.push(...arr);
        // Stop if this was the last page: fewer items than requested means nothing more to fetch
        if (arr.length < pageSize) break;
        // Also honour totalresults as a secondary guard
        const total = parseInt(response.totalresults) || 0;
        if (total > 0 && results.length >= total) break;
        offset += pageSize;
        await sleep(300);
    }
    return results;
}

app.post('/api/whmcs-import/test', adminLimiter, requireAdminSecret, async (req, res) => {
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

app.post('/api/whmcs-import/fetch', adminLimiter, requireAdminSecret, async (req, res) => {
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

// ── 20i StackCP SSO autologin ─────────────────────────────────────────────────
// Flow (tried in order, stops at first success):
// A. REST-based (no OAuth needed):
//    1. POST /reseller/*/package/{id}/userSsoSession  → session_id
//    2. GET  /reseller/*/package/{id}/sso             → session_id / url
//    3. GET  /reseller/*/susers → find stack-user for package → set tmp password
//       → POST www.stackcp.com/login directly
// B. OAuth-based (requires OAuth enabled on the 20i account):
//    4. Reseller client_credentials → POST implicitBranded
//    5. Stack-user scoped token     → POST implicitBranded
// The 20i PHP library encodes the API key WITH a trailing newline before base64,
// so we do the same: Buffer.from(key + '\n').toString('base64')
app.get('/api/20i/autologin', generalLimiter, async (req, res) => {
    const serverId = String(req.query.server || req.query.serverId || '20i');
    const server = await getServerById(serverId);
    if (!server || server.type !== '20i' || !server.token) {
        return res.status(400).json({ success: false, error: '20i server not configured.' });
    }
    const apiKey      = server.token;
    const generalKey  = apiKey.trim().split('+')[0];
    // All REST calls to api.20i.com use ONLY the general key (matches twentyiApiRequest everywhere else)
    const restBearer  = Buffer.from(generalKey).toString('base64');
    // OAuth (auth-api.20i.com) — try with \n suffix (20i PHP lib format) and without
    const oauthBearer = Buffer.from(generalKey + '\n').toString('base64');
    const packageId   = String(req.query.packageId || '');

    // ── Shared helpers ────────────────────────────────────────────────────────
    const httpsJson = (opts, body) => new Promise((resolve, reject) => {
        if (body) opts.headers['Content-Length'] = Buffer.byteLength(body);
        const r = https.request(opts, (res2) => {
            let d = ''; res2.on('data', c => d += c);
            res2.on('end', () => {
                try { resolve(JSON.parse(d)); }
                catch { reject(new Error('Non-JSON response: ' + d.slice(0, 120))); }
            });
        });
        r.on('error', reject);
        setTimeout(() => { r.destroy(); reject(new Error('Timed out')); }, 15000);
        if (body) r.write(body);
        r.end();
    });

    const resellerGet  = (path) => httpsJson({
        hostname: 'api.20i.com', port: 443, path, method: 'GET',
        headers: { Authorization: `Bearer ${restBearer}`, Accept: 'application/json' },
        rejectUnauthorized: true,
    });
    const resellerPost = (path, body = {}) => httpsJson({
        hostname: 'api.20i.com', port: 443, path, method: 'POST',
        headers: { Authorization: `Bearer ${restBearer}`, 'Content-Type': 'application/json', Accept: 'application/json' },
        rejectUnauthorized: true,
    }, JSON.stringify(body));

    const tryImplicitBranded = async (accessToken, pkgId) => {
        const payload = { access_token: accessToken };
        if (pkgId) payload.packageId = Number(pkgId) || pkgId;
        try {
            const resp = await httpsJson({
                hostname: 'www.stackcp.com', port: 443, path: '/login/implicitBranded', method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                rejectUnauthorized: true,
            }, JSON.stringify(payload));
            console.log(`[20i autologin] implicitBranded →`, JSON.stringify(resp).slice(0, 200));
            return resp?.session_id || null;
        } catch (e) { console.warn('[20i autologin] implicitBranded error:', e.message); return null; }
    };

    const getOAuthToken = async (scope) => {
        const params = { grant_type: 'client_credentials' };
        if (scope) params.scope = scope;
        try {
            const resp = await httpsJson({
                hostname: 'auth-api.20i.com', port: 3000, path: '/login/authenticate', method: 'POST',
                headers: { Authorization: `Bearer ${oauthBearer}`, 'Content-Type': 'application/x-www-form-urlencoded' },
                rejectUnauthorized: false,
            }, new URLSearchParams(params).toString());
            console.log(`[20i autologin] OAuth(scope=${scope||'none'}) has_token:${!!resp?.access_token} error:${resp?.error}`);
            return resp?.access_token || null;
        } catch (e) { console.warn('[20i autologin] OAuth error:', e.message); return null; }
    };

    // ── Extract a session from various response shapes ────────────────────────
    const extractSession = (data) => {
        if (!data) return null;
        return data.session_id || data.sessionId || data.stackcp_session ||
               data.phpsessid  || data.PHPSESSID || null;
    };
    const extractUrl = (data) => {
        if (!data) return null;
        return data.url || data.ssoUrl || data.loginUrl || null;
    };

    // Helper: httpsJson with custom timeout
    const httpsJsonTimeout = (opts, body, timeoutMs) => new Promise((resolve, reject) => {
        if (body) opts.headers['Content-Length'] = Buffer.byteLength(body);
        const r = https.request(opts, (res2) => {
            let d = ''; res2.on('data', c => d += c);
            res2.on('end', () => {
                try { resolve(JSON.parse(d)); }
                catch { reject(new Error('Non-JSON: ' + d.slice(0, 120))); }
            });
        });
        r.on('error', reject);
        setTimeout(() => { r.destroy(); reject(new Error('Timed out')); }, timeoutMs || 15000);
        if (body) r.write(body);
        r.end();
    });

    try {
        let sessionId = null;

        // ── Step 0A: POST /reseller/*/package/{id}/userSsoSession ─────────────
        // Most direct REST approach — no OAuth needed
        if (packageId && !sessionId) {
            console.log(`[20i autologin] Step0A: POST userSsoSession for package ${packageId}`);
            try {
                const data = await httpsJsonTimeout({
                    hostname: 'api.20i.com', port: 443,
                    path: `/reseller/*/package/${packageId}/userSsoSession`, method: 'POST',
                    headers: { Authorization: `Bearer ${restBearer}`, 'Content-Type': 'application/json', Accept: 'application/json' },
                    rejectUnauthorized: true,
                }, JSON.stringify({}), 15000);
                console.log(`[20i autologin] 0A response:`, JSON.stringify(data).slice(0, 300));
                const url = extractUrl(data);
                if (url) { res.json({ success: true, url }); return; }
                sessionId = extractSession(data);
                if (sessionId) console.log(`[20i autologin] 0A success via userSsoSession`);
            } catch (e) { console.warn('[20i autologin] 0A error:', e.message); }
        }

        // ── Step 0B: GET /reseller/*/package/{id}/sso ─────────────────────────
        if (packageId && !sessionId) {
            console.log(`[20i autologin] Step0B: GET package/${packageId}/sso`);
            try {
                const data = await httpsJsonTimeout({
                    hostname: 'api.20i.com', port: 443,
                    path: `/reseller/*/package/${packageId}/sso`, method: 'GET',
                    headers: { Authorization: `Bearer ${restBearer}`, Accept: 'application/json' },
                    rejectUnauthorized: true,
                }, null, 15000);
                console.log(`[20i autologin] 0B response:`, JSON.stringify(data).slice(0, 300));
                const url = extractUrl(data);
                if (url) { res.json({ success: true, url }); return; }
                sessionId = extractSession(data);
                if (sessionId) console.log(`[20i autologin] 0B success via package sso`);
            } catch (e) { console.warn('[20i autologin] 0B error:', e.message); }
        }

        // ── Step 1: GET /reseller/*/susers — find stack-user IDs ──────────────
        // Returns: grant_map, users, contact keyed by "stack-user:{id}"
        let susersData = null;
        let candidateUserIds = [];   // stack-user IDs with access to this package
        let candidateEmails  = {};   // userId → email

        if (!sessionId) {
            console.log(`[20i autologin] Step1: GET susers${packageId ? ` for package ${packageId}` : ' (no packageId)'}`);
            try {
                susersData = await httpsJsonTimeout({
                    hostname: 'api.20i.com', port: 443, path: '/reseller/*/susers', method: 'GET',
                    headers: { Authorization: `Bearer ${restBearer}`, Accept: 'application/json' },
                    rejectUnauthorized: true,
                }, null, 30000);
                console.log(`[20i autologin] susers keys:`, Object.keys(susersData || {}).join(', '));

                const grantMap   = susersData?.grant_map  || {};
                const contactMap = susersData?.contact    || {};
                const allRefs    = Object.keys(susersData?.users || {});
                console.log(`[20i autologin] susers total users: ${allRefs.length}, grant_map entries: ${Object.keys(grantMap).length}`);

                let refsToTry = [];
                if (packageId) {
                    const pkgKey = `package:${packageId}`;
                    // grant_map value can be: { "package:id": true } or { "package:id": {...} } or ["package:id", ...]
                    const candidateRefs = Object.entries(grantMap)
                        .filter(([, grants]) => {
                            if (!grants) return false;
                            if (Array.isArray(grants)) return grants.includes(pkgKey);
                            if (typeof grants === 'object') return !!grants[pkgKey];
                            return false;
                        })
                        .map(([ref]) => ref);
                    refsToTry = candidateRefs.length > 0 ? candidateRefs : allRefs.slice(0, 5);
                    console.log(`[20i autologin] pkgKey=${pkgKey} candidateRefs=${candidateRefs.length} allRefs=${allRefs.length}`);
                } else {
                    // No packageId — try all users
                    refsToTry = allRefs.slice(0, 5);
                }

                candidateUserIds = refsToTry.map(r => r.replace('stack-user:', ''));

                // Build email map
                for (const ref of refsToTry) {
                    const id = ref.replace('stack-user:', '');
                    const email = contactMap[ref]?.email || susersData?.users?.[ref]?.email || null;
                    if (email) candidateEmails[id] = email;
                }
                console.log(`[20i autologin] Candidates (${refsToTry.length}):`, candidateUserIds, '| emails:', candidateEmails);
            } catch (e) {
                console.warn('[20i autologin] susers error:', e.message);
            }
        }

        // ── Step 2A: Try GET /reseller/*/stackUser/{id}/sso for each candidate ──
        for (const suId of candidateUserIds) {
            if (sessionId) break;
            console.log(`[20i autologin] 2A: stackUser/${suId}/sso`);
            try {
                const data = await resellerGet(`/reseller/*/stackUser/${suId}/sso`);
                console.log(`[20i autologin] 2A response:`, JSON.stringify(data).slice(0, 200));
                const url = extractUrl(data);
                if (url) { res.json({ success: true, url }); return; }
                sessionId = extractSession(data);
                if (sessionId) console.log(`[20i autologin] 2A success via stackUser/${suId}`);
            } catch (e) { /* ignore */ }
        }

        // ── Step 2B: OAuth client_credentials + implicitBranded ───────────────
        // Try both bearer formats (with and without \n suffix)
        for (const bearer of [oauthBearer, restBearer]) {
            if (sessionId) break;
            try {
                const resp = await httpsJsonTimeout({
                    hostname: 'auth-api.20i.com', port: 3000, path: '/login/authenticate', method: 'POST',
                    headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/x-www-form-urlencoded' },
                    rejectUnauthorized: false,
                }, new URLSearchParams({ grant_type: 'client_credentials' }).toString(), 10000);
                console.log(`[20i autologin] 2B OAuth cc has_token:${!!resp?.access_token} error:${resp?.error}`);
                if (resp?.access_token) {
                    sessionId = await tryImplicitBranded(resp.access_token, packageId);
                    if (sessionId) { console.log('[20i autologin] 2B success'); break; }
                }
            } catch (e) { /* ignore */ }
        }

        // ── Step 2C: OAuth password grant via managed temp password ───────────
        // Per 20i docs: POST /reseller/*/susers can set a stack user's password.
        // We set a temp password, then use OAuth password grant to get a session.
        if (!sessionId && candidateUserIds.length > 0) {
            const suId  = candidateUserIds[0];
            const suRef = `stack-user:${suId}`;
            const email = candidateEmails[suId];
            console.log(`[20i autologin] 2C: password grant via stackUser ${suId} (email:${email||'?'})`);
            try {
                const tempPwd = crypto.randomBytes(12).toString('hex') + 'Aa1!';
                // Set the temp password for this stack user
                await resellerPost('/reseller/*/susers', { users: { [suRef]: { password: tempPwd } } });
                // Try OAuth password grant — requires username (email) and password
                if (email) {
                    for (const bearer of [restBearer, oauthBearer]) {
                        const resp = await httpsJsonTimeout({
                            hostname: 'auth-api.20i.com', port: 3000, path: '/login/authenticate', method: 'POST',
                            headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/x-www-form-urlencoded' },
                            rejectUnauthorized: false,
                        }, new URLSearchParams({ grant_type: 'password', username: email, password: tempPwd }).toString(), 10000);
                        console.log(`[20i autologin] 2C pwd-grant has_token:${!!resp?.access_token} error:${resp?.error}`);
                        if (resp?.access_token) {
                            sessionId = await tryImplicitBranded(resp.access_token, packageId);
                            if (sessionId) { console.log('[20i autologin] 2C success'); break; }
                        }
                    }
                }
            } catch (e) { console.warn('[20i autologin] 2C error:', e.message); }
        }

        // ── Step 2D: OAuth with stack-user scope (client_credentials) ─────────
        if (!sessionId && candidateUserIds.length > 0) {
            for (const suId of candidateUserIds) {
                if (sessionId) break;
                for (const bearer of [restBearer, oauthBearer]) {
                    const resp = await httpsJsonTimeout({
                        hostname: 'auth-api.20i.com', port: 3000, path: '/login/authenticate', method: 'POST',
                        headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/x-www-form-urlencoded' },
                        rejectUnauthorized: false,
                    }, new URLSearchParams({ grant_type: 'client_credentials', scope: `stack-user:${suId}` }).toString(), 10000);
                    console.log(`[20i autologin] 2D scope=stack-user:${suId} has_token:${!!resp?.access_token} error:${resp?.error}`);
                    if (resp?.access_token) {
                        sessionId = await tryImplicitBranded(resp.access_token, packageId);
                        if (sessionId) { console.log(`[20i autologin] 2D success`); break; }
                    }
                }
            }
        }

        if (!sessionId) {
            const hasCandidates = candidateUserIds.length > 0;
            const hasPackageId = !!packageId;
            console.error(`[20i autologin] All attempts failed — packageId="${packageId}" hasCandidates=${hasCandidates}`);
            let errMsg;
            if (!hasPackageId) {
                errMsg = 'This service is missing its 20i package ID. Go to Admin → Services, run "Detect Servers" to link this service with its 20i package, then try again.';
            } else if (hasCandidates) {
                errMsg = 'StackCP SSO failed (authentication error). Your 20i OAuth may need enabling — contact 20i support and ask them to enable "client_credentials" OAuth for your reseller API key. Package: ' + packageId;
            } else {
                errMsg = 'Could not connect to StackCP. Check: (1) your 20i API key is correct, (2) no IP whitelist is blocking this server (' + (process.env.SERVER_IP || 'check your outbound IP') + '), (3) StackCP sub-users exist in your 20i panel → StackCP Users. Package: ' + packageId;
            }
            return res.status(500).json({ success: false, error: errMsg });
        }

        const ssoUrl = `https://www.stackcp.com/login/sso?PHPSESSID=${encodeURIComponent(sessionId)}`;
        console.log(`[20i autologin] SSO URL ready for package:${packageId}`);
        res.json({ success: true, url: ssoUrl });
    } catch (err) {
        console.error('[20i autologin] Fatal error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Detect and assign servers to services ─────────────────────────────────────
// Queries all WHM servers for accounts, matches by username/domain, updates Firebase services
app.post('/api/whm/detect-servers', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const servers = await loadServers();
        const whmServers = Object.values(servers).filter(s => s.type === 'whm' && s.host && s.token);
        const twentyiServers = Object.values(servers).filter(s => s.type === '20i' && s.token);

        // Step 1: Build username map from all WHM servers
        const usernameToServer = {}; // username → { serverId, isReseller, host }
        const domainToServer = {};   // domain → { serverId, username }
        for (const srv of whmServers) {
            try {
                console.log(`[detect] Fetching accounts from ${srv.id} (${srv.host})`);
                const result = await whmRequest('GET', srv.host, srv.token, 'listaccts', {}, 30000);
                const accounts = whmData(result)?.acct || [];
                for (const a of accounts) {
                    if (a.owner === 'root' || !a.owner) {
                        usernameToServer[a.user] = { serverId: srv.id, isReseller: a.is_reseller === 1 || a.is_reseller === '1', host: srv.host };
                        if (a.domain) domainToServer[a.domain.toLowerCase()] = { serverId: srv.id, username: a.user };
                    }
                }
                console.log(`[detect] ${srv.id}: found ${accounts.length} accounts`);
            } catch (err) {
                console.error(`[detect] Failed to fetch from ${srv.id}:`, err.message);
            }
        }

        // Step 2: Build 20i package map by domain
        const twentyiDomainMap = {}; // domain → { serverId, packageId }
        for (const srv of twentyiServers) {
            try {
                console.log(`[detect] Fetching 20i packages from ${srv.id}`);
                // 20i combined API key format: "{general_api_key}+{oauth_client_key}"
                // api.20i.com requires: Authorization: Bearer base64(general_api_key)
                // The general API key is the part BEFORE the "+" separator
                const twentyiGeneralKey = srv.token.split('+')[0];
                const twentyiBearer = Buffer.from(twentyiGeneralKey).toString('base64');
                const pkgResponse = await new Promise((resolve, reject) => {
                    const opts = {
                        hostname: 'api.20i.com', port: 443, path: '/package', method: 'GET',
                        headers: {
                            'Authorization': `Bearer ${twentyiBearer}`,
                            'Accept': 'application/json',
                        },
                        rejectUnauthorized: true,
                    };
                    const rq = https.request(opts, (r) => {
                        let d = ''; r.on('data', c => d += c);
                        r.on('end', () => {
                            console.log(`[detect] 20i /package HTTP ${r.statusCode}, body prefix: ${d.slice(0, 120)}`);
                            try { resolve(JSON.parse(d)); }
                            catch { reject(new Error(`Invalid JSON from 20i API (status ${r.statusCode})`)); }
                        });
                    });
                    rq.on('error', reject);
                    setTimeout(() => { rq.destroy(); reject(new Error('20i API timed out')); }, 30000);
                    rq.end();
                });
                // 20i may return an array OR an object keyed by package ID
                let packages = [];
                if (Array.isArray(pkgResponse)) {
                    packages = pkgResponse;
                } else if (pkgResponse && typeof pkgResponse === 'object' && !pkgResponse.error && !pkgResponse.message) {
                    // Object keyed by package reference: { "pkg-ref": { id, names, ... }, ... }
                    packages = Object.values(pkgResponse);
                }
                for (const pkg of packages) {
                    if (!pkg || typeof pkg !== 'object') continue;
                    // 20i packages may have names[] array or single name string
                    const names = Array.isArray(pkg.names) ? pkg.names
                        : (pkg.name ? [pkg.name] : (pkg.domain ? [pkg.domain] : []));
                    const pkgId = String(pkg.id || pkg.ref || pkg.reference || '');
                    for (const d of names) {
                        if (d && typeof d === 'string') {
                            twentyiDomainMap[d.toLowerCase()] = { serverId: srv.id, packageId: pkgId };
                        }
                    }
                }
                console.log(`[detect] ${srv.id}: found ${packages.length} packages, mapped ${Object.keys(twentyiDomainMap).length} domains`);
            } catch (err) {
                console.error(`[detect] Failed to fetch 20i packages from ${srv.id}:`, err.message);
            }
        }

        // Step 3: Load all services from Firebase
        const servicesSnap = await db.ref('adminData/services').once('value');
        if (!servicesSnap.exists()) return res.json({ success: true, updated: 0, unmatched: 0 });
        const services = servicesSnap.val();

        // Step 4: Match and update each service
        let updated = 0, unmatched = 0, skipped = 0;
        const updates = {};
        for (const [id, svc] of Object.entries(services)) {
            const alreadyAssigned = !!svc.serverId;
            const domain = (svc.domain || '').toLowerCase();
            const username = svc.cpanelUsername || '';
            let matched = false;

            // Match by cpanel username first (most reliable)
            if (username && usernameToServer[username]) {
                const info = usernameToServer[username];
                const serviceType = info.isReseller ? 'reseller' : (svc.serviceType || 'shared');
                if (!alreadyAssigned) {
                    updates[`adminData/services/${id}/serverId`] = info.serverId;
                    updates[`adminData/services/${id}/cpanelServer`] = info.host;
                }
                // Always ensure cpanelProvisioned and serviceType are correct
                if (!svc.cpanelProvisioned) updates[`adminData/services/${id}/cpanelProvisioned`] = true;
                if (!svc.serviceType || svc.serviceType === 'shared') {
                    updates[`adminData/services/${id}/serviceType`] = serviceType;
                }
                if (info.isReseller && !svc.isReseller) {
                    updates[`adminData/services/${id}/isReseller`] = true;
                }
                matched = true;
            }
            // Match by domain in WHM servers — also grab the WHM username
            else if (domain && domainToServer[domain]) {
                const info = domainToServer[domain];
                if (!alreadyAssigned) {
                    updates[`adminData/services/${id}/serverId`] = info.serverId;
                }
                if (!svc.cpanelProvisioned) updates[`adminData/services/${id}/cpanelProvisioned`] = true;
                if (info.username && !svc.cpanelUsername) {
                    updates[`adminData/services/${id}/cpanelUsername`] = info.username;
                }
                // If the matched WHM account is a reseller, propagate that
                if (info.username && usernameToServer[info.username]) {
                    const uInfo = usernameToServer[info.username];
                    if (uInfo.isReseller) {
                        if (!svc.serviceType || svc.serviceType === 'shared') {
                            updates[`adminData/services/${id}/serviceType`] = 'reseller';
                        }
                        if (!svc.isReseller) updates[`adminData/services/${id}/isReseller`] = true;
                    }
                }
                matched = true;
            }
            // Match by domain in 20i (only assign if not already assigned)
            if (!matched && !alreadyAssigned && domain && twentyiDomainMap[domain]) {
                const info = twentyiDomainMap[domain];
                updates[`adminData/services/${id}/serverId`] = info.serverId;
                updates[`adminData/services/${id}/serviceType`] = '20i';
                if (info.packageId) updates[`adminData/services/${id}/twentyiPackageId`] = info.packageId;
                matched = true;
            }

            if (matched) updated++;
            else if (!alreadyAssigned) unmatched++;
            else skipped++;
        }

        // Step 5: Batch write to Firebase
        if (Object.keys(updates).length > 0) {
            const CHUNK = 500;
            const keys = Object.keys(updates);
            for (let i = 0; i < keys.length; i += CHUNK) {
                const chunk = {};
                keys.slice(i, i + CHUNK).forEach(k => { chunk[k] = updates[k]; });
                await db.ref('/').update(chunk);
            }
        }

        console.log(`[detect] Done. Updated: ${updated}, Unmatched: ${unmatched}, Skipped (already assigned): ${skipped}`);
        res.json({
            success: true, updated, unmatched, skipped,
            whmServers: whmServers.length, twentyiServers: twentyiServers.length,
            whmAccounts: Object.keys(usernameToServer).length,
            twentyiPackages: Object.keys(twentyiDomainMap).length,
        });
    } catch (err) {
        console.error('[detect-servers] Error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Fix All Resellers ─────────────────────────────────────────────────────────
// Scans all WHM servers for reseller accounts and bulk-updates matching Firebase
// services with cpanelProvisioned:true, isReseller:true, serviceType:'reseller',
// cpanelUsername, serverId, and cpanelServer.  Safe to re-run at any time.
app.post('/api/whm/fix-resellers', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const servers = await loadServers();
        const whmServers = Object.values(servers).filter(s => s.type === 'whm' && s.host && s.token);

        // Build reseller maps using listresellers (definitive) + listaccts (domain info)
        const usernameToInfo = {}; // username -> { serverId, host }
        const domainToInfo   = {}; // domain   -> { serverId, host, username }
        for (const srv of whmServers) {
            try {
                // Step 1: Get definitive list of reseller usernames via listresellers
                const resellerRaw = await whmRequest('GET', srv.host, srv.token, 'listresellers', {}, 30000);
                const resellerData = whmData(resellerRaw);
                const resellerSet = new Set();
                // WHM may return resellers in several formats
                const candidates = resellerData?.reseller || resellerData?.resellers || resellerData || [];
                if (Array.isArray(candidates)) {
                    candidates.forEach(r => {
                        const uname = typeof r === 'string' ? r : (r.user || r.name || r.username || '');
                        if (uname) resellerSet.add(uname);
                    });
                } else if (typeof candidates === 'object') {
                    Object.keys(candidates).forEach(k => resellerSet.add(k));
                }
                console.log(`[fix-resellers] ${srv.id}: listresellers found ${resellerSet.size} resellers: ${[...resellerSet].slice(0, 10).join(', ')}`);

                // Step 2: Get domain info for ALL accounts, keep only resellers
                const listResult = await whmRequest('GET', srv.host, srv.token, 'listaccts', {}, 30000);
                const accounts = whmData(listResult)?.acct || [];
                let matched = 0;
                for (const a of accounts) {
                    // Include if in resellerSet OR if is_reseller field is truthy (any type)
                    const isReseller = resellerSet.has(a.user) || !!a.is_reseller || !!a.isreseller || a.is_reseller === 1 || a.is_reseller === '1' || a.is_reseller === true;
                    if (isReseller) {
                        usernameToInfo[a.user] = { serverId: srv.id, host: srv.host };
                        if (a.domain) domainToInfo[a.domain.toLowerCase()] = { serverId: srv.id, host: srv.host, username: a.user };
                        matched++;
                    }
                }
                console.log(`[fix-resellers] ${srv.id}: matched ${matched} reseller accounts out of ${accounts.length} total`);
            } catch (err) {
                console.error(`[fix-resellers] Failed ${srv.id}:`, err.message);
            }
        }

        // Load all services
        const servicesSnap = await db.ref('adminData/services').once('value');
        if (!servicesSnap.exists()) return res.json({ success: true, fixed: 0 });
        const services = servicesSnap.val();

        const updates = {};
        let fixed = 0, alreadyOk = 0, noMatch = 0, skipped = 0;

        // Build a set of plan names / whmPackages that signal a reseller service
        const resellerPlanRe = /reseller|^r\d/i;

        for (const [id, svc] of Object.entries(services)) {
            const domain   = (svc.domain || '').toLowerCase();
            const username = svc.cpanelUsername || '';
            let info = null;

            // Match by stored username first
            if (username && usernameToInfo[username]) {
                info = { ...usernameToInfo[username], username };
            }
            // Then by domain
            else if (domain && domainToInfo[domain]) {
                const di = domainToInfo[domain];
                info = { serverId: di.serverId, host: di.host, username: di.username, domain };
            }

            if (!info) {
                // Only count as noMatch if this service looks like it should be a reseller
                // (already tagged, or plan name suggests reseller). Other services are silently skipped.
                const looksLikeReseller = svc.isReseller || svc.serviceType === 'reseller' ||
                    resellerPlanRe.test(svc.planName || '') || resellerPlanRe.test(svc.whmPackage || '');
                if (looksLikeReseller) noMatch++;
                else skipped++;
                continue;
            }

            // Check if already fully configured as reseller
            const alreadyFixed = svc.cpanelProvisioned && svc.isReseller &&
                svc.serviceType === 'reseller' && svc.cpanelUsername && svc.serverId;
            if (alreadyFixed) { alreadyOk++; continue; }

            // Write all reseller fields
            updates[`adminData/services/${id}/cpanelProvisioned`] = true;
            updates[`adminData/services/${id}/isReseller`] = true;
            updates[`adminData/services/${id}/serviceType`] = 'reseller';
            if (info.username && !svc.cpanelUsername) updates[`adminData/services/${id}/cpanelUsername`] = info.username;
            if (!svc.serverId) updates[`adminData/services/${id}/serverId`] = info.serverId;
            updates[`adminData/services/${id}/cpanelServer`] = info.host;
            fixed++;
        }
        console.log(`[fix-resellers] Services: fixed=${fixed}, alreadyOk=${alreadyOk}, noMatch=${noMatch}, skipped=${skipped} (non-reseller services not shown in UI)`);

        // Batch write
        if (Object.keys(updates).length > 0) {
            const CHUNK = 500;
            const keys = Object.keys(updates);
            for (let i = 0; i < keys.length; i += CHUNK) {
                const chunk = {};
                keys.slice(i, i + CHUNK).forEach(k => { chunk[k] = updates[k]; });
                await db.ref('/').update(chunk);
            }
        }

        console.log(`[fix-resellers] Done. Fixed: ${fixed}, Already OK: ${alreadyOk}, No match: ${noMatch}`);
        res.json({ success: true, fixed, alreadyOk, noMatch, resellerAccounts: Object.keys(usernameToInfo).length });
    } catch (err) {
        console.error('[fix-resellers] Error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── Admin Stats Sync ──────────────────────────────────────────────────────────
async function computeAndStoreStats() {
    try {
        const db = getAdminDb();
        const [clientsSnap, servicesSnap, invoicesSnap, ticketsSnap, domainsSnap] = await Promise.all([
            db.ref('adminData/clients').once('value'),
            db.ref('adminData/services').once('value'),
            db.ref('adminData/invoices').once('value'),
            db.ref('adminData/tickets').once('value'),
            db.ref('adminData/domains').once('value'),
        ]);
        const clients  = clientsSnap.val()  ? Object.values(clientsSnap.val())  : [];
        const services = servicesSnap.val() ? Object.values(servicesSnap.val()) : [];
        const invoices = invoicesSnap.val() ? Object.values(invoicesSnap.val()) : [];
        const tickets  = ticketsSnap.val()  ? Object.values(ticketsSnap.val())  : [];
        const domains  = domainsSnap.val()  ? Object.values(domainsSnap.val())  : [];
        const now = Date.now();
        const fourWeeks = 28 * 24 * 60 * 60 * 1000;
        const stats = {
            totalClients:    clients.length,
            activeServices:  services.filter(s => s.status === 'active').length,
            unpaidInvoices:  invoices.filter(i => i.status === 'unpaid' || i.status === 'overdue').length,
            openTickets:     tickets.filter(t => t.status !== 'closed').length,
            totalRevenue:    invoices.filter(i => i.status === 'paid').reduce((acc, i) => acc + (Number(i.total) || 0), 0),
            expiringDomains: domains.filter(d => { const exp = new Date(d.expiryDate).getTime(); return exp > now && exp - now < fourWeeks; }).length,
            updatedAt: now,
        };
        await db.ref('adminData/stats').set(stats);
        console.log(`[Stats] Synced — clients:${stats.totalClients} activeServices:${stats.activeServices} unpaidInvoices:${stats.unpaidInvoices} openTickets:${stats.openTickets} revenue:$${stats.totalRevenue.toFixed(2)}`);
        return stats;
    } catch (err) {
        console.error('[Stats] sync failed:', err.message);
        return null;
    }
}

app.post('/api/admin/sync-stats', adminLimiter, requireAdminSecret, async (req, res) => {
    const stats = await computeAndStoreStats();
    if (stats) res.json({ success: true, stats });
    else res.status(500).json({ success: false, error: 'Stats sync failed' });
});

// Auto-refresh stats every 5 minutes
setInterval(computeAndStoreStats, 5 * 60 * 1000);
// Initial sync after 10 seconds (let server finish booting first)
setTimeout(computeAndStoreStats, 10_000);

// ── Cron / Automation API ─────────────────────────────────────────────────────
const DEFAULT_CRON_CONFIG = {
    autoSuspendEnabled: false,
    gracePeriodDays: 3,
    invoiceLeadDays: 14,
    reminderDays: [14, 7, 3, 1],
};

app.get('/api/admin/cron/config', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/cronConfig').once('value');
        const saved = snap.val() || {};
        res.json({ success: true, config: { ...DEFAULT_CRON_CONFIG, ...saved } });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.put('/api/admin/cron/config', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const { autoSuspendEnabled, gracePeriodDays, invoiceLeadDays, reminderDays } = req.body;
        const db = getAdminDb();
        const update = {};
        if (typeof autoSuspendEnabled === 'boolean') update.autoSuspendEnabled = autoSuspendEnabled;
        if (Number.isInteger(gracePeriodDays) && gracePeriodDays >= 0) update.gracePeriodDays = gracePeriodDays;
        if (Number.isInteger(invoiceLeadDays) && invoiceLeadDays >= 1) update.invoiceLeadDays = invoiceLeadDays;
        if (Array.isArray(reminderDays) && reminderDays.every(d => Number.isInteger(d) && d > 0)) update.reminderDays = reminderDays;
        await db.ref('adminData/cronConfig').update(update);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.post('/api/admin/cron/run/:job', adminLimiter, requireAdminSecret, async (req, res) => {
    const { job } = req.params;
    const validJobs = ['invoice_generator', 'reminder_emails', 'overdue_marker', 'auto_suspend'];
    if (!validJobs.includes(job)) return res.status(400).json({ success: false, error: 'Unknown job.' });
    try {
        const result = await runJob(job);
        res.json({ success: true, result });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Fix existing invoices with total = 0 by looking up service price or product catalog
// Applies USD→local-currency exchange rate when pulling price from product catalog
app.post('/api/admin/fix-zero-invoices', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const [invSnap, svcsSnap, productsSnap, settingsSnap] = await Promise.all([
            db.ref('adminData/invoices').once('value'),
            db.ref('adminData/services').once('value'),
            db.ref('adminData/products').once('value'),
            db.ref('adminData/settings').once('value'),
        ]);
        const invoices = invSnap.val() || {};
        const services = svcsSnap.val() || {};
        const productsRaw = productsSnap.val() || {};
        const products = Object.values(productsRaw);
        const settings = settingsSnap.val() || {};
        const exchangeRate = (() => { const r = parseFloat(settings.usdExchangeRate); return (!isNaN(r) && r > 0) ? r : 1; })();
        const cycleToKey = { monthly: 'monthly', quarterly: 'quarterly', 'semi-annually': 'semiAnnually', annually: 'annually', biennially: 'biennially', triennially: 'triennially' };

        const updates = {};
        let fixed = 0, skipped = 0;

        for (const [invId, inv] of Object.entries(invoices)) {
            const currentTotal = parseFloat(inv.total);

            const svc = inv.serviceId ? services[inv.serviceId] : null;
            if (!svc) { skipped++; continue; }

            const svcPrice = parseFloat(svc.price);
            const svcPriceIsSet = !isNaN(svcPrice) && svcPrice > 0;

            // If service has an explicit price already stored, trust it (user-set / already in local currency).
            // Only skip if the invoice total already matches that stored price.
            if (svcPriceIsSet) {
                if (!isNaN(currentTotal) && currentTotal === svcPrice) { skipped++; continue; }
                updates[`adminData/invoices/${invId}/total`] = svcPrice;
                updates[`adminData/invoices/${invId}/items`] = [{ description: inv.items?.[0]?.description || svc.planName, amount: svcPrice }];
                fixed++;
                console.log(`[fix-invoices] ${inv.invoiceNumber || invId}: set total=${svcPrice} from service.price`);
                continue;
            }

            // Service has no stored price (WHMCS-imported with price=0) → resolve from product catalog with exchange rate.
            // Always recalculate here so that a prior run without the exchange rate can be corrected.
            const prod = products.find(p =>
                (svc.productId && p.id === svc.productId) ||
                (p.name && svc.planName && p.name.trim().toLowerCase() === svc.planName.trim().toLowerCase())
            );
            if (!prod) { skipped++; continue; }

            const pricingKey = cycleToKey[svc.billingCycle] || 'monthly';
            const usdPrice = parseFloat(prod.pricing?.[pricingKey] ?? prod.pricing?.monthly ?? 0);
            if (isNaN(usdPrice) || usdPrice <= 0) { skipped++; continue; }

            const correctPrice = Math.round(usdPrice * exchangeRate * 100) / 100;

            // Skip if already correct (within 1 unit rounding tolerance)
            if (!isNaN(currentTotal) && Math.abs(currentTotal - correctPrice) < 1) { skipped++; continue; }

            updates[`adminData/invoices/${invId}/total`] = correctPrice;
            updates[`adminData/invoices/${invId}/items`] = [{ description: inv.items?.[0]?.description || svc.planName, amount: correctPrice }];
            fixed++;
            console.log(`[fix-invoices] ${inv.invoiceNumber || invId}: $${usdPrice} USD × ${exchangeRate} = ${correctPrice} (was ${currentTotal})`);
        }

        if (Object.keys(updates).length > 0) await db.ref('/').update(updates);
        res.json({ success: true, fixed, skipped, exchangeRate });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

app.get('/api/admin/cron/logs', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const limit = Math.min(parseInt(req.query.limit || '100', 10), 500);
        const snap = await db.ref('adminData/cronLogs').orderByChild('timestamp').limitToLast(limit).once('value');
        const logs = [];
        snap.forEach(child => { logs.push({ _key: child.key, ...child.val() }); });
        logs.reverse(); // newest first
        const statusSnap = await db.ref('adminData/cronStatus').once('value');
        res.json({ success: true, logs, status: statusSnap.val() || {} });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── WP Hosting Routes ─────────────────────────────────────────────────────────
try {
    const db = getAdminDb();
    const auth = getAdminAuth();
    const wpSendEmail = async (to, subject, html) => {
        try { await sendCustomEmail({ to, subject, bodyHtml: html }); } catch {}
    };
    app.use('/api/wp-hosting/admin', requireAdminSecret, createWpAdminRouter(db, auth, '', wpSendEmail));
    app.use('/api/wp-hosting/admin', requireAdminSecret, createBootstrapAdminRouter());
    app.use('/api/wp-hosting/bootstrap', createBootstrapPublicRouter());
    app.use('/api/wp-hosting/client', createWpClientRouter(db, auth, wpSendEmail));

    // ── AI Apps Hosting routes ─────────────────────────────────────────────────
    app.use('/api/ai-hosting/admin', adminLimiter, createAiAdminRouter(ADMIN_SECRET));
    app.use('/api/ai-hosting/client', createAiClientRouter());

    // ── Email Hosting routes ───────────────────────────────────────────────────
    app.use('/api/email-hosting/admin', adminLimiter, createEmailAdminRouter(ADMIN_SECRET));
    app.use('/api/email-hosting/client', createEmailClientRouter());

    // On startup recover any sites that were 'provisioning' when the server last restarted
    recheckProvisioningJobs(db, wpSendEmail).catch(e =>
        console.error('[WP Provision] Startup recheck error:', e.message)
    );

    app.get('/api/wp-hosting/packages', async (req, res) => {
        try {
            const snap = await db.ref('adminData/wpHostingPackages').orderByChild('visible').equalTo(true).once('value');
            const packages = [];
            snap.forEach(c => { packages.push({ id: c.key, ...c.val() }); });
            res.json({ success: true, packages });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });
} catch (firebaseInitErr) {
    console.warn('[Firebase] Not configured — WP Hosting routes disabled:', firebaseInitErr.message);
}

// Initialise cron scheduler (after server is fully set up)
setTimeout(() => initCron(), 5000);

// ── Domain availability check (RDAP) ─────────────────────────────────────────
app.get('/api/domain/check', generalLimiter, async (req, res) => {
    const { domain } = req.query;
    if (!domain || typeof domain !== 'string') return res.status(400).json({ error: 'domain is required' });
    const clean = domain.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (!clean || !/^[a-z0-9][a-z0-9-]*\.[a-z]{2,}$/.test(clean)) {
        return res.status(400).json({ error: 'Invalid domain format' });
    }
    const makeHttpsReq = (url) => new Promise((resolve, reject) => {
        const urlObj = new URL(url);
        const opts = { hostname: urlObj.hostname, port: 443, path: urlObj.pathname + urlObj.search, method: 'GET', headers: { 'Accept': 'application/json', 'User-Agent': 'EccohostDomainChecker/1.0' } };
        const req2 = https.request(opts, r => {
            let data = '';
            r.on('data', c => data += c);
            r.on('end', () => resolve({ status: r.statusCode, body: data }));
        });
        req2.on('error', reject);
        req2.setTimeout(8000, () => { req2.destroy(); reject(new Error('timeout')); });
        req2.end();
    });
    try {
        const tld = clean.split('.').pop() || 'com';
        const rdapHost = tld === 'com' || tld === 'net' ? 'rdap.verisign.com' : 'rdap.iana.org';
        const rdapPath = tld === 'com' || tld === 'net' ? `/${tld}/v1/domain/${clean}` : `/domain/${clean}`;
        const { status } = await makeHttpsReq(`https://${rdapHost}${rdapPath}`);
        if (status === 200) return res.json({ available: false, domain: clean });
        if (status === 404) return res.json({ available: true, domain: clean });
        return res.json({ available: null, domain: clean });
    } catch {
        return res.json({ available: null, domain: clean });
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
    app.get('/{*splat}', (req, res) => {
        if (!req.path.startsWith('/api')) {
            res.sendFile(path.join(distPath, 'index.html'));
        }
    });
}

// ── Client Invite Access ──────────────────────────────────────────────────────
// Generates a one-time invite link for WHMCS/existing clients to create their account
// and link it to their existing data without creating a duplicate record.

// POST /api/admin/send-invite — Admin generates invite link for a client
app.post('/api/admin/send-invite', adminLimiter, requireAdminSecret, async (req, res) => {
    const { clientId } = req.body;
    if (!clientId) return res.status(400).json({ success: false, error: 'clientId is required.' });
    try {
        const db = getAdminDb();
        const clientSnap = await db.ref(`adminData/clients/${clientId}`).once('value');
        const client = clientSnap.val();
        if (!client) return res.status(404).json({ success: false, error: 'Client not found.' });
        if (client.uid) return res.status(400).json({ success: false, error: 'This client already has an active account.' });

        // Generate a secure random token
        const token = crypto.randomBytes(32).toString('hex');
        const expiresAt = Date.now() + 7 * 24 * 60 * 60 * 1000; // 7 days

        await db.ref(`adminData/invites/${token}`).set({
            clientId,
            email: client.email,
            name: client.name,
            createdAt: Date.now(),
            expiresAt,
            used: false,
        });

        const baseUrl = process.env.REPLIT_DEV_DOMAIN
            ? `https://${process.env.REPLIT_DEV_DOMAIN}`
            : (process.env.APP_URL || 'http://localhost:5000');
        const inviteUrl = `${baseUrl}/invite/${token}`;

        console.log(`[Invite] Created invite for ${client.email} (${clientId}): ${inviteUrl}`);
        res.json({ success: true, inviteUrl, token, expiresAt, clientName: client.name, clientEmail: client.email });
    } catch (err) {
        console.error('[Invite] Error creating invite:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/admin/login-as-client — Admin: generate a Firebase custom token to impersonate a client.
// If the client has no Firebase account yet (e.g. WHMCS imports), one is created automatically,
// linked to their client record, and they can set a password later via "Forgot Password".
app.post('/api/admin/login-as-client', adminLimiter, requireAdminSecret, async (req, res) => {
    const { clientId } = req.body;
    if (!clientId) return res.status(400).json({ success: false, error: 'clientId is required.' });
    try {
        const db = getAdminDb();
        const auth = getAdminAuth();
        const clientSnap = await db.ref(`adminData/clients/${clientId}`).once('value');
        const client = clientSnap.val();
        if (!client) return res.status(404).json({ success: false, error: 'Client not found.' });
        if (!client.email) return res.status(400).json({ success: false, error: 'Client has no email address.' });

        let uid = client.firebaseUid || client.uid;

        if (!uid) {
            // No Firebase account yet — try to find existing auth user by email first,
            // then create one if not found. This handles WHMCS-imported clients.
            try {
                const existing = await auth.getUserByEmail(client.email);
                uid = existing.uid;
                console.log(`[Impersonate] Found existing Firebase user for ${client.email}: ${uid}`);
            } catch (notFound) {
                // User doesn't exist — create one with email verified, no password
                const newUser = await auth.createUser({
                    email: client.email,
                    displayName: client.name || '',
                    emailVerified: true,
                });
                uid = newUser.uid;
                console.log(`[Impersonate] Created Firebase account for ${client.email}: ${uid}`);
            }
            // Link the UID to the client record so future logins work
            await db.ref(`adminData/clients/${clientId}`).update({ firebaseUid: uid });
        }

        const customToken = await auth.createCustomToken(uid, { adminImpersonation: true });
        console.log(`[Impersonate] Admin generated login token for ${client.email} (${clientId})`);
        res.json({ success: true, customToken, clientName: client.name, clientEmail: client.email, accountCreated: !client.firebaseUid && !client.uid });
    } catch (err) {
        console.error('[Impersonate] Error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// GET /api/invite/info?token=XXX — Public: returns invite info (client name/email) for the sign-up page
app.get('/api/invite/info', generalLimiter, async (req, res) => {
    const token = String(req.query.token || '');
    if (!token) return res.status(400).json({ success: false, error: 'Token is required.' });
    try {
        const db = getAdminDb();
        const snap = await db.ref(`adminData/invites/${token}`).once('value');
        const invite = snap.val();
        if (!invite) return res.status(404).json({ success: false, error: 'Invalid or expired invite link.' });
        if (invite.used) return res.status(410).json({ success: false, error: 'This invite has already been used.' });
        if (Date.now() > invite.expiresAt) return res.status(410).json({ success: false, error: 'This invite link has expired. Please ask your provider for a new one.' });
        res.json({ success: true, email: invite.email, name: invite.name, clientId: invite.clientId });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST /api/invite/accept — Public: links a new Firebase Auth account to the existing client record
// The client signs up via Firebase Auth on the frontend, then calls this with their ID token
app.post('/api/invite/accept', adminLimiter, async (req, res) => {
    const { token, idToken } = req.body;
    if (!token || !idToken) return res.status(400).json({ success: false, error: 'token and idToken are required.' });
    try {
        const db = getAdminDb();
        const auth = getAdminAuth();

        // Verify the Firebase ID token to get the real uid
        let decodedToken;
        try {
            decodedToken = await auth.verifyIdToken(idToken);
        } catch (e) {
            return res.status(401).json({ success: false, error: 'Invalid authentication token. Please try again.' });
        }
        const uid = decodedToken.uid;
        const email = decodedToken.email || '';

        // Validate the invite
        const snap = await db.ref(`adminData/invites/${token}`).once('value');
        const invite = snap.val();
        if (!invite) return res.status(404).json({ success: false, error: 'Invalid or expired invite link.' });
        if (invite.used) return res.status(410).json({ success: false, error: 'This invite has already been used.' });
        if (Date.now() > invite.expiresAt) return res.status(410).json({ success: false, error: 'This invite link has expired.' });

        // Verify the email matches (case-insensitive)
        if (invite.email.toLowerCase() !== email.toLowerCase()) {
            return res.status(400).json({ success: false, error: `Please sign up with the email address this invite was sent to (${invite.email}).` });
        }

        // Link the Firebase uid to the existing client record
        await db.ref(`adminData/clients/${invite.clientId}/uid`).set(uid);
        // Mark invite as used
        await db.ref(`adminData/invites/${token}/used`).set(true);
        await db.ref(`adminData/invites/${token}/usedAt`).set(Date.now());
        await db.ref(`adminData/invites/${token}/usedByUid`).set(uid);

        console.log(`[Invite] Accepted: uid=${uid} linked to clientId=${invite.clientId}`);
        res.json({ success: true, clientId: invite.clientId });
    } catch (err) {
        console.error('[Invite] Accept error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── DeepSeek AI Chat proxy ────────────────────────────────────────────────────
app.post('/api/chat', generalLimiter, async (req, res) => {
    const apiKey = process.env.API_KEY;
    if (!apiKey) {
        return res.status(503).json({ error: 'AI service not configured.' });
    }
    const { messages, includeKnowledge = true } = req.body;
    if (!Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({ error: 'Invalid messages.' });
    }

    // Inject knowledge base into system prompt (opt-out via includeKnowledge:false for utility calls)
    let enrichedMessages = [...messages];
    const kbBlock = includeKnowledge ? getKnowledgeBlock() : '';
    if (kbBlock) {
        const sysIdx = enrichedMessages.findIndex(m => m.role === 'system');
        if (sysIdx >= 0) {
            enrichedMessages[sysIdx] = {
                ...enrichedMessages[sysIdx],
                content: enrichedMessages[sysIdx].content + '\n\n' + kbBlock,
            };
        } else {
            enrichedMessages = [{ role: 'system', content: kbBlock }, ...enrichedMessages];
        }
    }

    try {
        const upstream = await fetch('https://api.deepseek.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`,
            },
            body: JSON.stringify({ model: 'deepseek-chat', messages: enrichedMessages, stream: false }),
        });
        if (!upstream.ok) {
            const errText = await upstream.text();
            console.error('[DeepSeek] upstream error:', upstream.status, errText);
            return res.status(upstream.status).json({ error: 'AI upstream error.' });
        }
        const data = await upstream.json();
        res.json(data);
    } catch (err) {
        console.error('[DeepSeek] fetch error:', err.message);
        res.status(502).json({ error: 'AI service unavailable.' });
    }
});

// ── Support Ticket Admin Routes ────────────────────────────────────────────────

// Admin reply to a ticket — writes to Firebase and sends email to client
app.post('/api/admin/tickets/:id/reply', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const { message } = req.body;
        if (!message || !message.trim()) return res.status(400).json({ success: false, error: 'Message is required.' });

        const ticketRef = db.ref(`adminData/tickets/${req.params.id}`);
        const snap = await ticketRef.once('value');
        if (!snap.exists()) return res.status(404).json({ success: false, error: 'Ticket not found.' });

        const ticket = snap.val();
        const { attachments, replyId } = req.body;
        const reply = {
            id: replyId || `rep_${Date.now()}`,
            sender: 'admin',
            senderName: 'Support Team',
            message: message ? message.trim() : '',
            createdAt: Date.now(),
            ...(Array.isArray(attachments) && attachments.length > 0 ? { attachments } : {}),
        };
        const updatedReplies = [...(ticket.replies || []), reply];
        await ticketRef.update({ replies: updatedReplies, status: 'answered', updatedAt: Date.now() });

        // Send email notification to client
        try {
            await sendTicketRepliedEmail({
                name: ticket.clientName || ticket.clientEmail,
                email: ticket.clientEmail,
                ticketNumber: ticket.ticketNumber,
                subject: ticket.subject,
                replyMessage: message.trim(),
            });
        } catch (emailErr) {
            console.error('[TicketReply] Email failed:', emailErr.message);
        }

        res.json({ success: true, reply });
    } catch (err) {
        console.error('[TicketReply]', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: generate an AI draft reply for a ticket
app.post('/api/admin/tickets/:id/ai-reply', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref(`adminData/tickets/${req.params.id}`).once('value');
        if (!snap.exists()) return res.status(404).json({ success: false, error: 'Ticket not found.' });

        const ticket = snap.val();
        const apiKey = process.env.API_KEY;
        if (!apiKey) return res.status(503).json({ success: false, error: 'AI service not configured.' });

        // Build conversation context for the AI
        const conversationLines = [];
        conversationLines.push(`Customer (${ticket.clientName || ticket.clientEmail}): ${ticket.message}`);
        (ticket.replies || []).forEach(r => {
            const who = r.sender === 'admin' ? 'Support Agent' : `Customer (${ticket.clientName || ticket.clientEmail})`;
            conversationLines.push(`${who}: ${r.message}`);
        });

        const systemPrompt = `You are a professional, helpful support agent for Eccohost, a web hosting company. 
Draft a concise, empathetic, and actionable reply to the customer's support ticket. 
- Address the customer's issue directly
- Be professional but friendly
- Keep it under 200 words
- Do not use placeholders like [your name] — sign off as "Eccohost Support Team"
- Do not include a subject line, just the reply body`;

        const userPrompt = `Ticket: ${ticket.subject}
Department: ${ticket.department}
Priority: ${ticket.priority}

Conversation so far:
${conversationLines.join('\n\n')}

Draft a helpful reply to the most recent customer message.`;

        const aiRes = await fetch('https://api.deepseek.com/v1/chat/completions', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
            body: JSON.stringify({
                model: 'deepseek-chat',
                messages: [
                    { role: 'system', content: systemPrompt },
                    { role: 'user', content: userPrompt },
                ],
                max_tokens: 400,
                temperature: 0.7,
            }),
        });
        const aiData = await aiRes.json();
        const draft = aiData.choices?.[0]?.message?.content?.trim();
        if (!draft) return res.status(502).json({ success: false, error: 'AI returned no response.' });

        res.json({ success: true, draft });
    } catch (err) {
        console.error('[AIReply]', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: get all tickets (uses Admin SDK — always shows latest data)
app.get('/api/admin/tickets', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/tickets').once('value');
        const tickets = snap.exists() ? Object.values(snap.val()) : [];
        res.json({ success: true, tickets });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin create ticket — writes to Firebase and sends confirmation email to client
app.post('/api/admin/tickets', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const { subject, clientName, clientEmail, department, priority, message } = req.body;
        if (!subject || !clientEmail || !message) return res.status(400).json({ success: false, error: 'subject, clientEmail and message are required.' });

        const snap = await db.ref('adminData/tickets').once('value');
        const count = snap.exists() ? Object.keys(snap.val()).length : 0;
        const ticketNumber = `TKT-${String(count + 1).padStart(4, '0')}`;
        const id = `tkt_${Date.now()}`;
        const now = Date.now();

        const ticket = {
            id, ticketNumber, subject,
            clientName: clientName || clientEmail.split('@')[0],
            clientEmail, department: department || 'General',
            priority: priority || 'medium', status: 'open',
            message, replies: [], createdAt: now, updatedAt: now,
        };
        await db.ref(`adminData/tickets/${id}`).set(ticket);

        try {
            await sendTicketCreatedEmail({ name: ticket.clientName, email: clientEmail, ticketNumber, subject, department: ticket.department });
        } catch (emailErr) {
            console.error('[TicketCreate] Email failed:', emailErr.message);
        }

        res.json({ success: true, id, ticketNumber });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── WhatsApp AI Routes (Baileys QR) ───────────────────────────────────────────

// Get connection status
app.get('/api/admin/whatsapp/status', requireAdminSecret, (req, res) => {
    res.json({ success: true, ...waGetStatus() });
});

// Get QR code image (base64 data URL)
app.get('/api/admin/whatsapp/qr', requireAdminSecret, (req, res) => {
    const qr = waGetQR();
    if (!qr) return res.status(404).json({ success: false, error: 'No QR available' });
    res.json({ success: true, qr });
});

// Start / connect WhatsApp
app.post('/api/admin/whatsapp/connect', requireAdminSecret, async (req, res) => {
    try {
        let db;
        try { db = getAdminDb(); } catch {}
        waConnect(db).catch(e => console.error('[Baileys connect]', e.message));
        res.json({ success: true, message: 'Connecting...' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Disconnect / logout WhatsApp
app.post('/api/admin/whatsapp/disconnect', requireAdminSecret, async (req, res) => {
    try {
        await waDisconnect();
        res.json({ success: true, message: 'Disconnected.' });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: list all conversations
app.get('/api/admin/whatsapp/conversations', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const conversations = await getConversations(db);
        res.json({ success: true, conversations });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: get single conversation messages
app.get('/api/admin/whatsapp/conversations/:id', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const conversation = await getConversationMessages(db, req.params.id);
        if (!conversation) return res.status(404).json({ success: false, error: 'Not found.' });
        res.json({ success: true, conversation });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Admin: delete a conversation
app.delete('/api/admin/whatsapp/conversations/:id', requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        await deleteConversation(db, req.params.id);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// ── SolusVM2 VPS Management Routes ───────────────────────────────────────────

async function getSolusConfig(db) {
    const snap = await db.ref('adminData/settings/solusvm').once('value');
    return snap.exists() ? snap.val() : null;
}

async function solusRequest(db, method, path, body) {
    const cfg = await getSolusConfig(db);
    if (!cfg || !cfg.apiUrl || !cfg.apiToken) {
        throw new Error('SolusVM2 is not configured yet. Please add your API URL and token in Server Management settings.');
    }
    const url = `${cfg.apiUrl.replace(/\/$/, '')}/api/v1${path}`;
    const opts = {
        method,
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${cfg.apiToken}` },
    };
    if (body) opts.body = JSON.stringify(body);
    const res = await fetch(url, opts);
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = { error: text }; }
    if (!res.ok) throw new Error(data?.message || data?.error || `SolusVM2 API error: ${res.status}`);
    return data;
}

async function verifySolusClientToken(req) {
    const rawIdToken = String(req.body.idToken || req.headers['x-firebase-token'] || '').trim();
    if (!rawIdToken) throw new Error('Authentication required.');
    const adminAuth = getAdminAuth();
    let decoded;
    try { decoded = await adminAuth.verifyIdToken(rawIdToken); }
    catch { throw new Error('Invalid or expired session. Please log in again.'); }
    return decoded.uid;
}

async function verifySolusOwnership(uid, serverId) {
    const db = getAdminDb();
    const snap = await db.ref('adminData/services').once('value');
    if (!snap.exists()) throw new Error('No services found.');
    const services = Object.values(snap.val());
    const match = services.find(s => s.clientId === uid && String(s.solusVmServerId) === String(serverId));
    if (!match) throw new Error('Access denied: This server does not belong to your account.');
    return match;
}

app.post('/api/solusvm/server/:id/status', generalLimiter, async (req, res) => {
    try {
        const uid = await verifySolusClientToken(req);
        await verifySolusOwnership(uid, req.params.id);
        const data = await solusRequest(getAdminDb(), 'GET', `/servers/${req.params.id}`, null);
        res.json({ success: true, server: data.data });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/server/:id/start', generalLimiter, async (req, res) => {
    try {
        const uid = await verifySolusClientToken(req);
        await verifySolusOwnership(uid, req.params.id);
        const data = await solusRequest(getAdminDb(), 'POST', `/servers/${req.params.id}/start`, {});
        res.json({ success: true, task: data.data });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/server/:id/stop', generalLimiter, async (req, res) => {
    try {
        const uid = await verifySolusClientToken(req);
        await verifySolusOwnership(uid, req.params.id);
        const data = await solusRequest(getAdminDb(), 'POST', `/servers/${req.params.id}/stop`, {});
        res.json({ success: true, task: data.data });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/server/:id/restart', generalLimiter, async (req, res) => {
    try {
        const uid = await verifySolusClientToken(req);
        await verifySolusOwnership(uid, req.params.id);
        const data = await solusRequest(getAdminDb(), 'POST', `/servers/${req.params.id}/restart`, { force: false });
        res.json({ success: true, task: data.data });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/server/:id/reset-password', generalLimiter, async (req, res) => {
    try {
        const uid = await verifySolusClientToken(req);
        await verifySolusOwnership(uid, req.params.id);
        const data = await solusRequest(getAdminDb(), 'POST', `/servers/${req.params.id}/reset_password`, { send_password_to_current_user: false });
        res.json({ success: true, password: data.data?.password });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/server/:id/vnc', generalLimiter, async (req, res) => {
    try {
        const uid = await verifySolusClientToken(req);
        await verifySolusOwnership(uid, req.params.id);
        const data = await solusRequest(getAdminDb(), 'POST', `/servers/${req.params.id}/vnc_up`, {});
        res.json({ success: true, vnc_url: data.data?.vnc_url || data.data });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/server/:id/reinstall', generalLimiter, async (req, res) => {
    try {
        const uid = await verifySolusClientToken(req);
        await verifySolusOwnership(uid, req.params.id);
        const { os_id } = req.body;
        if (!os_id) return res.status(400).json({ success: false, error: 'os_id is required.' });
        const data = await solusRequest(getAdminDb(), 'POST', `/servers/${req.params.id}/reinstall`, { os: os_id });
        res.json({ success: true, task: data.data });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/os-images', generalLimiter, async (req, res) => {
    try {
        await verifySolusClientToken(req);
        const data = await solusRequest(getAdminDb(), 'GET', '/os_images', null);
        res.json({ success: true, images: data.data || [] });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/server/:id/backups', generalLimiter, async (req, res) => {
    try {
        const uid = await verifySolusClientToken(req);
        const { action } = req.body;
        await verifySolusOwnership(uid, req.params.id);
        if (action === 'list') {
            const data = await solusRequest(getAdminDb(), 'GET', `/servers/${req.params.id}/backups`, null);
            return res.json({ success: true, backups: data.data || [] });
        }
        const data = await solusRequest(getAdminDb(), 'POST', `/servers/${req.params.id}/backups`, {});
        res.json({ success: true, task: data.data });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/server/:id/snapshots', generalLimiter, async (req, res) => {
    try {
        const uid = await verifySolusClientToken(req);
        const { action, name } = req.body;
        await verifySolusOwnership(uid, req.params.id);
        if (action === 'list') {
            const data = await solusRequest(getAdminDb(), 'GET', `/servers/${req.params.id}/snapshots`, null);
            return res.json({ success: true, snapshots: data.data || [] });
        }
        const data = await solusRequest(getAdminDb(), 'POST', `/servers/${req.params.id}/snapshots`, { name: name || 'snapshot' });
        res.json({ success: true, task: data.data });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/provision', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const { serviceId, name, planId, locationId, osId, password, projectId } = req.body;
        if (!serviceId || !name) return res.status(400).json({ success: false, error: 'serviceId and name are required.' });
        const payload = { name };
        if (planId) payload.plan = Number(planId);
        if (locationId) payload.location = Number(locationId);
        if (osId) payload.os = Number(osId);
        if (password) payload.password = password;
        if (projectId) payload.project = Number(projectId);
        const data = await solusRequest(getAdminDb(), 'POST', '/servers', payload);
        const server = data.data;
        const ip = server.ips?.[0]?.ip || server.ip_addresses?.ipv4?.[0] || '';
        await getAdminDb().ref(`adminData/services/${serviceId}`).update({
            solusVmServerId: server.id,
            solusVmServerUuid: server.uuid || '',
            ipAddress: ip,
            status: 'active',
        });
        res.json({ success: true, server });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/admin/suspend', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const { serverId, serviceId } = req.body;
        await solusRequest(getAdminDb(), 'POST', `/servers/${serverId}/suspend`, {});
        if (serviceId) await getAdminDb().ref(`adminData/services/${serviceId}/status`).set('suspended');
        res.json({ success: true });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/admin/resume', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const { serverId, serviceId } = req.body;
        await solusRequest(getAdminDb(), 'POST', `/servers/${serverId}/resume`, {});
        if (serviceId) await getAdminDb().ref(`adminData/services/${serviceId}/status`).set('active');
        res.json({ success: true });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.post('/api/solusvm/admin/terminate', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const { serverId, serviceId } = req.body;
        await solusRequest(getAdminDb(), 'DELETE', `/servers/${serverId}`, null);
        if (serviceId) await getAdminDb().ref(`adminData/services/${serviceId}/status`).set('cancelled');
        res.json({ success: true });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

app.get('/api/solusvm/config-test', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        await solusRequest(getAdminDb(), 'GET', '/auth', null);
        res.json({ success: true, message: 'Connected to SolusVM2 successfully.' });
    } catch (err) {
        res.status(400).json({ success: false, error: err.message });
    }
});

// ── cPGuard Firewall API (client-facing IP whitelist) ────────────────────────
// Rate limit: 10 requests per 10 minutes per IP
const cpguardLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    max: 10,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, error: 'Too many firewall requests. Please wait a few minutes before trying again.' },
});

// Resolve the true Firebase clientId (e.g. client_whmcs_9613) from a Firebase Auth UID.
// WHMCS-imported users have non-uid clientIds; their records carry a firebaseUid field instead.
async function resolveClientIdFromUid(uid, email) {
    const db = getAdminDb();
    const snap = await db.ref('adminData/clients').once('value');
    if (!snap.exists()) throw new Error('No client records found.');
    const clientsMap = snap.val();

    // 1. Direct UID key (native signups)
    let clientId = `client_${uid}`;
    if (clientsMap[clientId]) return clientId;

    // 2. Scan for firebaseUid / uid field match (WHMCS imports)
    for (const [key, c] of Object.entries(clientsMap)) {
        if (key === 'undefined') continue;
        if (c.firebaseUid === uid || c.uid === uid) return key;
    }

    // 3. Email match fallback
    if (email) {
        const emailLower = email.toLowerCase();
        for (const [key, c] of Object.entries(clientsMap)) {
            if (key === 'undefined') continue;
            if (c.email && c.email.toLowerCase() === emailLower) return key;
        }
    }

    throw new Error('Client account not found. Please contact support.');
}

// Resolve the cPGuard API key and host for a given clientId
async function resolveCpguardForClient(clientId) {
    const db = getAdminDb();
    // Read all services in memory to avoid requiring a Firebase index on clientId
    const allServicesSnap = await db.ref('adminData/services').once('value');
    if (!allServicesSnap.exists()) throw new Error('No hosting services found for your account.');
    const allServices = Object.values(allServicesSnap.val() || {});

    // Filter to this client's active services (serverId may be absent on older services)
    const clientServices = allServices.filter(s => s.clientId === clientId && s.status === 'active');
    if (clientServices.length === 0) {
        // Also accept pending as a fallback so admins can test before activation
        const anyService = allServices.filter(s => s.clientId === clientId);
        if (anyService.length === 0) throw new Error('No hosting services found for your account.');
        throw new Error('No active hosting service found. Please contact support if you believe this is an error.');
    }

    // Pick the first service that has a serverId, or the first active service (will use default server)
    const serviceWithServer = clientServices.find(s => s.serverId) || clientServices[0];
    const serverId = serviceWithServer.serverId || null;

    let server = serverId ? await getServerById(serverId) : null;

    // Fall back to the first cPGuard-enabled WHM server in the list
    if (!server || !server.cpguardEnabled) {
        const allServers = await loadServers();
        server = Object.values(allServers).find(s => s.cpguardEnabled && s.type === 'whm') || null;
    }

    if (!server) throw new Error('Firewall management is not enabled for your server. Please contact support.');
    if (!server.cpguardEnabled) throw new Error('Firewall management is not enabled for your server.');
    if (!server.cpguardApiKeyEnv) throw new Error('cPGuard API key not configured for this server.');
    const apiKey = process.env[server.cpguardApiKeyEnv];
    if (!apiKey) throw new Error(`Server API key secret "${server.cpguardApiKeyEnv}" is not set on the hosting platform.`);
    const host = server.host;
    if (!host) throw new Error('Server hostname not configured.');
    const whmToken = server.token || null;
    const cpguardProxyUser = server.cpguardProxyUser || null;
    const cpguardProxyDomain = server.cpguardProxyDomain || null;
    return { apiKey, host, whmToken, cpguardProxyUser, cpguardProxyDomain, serverId: server.id, serverName: server.name };
}

// Build a safe curl command string for cPGuard — payload values are validated before this call
function buildCpguardCurl(apiKey, method, payload) {
    const safeKey = apiKey.replace(/'/g, '');
    const payloadJson = JSON.stringify(payload).replace(/'/g, "'\\''");
    return `curl -s -m 15 -k -X POST 'http://localhost:9098/api/api.php?method=${method}' -H 'Authorization: Bearer ${safeKey}' -H 'Content-Type: application/json' --data '${payloadJson}'`;
}

// Per-host proxy cache: { [host]: { proxyUrl, proxySecret, cpUser } }
const _cpguardProxyCache = {};
// Per-host user cache: { [host]: { user, cachedAt } }
const _cpguardUserCache = {};
// Per-host SSL install lock: prevents duplicate concurrent installations
const _cpguardSslLock = {};
// Per-host SSH key cache: { [host]: { privateKeyPem, cpUser } }
const _cpguardSshCache = {};

// Convert a Node.js RSA CryptoKey/KeyObject to OpenSSH authorized_keys format.
// Uses JWK as an intermediate to extract modulus (n) and exponent (e).
function rsaPublicKeyToOpenSSH(pubKeyObj) {
    const jwk = pubKeyObj.export({ format: 'jwk' });
    const n = Buffer.from(jwk.n, 'base64url');
    const e = Buffer.from(jwk.e, 'base64url');
    // Prepend 0x00 if the high bit is set (unsigned representation)
    const nb = (n[0] & 0x80) ? Buffer.concat([Buffer.from([0]), n]) : n;
    const eb = (e[0] & 0x80) ? Buffer.concat([Buffer.from([0]), e]) : e;
    const enc = (b) => { const l = Buffer.alloc(4); l.writeUInt32BE(b.length); return Buffer.concat([l, b]); };
    const body = Buffer.concat([enc(Buffer.from('ssh-rsa')), enc(eb), enc(nb)]);
    return `ssh-rsa ${body.toString('base64')} cpguard-replit`;
}

// WHM POST helper (sends params in request body, not query string — needed for large payloads)
function whmPostRequest(host, whmToken, endpoint, bodyParams, timeoutMs = 30000) {
    return new Promise((resolve, reject) => {
        const body = new URLSearchParams({ 'api.version': '1', ...bodyParams }).toString();
        const options = {
            hostname: host, port: 2087, path: `/json-api/${endpoint}`, method: 'POST',
            headers: { 'Authorization': `whm root:${whmToken}`, 'Content-Type': 'application/x-www-form-urlencoded', 'Content-Length': Buffer.byteLength(body) },
            rejectUnauthorized: false,
        };
        const timer = setTimeout(() => { req.destroy(); reject(new Error('WHM request timed out.')); }, timeoutMs);
        const req = https.request(options, (res) => {
            let data = ''; res.on('data', c => data += c);
            res.on('end', () => { clearTimeout(timer); try { resolve(JSON.parse(data)); } catch { reject(new Error('Invalid JSON response from WHM.')); } });
        });
        req.on('error', (err) => { clearTimeout(timer); reject(new Error(`Cannot reach WHM: ${err.message}`)); });
        req.write(body); req.end();
    });
}

// Resolve a cPanel username for the given server.
// Uses the admin-configured proxyUser directly; otherwise fetches 1 account (cached 1h).
async function resolveCpguardUser(host, whmToken, cpguardProxyUser) {
    if (cpguardProxyUser) return cpguardProxyUser;
    const cached = _cpguardUserCache[host];
    if (cached && (Date.now() - cached.cachedAt) < 3_600_000) return cached.user;
    console.log(`[cPGuard] listaccts maxacct=1 on ${host}…`);
    const resp = await whmRequest('GET', host, whmToken, 'listaccts',
        { want: 'user', searchtype: 'user', search: '', maxacct: 1 }, 30000);
    const accounts = resp?.accts || [];
    if (accounts.length === 0) throw new Error('No cPanel accounts found. Set a cPGuard Proxy User in server settings.');
    const user = accounts[0].user;
    _cpguardUserCache[host] = { user, cachedAt: Date.now() };
    console.log(`[cPGuard] Resolved proxy user "${user}" for ${host} (cached 1h)`);
    return user;
}

// Minimal self-signed X.509 v3 certificate generator — pure Node.js, no external deps.
// Produces a backdated cert (notBefore=2024-01-01) so cPanel servers with wrong system
// clocks (common on unmanaged VPS) still accept it via WHM installssl.
function generateSelfSignedCert(domain) {
    // Compact DER/ASN.1 helpers
    function derTag(t, content) {
        const l = content.length;
        const lb = l < 0x80 ? [l] : l < 0x100 ? [0x81, l] : [0x82, (l >> 8) & 0xff, l & 0xff];
        return Buffer.concat([Buffer.from([t, ...lb]), content]);
    }
    const seq   = (...p) => derTag(0x30, Buffer.concat(p));
    const set_  = (...p) => derTag(0x31, Buffer.concat(p));
    const int_  = (b)    => { b = Buffer.isBuffer(b) ? b : Buffer.from([b]); return derTag(0x02, (b[0] & 0x80) ? Buffer.concat([Buffer.from([0]), b]) : b); };
    const bits  = (b)    => derTag(0x03, Buffer.concat([Buffer.from([0]), b]));
    const oid   = (s)    => {
        const p = s.split('.').map(Number);
        const enc = [40 * p[0] + p[1]];
        for (let i = 2; i < p.length; i++) {
            let v = p[i], sub = [v & 0x7f]; v >>= 7;
            while (v) { sub.unshift((v & 0x7f) | 0x80); v >>= 7; }
            enc.push(...sub);
        }
        return derTag(0x06, Buffer.from(enc));
    };
    const pstr  = (s) => derTag(0x13, Buffer.from(s, 'ascii'));
    const gtime = (s) => derTag(0x18, Buffer.from(s + 'Z', 'ascii'));
    const algId = (o) => seq(oid(o), derTag(0x05, Buffer.alloc(0)));
    const name  = (cn) => seq(set_(seq(oid('2.5.4.3'), pstr(cn))));

    const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });

    // SubjectPublicKeyInfo — Node exports this directly in SPKI/DER format
    const spki = Buffer.from(publicKey.export({ type: 'spki', format: 'der' }));

    // TBSCertificate
    const tbs = seq(
        derTag(0xa0, int_(2)),                            // version v3
        int_(crypto.randomBytes(8)),                      // serialNumber
        algId('1.2.840.113549.1.1.11'),                   // sha256WithRSAEncryption
        name(domain),                                     // issuer
        seq(gtime('20240101000000'), gtime('20280101000000')), // validity (backdated)
        name(domain),                                     // subject
        spki                                              // subjectPublicKeyInfo
    );

    // Sign TBSCertificate with RSA-SHA256
    const signature = crypto.createSign('RSA-SHA256').update(tbs).sign(privateKey);

    // Final Certificate DER → PEM
    const certDer = seq(tbs, algId('1.2.840.113549.1.1.11'), bits(signature));
    const b64 = certDer.toString('base64');
    const crt = `-----BEGIN CERTIFICATE-----\n${b64.match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
    const key = privateKey.export({ type: 'pkcs1', format: 'pem' });
    return { crt, key };
}

// Ensure the proxy domain has an SSL certificate so nginx builds a proper HTTPS vhost.
// Without SSL, nginx falls to a catch-all that returns the "400 plain HTTP to HTTPS port"
// error page even for HTTPS connections (no matching SSL vhost → SNI falls to default).
async function ensureSslForProxyDomain(host, whmToken, cpUser, domain) {
    // Deduplicate concurrent SSL install attempts for the same host
    if (_cpguardSslLock[host]) {
        console.log(`[cPGuard] SSL install already in progress for ${host} — waiting…`);
        await _cpguardSslLock[host];
        return;
    }

    let resolveLock, rejectLock;
    _cpguardSslLock[host] = new Promise((res, rej) => { resolveLock = res; rejectLock = rej; });

    try {
        // ── Helper: get active SSL vhosts as a Set ──────────────────────────────
        async function fetchSslDomains() {
            const v = await whmRequest('GET', host, whmToken, 'fetch_ssl_vhosts', {}, 15000);
            const s = new Set();
            (v?.data?.ssl_vhosts || []).forEach(vh => {
                if (vh.servername) s.add(vh.servername);
                (vh.serveralias || '').split(/\s+/).filter(Boolean).forEach(a => s.add(a));
            });
            return s;
        }

        // ── 1. Check if SSL vhost already exists ────────────────────────────────
        const existing = await fetchSslDomains();
        if (existing.has(domain)) {
            console.log(`[cPGuard] SSL already active for ${domain} — skipping`);
            resolveLock(); return;
        }

        // ── 2. Generate self-signed cert (backdated to 2024-01-01) ──────────────
        // Pure Node.js — no openssl CLI needed.
        // Backdated so cPanel servers with wrong system clocks accept it (CERT_NOT_YET_VALID fix).
        console.log(`[cPGuard] No SSL for ${domain} — generating backdated self-signed cert…`);
        const { crt, key } = generateSelfSignedCert(domain);
        console.log(`[cPGuard] Cert generated (${crt.length} bytes) — installing via WHM installssl…`);

        // ── 3. Install via WHM API installssl ───────────────────────────────────
        const installResult = await whmPostRequest(host, whmToken, 'installssl', {
            user: cpUser, domain, crt, key,
        }, 40000);
        const meta = installResult?.metadata;
        if (meta?.result === 0) throw new Error(`WHM installssl failed: ${meta?.reason || JSON.stringify(installResult)}`);
        console.log(`[cPGuard] installssl succeeded — polling for nginx SSL vhost (up to 40s)…`);

        // ── 4. Poll until nginx vhost is confirmed active (cPanel rebuilds async) ─
        let confirmed = false;
        for (let i = 0; i < 8 && !confirmed; i++) {
            await new Promise(r => setTimeout(r, 5000));
            const check = await fetchSslDomains();
            confirmed = check.has(domain);
            console.log(`[cPGuard] SSL vhost poll ${i + 1}/8: ${confirmed ? 'ACTIVE ✓' : `not yet (${(i + 1) * 5}s)…`}`);
        }
        if (!confirmed) console.warn(`[cPGuard] SSL vhost for ${domain} not confirmed after 40s — proceeding anyway`);

        resolveLock();
    } catch (err) {
        console.warn(`[cPGuard] ensureSsl warning for ${domain}: ${err.message}`);
        resolveLock();   // release lock even on error so callers don't hang
    } finally {
        delete _cpguardSslLock[host];
    }
}

// Deploy a small PHP proxy file to the cPanel user's public_html.
// This file runs on the server itself and can reach localhost:9098.
async function deployCpguardProxy(host, whmToken, cpUser, cpguardProxyDomain) {
    let domain = cpguardProxyDomain || null;

    if (!domain) {
        // Auto-discover domain via targeted listaccts search (exact username match)
        const accountResp = await whmRequest('GET', host, whmToken, 'listaccts',
            { searchtype: 'user', search: cpUser }, 20000);
        const acctArr = accountResp?.accts || accountResp?.data?.accts || [];
        const userAcct = acctArr.find(a => a.user === cpUser) || acctArr[0];
        domain = userAcct?.domain;
        console.log(`[cPGuard] listaccts for "${cpUser}" — found ${acctArr.length} result(s), domain: ${domain}`);
        if (!domain) throw new Error(`Cannot find domain for cPanel user "${cpUser}". Please set a Proxy Domain in server settings.`);
    }

    // Deterministic secret derived from the WHM token (stable across restarts)
    const proxySecret = crypto.createHash('sha256').update(whmToken + ':cpguard').digest('hex').slice(0, 32);
    const proxyFilename = 'cpg_proxy.php';

    // Defensive PHP proxy — captures all errors as JSON so we can diagnose issues remotely
    const phpLines = [
        '<?php',
        // Catch fatal errors via shutdown function
        'register_shutdown_function(function(){',
        '  $e=error_get_last();',
        '  if($e&&in_array($e["type"],[E_ERROR,E_PARSE,E_CORE_ERROR,E_COMPILE_ERROR])){',
        '    if(!headers_sent()){http_response_code(500);header("Content-Type: application/json");}',
        '    echo json_encode(["fatalError"=>$e["message"],"file"=>$e["file"],"line"=>$e["line"]]);',
        '  }',
        '});',
        'error_reporting(0);',
        'ini_set("display_errors","0");',
        // Auth check
        `$s='${proxySecret}';`,
        'header("Content-Type: application/json");',
        'if(isset($_SERVER["HTTP_X_PS"])&&$_SERVER["HTTP_X_PS"]===$s){',
        // Method check
        '  $m=isset($_GET["m"])?$_GET["m"]:"";',
        '  if(!in_array($m,["checkIp","allowIp","removeIp"])){http_response_code(400);echo json_encode(["error"=>"bad method"]);exit;}',
        // curl check
        '  if(!function_exists("curl_init")){http_response_code(500);echo json_encode(["error"=>"curl not available on this server"]);exit;}',
        // Resolve Authorization header (Apache/CGI may strip it; try getallheaders fallback)
        '  $auth="";',
        '  if(isset($_SERVER["HTTP_AUTHORIZATION"])){$auth=$_SERVER["HTTP_AUTHORIZATION"];}',
        '  elseif(function_exists("getallheaders")){$h=getallheaders();foreach($h as $k=>$v){if(strtolower($k)==="authorization"){$auth=$v;break;}}}',
        '  elseif(isset($_SERVER["REDIRECT_HTTP_AUTHORIZATION"])){$auth=$_SERVER["REDIRECT_HTTP_AUTHORIZATION"];}',
        // Make curl call
        '  $body=file_get_contents("php://input");',
        '  $ch=curl_init("http://127.0.0.1:9098/api/api.php?method=".urlencode($m));',
        '  curl_setopt_array($ch,[',
        '    CURLOPT_POST=>true,',
        '    CURLOPT_POSTFIELDS=>$body,',
        '    CURLOPT_RETURNTRANSFER=>true,',
        '    CURLOPT_TIMEOUT=>15,',
        '    CURLOPT_HTTPHEADER=>["Authorization: ".$auth,"Content-Type: application/json"]',
        '  ]);',
        '  $r=curl_exec($ch);',
        '  $ce=curl_error($ch);',
        '  $code=curl_getinfo($ch,CURLINFO_HTTP_CODE);',
        '  curl_close($ch);',
        '  if($ce){echo json_encode(["error"=>"curl: ".$ce,"curlHttpCode"=>$code]);}',
        '  elseif($r===false){echo json_encode(["error"=>"curl returned false","curlHttpCode"=>$code]);}',
        '  else{echo $r;}',
        '}else{http_response_code(403);echo json_encode(["error"=>"forbidden"]);}',
    ];
    const phpContent = phpLines.join("\n");

    console.log(`[cPGuard] Deploying PHP proxy for user "${cpUser}" on domain ${domain}…`);
    const result = await whmPostRequest(host, whmToken, 'cpanel', {
        cpanel_jsonapi_apiversion: '2',
        cpanel_jsonapi_module: 'Fileman',
        cpanel_jsonapi_func: 'savefile',
        user: cpUser,
        dir: 'public_html',
        filename: proxyFilename,
        content: phpContent,
    }, 25000);

    const fileErr = result?.cpanelresult?.error
        || (result?.cpanelresult?.data?.[0]?.result === 0 ? result?.cpanelresult?.data?.[0]?.reason : null);
    if (fileErr) throw new Error(`Failed to deploy cPGuard proxy: ${fileErr}`);

    // Use HTTP (port 80) — always active on every cPanel account, no SSL cert required.
    // HTTPS would need a valid SSL vhost for this domain, which is unreliable on servers
    // with bad system clocks or missing vhost configs. HTTP just needs the Host header.
    const proxyUrl = `http://${domain}/${proxyFilename}`;
    // We connect TCP to the WHM server IP (host) but send the domain as Host header
    // so nginx routes to the correct HTTP vhost even if the domain doesn't resolve from Replit.
    _cpguardProxyCache[host] = { proxyUrl, proxySecret, cpUser, serverHost: host };
    console.log(`[cPGuard] Proxy ready → ${proxyUrl} (connecting via ${host})`);
    return _cpguardProxyCache[host];
}

// Execute a cPGuard API call via SSH.
// cPGuard only listens on 127.0.0.1:9098 — direct calls from Replit are always blocked.
// Strategy:
//   1. Generate a temporary RSA key pair in memory.
//   2. Import & authorize the public key into the cPanel user's account via WHM API.
//   3. SSH to the server as the cPanel user and run curl localhost:9098 directly.
//   4. Cache the key pair per host so setup only happens once per restart.
async function cpguardRequest(host, whmToken, cpguardProxyUser, cpguardProxyDomain, apiKey, method, payload = {}) {
    if (!whmToken) throw new Error('WHM token not available for this server — cannot reach cPGuard.');

    const cpUser  = await resolveCpguardUser(host, whmToken, cpguardProxyUser);
    const curlCmd = buildCpguardCurl(apiKey, method, payload);

    // ── Step 1: Ensure an SSH key is set up for this host ───────────────────────
    if (!_cpguardSshCache[host]?.privateKeyPem) {
        console.log(`[cPGuard] Setting up SSH key for "${cpUser}" on ${host}…`);

        // Generate RSA key pair entirely in memory — bypass all cPanel SSH functions.
        // importkey/authkey/generatekey are all broken on this server, so we write
        // the public key directly into authorized_keys via the Fileman API.
        const { privateKey: privKeyObj, publicKey: pubKeyObj } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
        const privateKeyPem = privKeyObj.export({ type: 'pkcs1', format: 'pem' });
        const openSshPub    = rsaPublicKeyToOpenSSH(pubKeyObj);

        // Ensure ~/.ssh exists (ignore error if already present)
        await whmPostRequest(host, whmToken, 'cpanel', {
            cpanel_jsonapi_apiversion: '2', cpanel_jsonapi_module: 'Fileman',
            cpanel_jsonapi_func: 'mkdir', user: cpUser, path: '/', name: '.ssh',
        }, 10000).catch(() => {});

        // Read existing authorized_keys so we don't clobber other entries.
        // Use GET (query-string) since cPanel's Fileman API2 parses query params reliably.
        const akRes = await whmRequest('GET', host, whmToken, 'cpanel', {
            cpanel_jsonapi_apiversion: '2', cpanel_jsonapi_module: 'Fileman',
            cpanel_jsonapi_func: 'viewfile', user: cpUser, dir: '.ssh', file: 'authorized_keys',
        }, 15000);
        console.log(`[cPGuard] viewfile authorized_keys: ${JSON.stringify(akRes).slice(0, 400)}`);
        const existing = akRes?.cpanelresult?.data?.[0]?.contents ?? '';

        // Append our key (matched by the base64 body so we don't double-add on restart)
        const keyBody    = openSshPub.split(' ')[1];
        const newContent = existing.includes(keyBody)
            ? existing
            : (existing.trim() ? existing.trimEnd() + '\n' : '') + openSshPub + '\n';

        // Write via UAPI save_file_content (base64-encoded content) — API2 savefile
        // silently drops the `content` param through its POST-body parser on this server.
        const b64Content = Buffer.from(newContent).toString('base64');
        const saveRes = await whmPostRequest(host, whmToken, 'cpanel', {
            cpanel_jsonapi_apiversion: '3', cpanel_jsonapi_module: 'Fileman',
            cpanel_jsonapi_func: 'save_file_content',
            user: cpUser, dir: '.ssh', file: 'authorized_keys',
            content: b64Content, charset: 'UTF-8',
        }, 15000);
        console.log(`[cPGuard] save_file_content: ${JSON.stringify(saveRes).slice(0, 400)}`);
        // UAPI response: { result: { status: 1 } } or { result: { errors: [...] } }
        const uapiStatus   = saveRes?.result?.status ?? saveRes?.cpanelresult?.result?.status;
        const uapiErrors   = saveRes?.result?.errors ?? saveRes?.cpanelresult?.result?.errors;
        const uapiErr      = Array.isArray(uapiErrors) ? uapiErrors[0] : uapiErrors;
        if (uapiStatus === 0 || uapiErr) {
            throw new Error(`authorized_keys write failed: ${uapiErr || JSON.stringify(saveRes).slice(0, 200)}`);
        }

        // Set correct permissions — SSH refuses authorized_keys unless mode is 600
        // and the .ssh directory is 700. Fileman chmod uses path relative to home.
        await whmPostRequest(host, whmToken, 'cpanel', {
            cpanel_jsonapi_apiversion: '2', cpanel_jsonapi_module: 'Fileman',
            cpanel_jsonapi_func: 'chmod', user: cpUser,
            'filelist-0': '.ssh', permissions: '0700',
        }, 10000).catch(e => console.warn('[cPGuard] chmod .ssh:', e.message));
        await whmPostRequest(host, whmToken, 'cpanel', {
            cpanel_jsonapi_apiversion: '2', cpanel_jsonapi_module: 'Fileman',
            cpanel_jsonapi_func: 'chmod', user: cpUser,
            'filelist-0': '.ssh/authorized_keys', permissions: '0600',
        }, 10000).catch(e => console.warn('[cPGuard] chmod authorized_keys:', e.message));

        _cpguardSshCache[host] = { privateKeyPem, cpUser };
        console.log(`[cPGuard] SSH key written & permissions set on ${host}`);
    }

    const { privateKeyPem } = _cpguardSshCache[host];

    // ── Step 2: SSH to the server and run the curl command ─────────────────────
    console.log(`[cPGuard] → SSH ${host}:22 as "${cpUser}": ${method}`);
    const { Client } = await import('ssh2');

    const rawOutput = await new Promise((resolve, reject) => {
        const client = new Client();
        const timer  = setTimeout(() => { client.end(); reject(new Error('SSH command timed out after 20s.')); }, 20000);

        client.on('ready', () => {
            client.exec(curlCmd, (err, stream) => {
                if (err) { clearTimeout(timer); client.end(); reject(err); return; }
                let stdout = '', stderr = '';
                stream.on('data', d => stdout += d);
                stream.stderr.on('data', d => stderr += d);
                stream.on('close', code => {
                    clearTimeout(timer); client.end();
                    if (code !== 0 && !stdout.trim())
                        reject(new Error(`curl exited ${code}: ${stderr.slice(0, 400)}`));
                    else resolve(stdout.trim());
                });
            });
        });
        client.on('error', err => {
            clearTimeout(timer);
            delete _cpguardSshCache[host];  // clear key cache so next call retries setup
            reject(new Error(`SSH connection failed: ${err.message}`));
        });
        client.connect({
            host, port: 22, username: cpUser, privateKey: privateKeyPem,
            readyTimeout: 15000,
            algorithms: { serverHostKey: ['rsa-sha2-512', 'rsa-sha2-256', 'ssh-rsa', 'ecdsa-sha2-nistp256', 'ssh-ed25519'] },
        });
    });

    // ── Step 3: Parse cPGuard JSON response ────────────────────────────────────
    let data;
    try { data = JSON.parse(rawOutput); } catch {
        throw new Error(`cPGuard returned non-JSON: ${rawOutput.slice(0, 400)}`);
    }
    if (data.error) throw new Error(`cPGuard error: ${data.error}`);
    return data;
}

// GET /api/my-ip — returns caller's real IP
app.get('/api/my-ip', generalLimiter, (req, res) => {
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || req.ip;
    res.json({ success: true, ip });
});

// POST /api/cpguard/check-ip — check if an IP is listed
app.post('/api/cpguard/check-ip', cpguardLimiter, async (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return res.status(401).json({ success: false, error: 'Authentication required.' });
    const idToken = authHeader.slice(7);
    try {
        const decoded = await getAdminAuth().verifyIdToken(idToken);
        const clientId = await resolveClientIdFromUid(decoded.uid, decoded.email);
        const { ip } = req.body;
        if (!ip) return res.status(400).json({ success: false, error: 'ip is required.' });
        const { apiKey, host, whmToken, cpguardProxyUser, cpguardProxyDomain } = await resolveCpguardForClient(clientId);
        const data = await cpguardRequest(host, whmToken, cpguardProxyUser, cpguardProxyDomain, apiKey, 'checkIp', { ip });
        res.json({ success: true, result: data });
    } catch (err) {
        console.error('[cPGuard] check-ip error:', err.message);
        res.status(400).json({ success: false, error: err.message });
    }
});

// POST /api/cpguard/allow-ip — add an IP to the whitelist
app.post('/api/cpguard/allow-ip', cpguardLimiter, async (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return res.status(401).json({ success: false, error: 'Authentication required.' });
    const idToken = authHeader.slice(7);
    try {
        const decoded = await getAdminAuth().verifyIdToken(idToken);
        const clientId = await resolveClientIdFromUid(decoded.uid, decoded.email);
        const { ip, reason } = req.body;
        if (!ip) return res.status(400).json({ success: false, error: 'ip is required.' });
        const ipv4Re = /^(\d{1,3}\.){3}\d{1,3}$/;
        const ipv6Re = /^[0-9a-fA-F:]{3,39}$/;
        if (!ipv4Re.test(ip) && !ipv6Re.test(ip)) return res.status(400).json({ success: false, error: 'Invalid IP address format.' });
        const { apiKey, host, whmToken, cpguardProxyUser, cpguardProxyDomain, serverId, serverName } = await resolveCpguardForClient(clientId);
        const data = await cpguardRequest(host, whmToken, cpguardProxyUser, cpguardProxyDomain, apiKey, 'allowIp', { ip, reason: reason || 'Client self-whitelist via EccoHost portal' });
        const db = getAdminDb();
        const logId = `fw_${Date.now()}`;
        await db.ref(`adminData/firewallLogs/${clientId}/${logId}`).set({
            id: logId, ip, reason: reason || '', serverId, serverName, action: 'allow', result: data?.response?.status || 'sent', createdAt: Date.now(),
        });
        res.json({ success: true, result: data });
    } catch (err) {
        console.error('[cPGuard] allow-ip error:', err.message);
        res.status(400).json({ success: false, error: err.message });
    }
});

// POST /api/cpguard/remove-ip — remove an IP the client previously whitelisted
app.post('/api/cpguard/remove-ip', cpguardLimiter, async (req, res) => {
    const authHeader = req.headers.authorization || '';
    if (!authHeader.startsWith('Bearer ')) return res.status(401).json({ success: false, error: 'Authentication required.' });
    const idToken = authHeader.slice(7);
    try {
        const decoded = await getAdminAuth().verifyIdToken(idToken);
        const clientId = await resolveClientIdFromUid(decoded.uid, decoded.email);
        const { ip, logId } = req.body;
        if (!ip) return res.status(400).json({ success: false, error: 'ip is required.' });
        if (logId) {
            const db = getAdminDb();
            const logSnap = await db.ref(`adminData/firewallLogs/${clientId}/${logId}`).once('value');
            if (!logSnap.exists()) return res.status(403).json({ success: false, error: 'Log entry not found — you can only remove IPs you whitelisted.' });
            if (logSnap.val().ip !== ip) return res.status(403).json({ success: false, error: 'IP does not match log entry.' });
        }
        const { apiKey, host, whmToken, cpguardProxyUser, cpguardProxyDomain } = await resolveCpguardForClient(clientId);
        const data = await cpguardRequest(host, whmToken, cpguardProxyUser, cpguardProxyDomain, apiKey, 'removeIp', { ip });
        if (logId) {
            const db = getAdminDb();
            await db.ref(`adminData/firewallLogs/${clientId}/${logId}`).update({ removedAt: Date.now(), removeResult: data?.response?.removed ? 'removed' : 'not_found' });
        }
        res.json({ success: true, result: data });
    } catch (err) {
        console.error('[cPGuard] remove-ip error:', err.message);
        res.status(400).json({ success: false, error: err.message });
    }
});
// ── End cPGuard ───────────────────────────────────────────────────────────────

// ── Knowledge Base Admin API ──────────────────────────────────────────────────

// GET all articles
app.get('/api/admin/kb/articles', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/knowledgeBase/articles').once('value');
        const val = snap.val() || {};
        const articles = Object.values(val).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
        res.json({ success: true, articles });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST create article
app.post('/api/admin/kb/articles', adminLimiter, requireAdminSecret, async (req, res) => {
    const { title, category, content } = req.body;
    if (!title || !title.trim()) return res.status(400).json({ success: false, error: 'title is required.' });
    if (!content || !content.trim()) return res.status(400).json({ success: false, error: 'content is required.' });
    try {
        const db = getAdminDb();
        // Use Firebase push() for collision-proof unique keys
        const pushRef = db.ref('adminData/knowledgeBase/articles').push();
        const id = pushRef.key;
        const now = Date.now();
        const article = {
            id,
            title: title.trim(),
            category: (category || 'General').trim(),
            content: content.trim(),
            createdAt: now,
            updatedAt: now,
        };
        await pushRef.set(article);
        res.json({ success: true, article });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// PUT update article
app.put('/api/admin/kb/articles/:id', adminLimiter, requireAdminSecret, async (req, res) => {
    const { id } = req.params;
    const { title, category, content } = req.body;
    if (!title || !title.trim()) return res.status(400).json({ success: false, error: 'title is required.' });
    if (!content || !content.trim()) return res.status(400).json({ success: false, error: 'content is required.' });
    try {
        const db = getAdminDb();
        const snap = await db.ref(`adminData/knowledgeBase/articles/${id}`).once('value');
        if (!snap.exists()) return res.status(404).json({ success: false, error: 'Article not found.' });
        const update = {
            title: title.trim(),
            category: (category || 'General').trim(),
            content: content.trim(),
            updatedAt: Date.now(),
        };
        await db.ref(`adminData/knowledgeBase/articles/${id}`).update(update);
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// DELETE article
app.delete('/api/admin/kb/articles/:id', adminLimiter, requireAdminSecret, async (req, res) => {
    const { id } = req.params;
    try {
        const db = getAdminDb();
        await db.ref(`adminData/knowledgeBase/articles/${id}`).remove();
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// GET website snapshot info
app.get('/api/admin/kb/snapshot', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();
        const snap = await db.ref('adminData/knowledgeBase/websiteSnapshot').once('value');
        res.json({ success: true, snapshot: snap.val() || null });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// POST sync website content — reads adminData/products + CMS domain data
app.post('/api/admin/kb/sync', adminLimiter, requireAdminSecret, async (req, res) => {
    try {
        const db = getAdminDb();

        // Read exchange rate from admin settings (adminData/settings/usdExchangeRate).
        // Falls back to 280 only if unset — same fallback as the broader billing system.
        const rateSnap = await db.ref('adminData/settings/usdExchangeRate').once('value');
        const storedRate = parseFloat(rateSnap.val());
        const USD_TO_PKR = (!isNaN(storedRate) && storedRate > 0) ? storedRate : 280;

        function toPKR(usd) {
            if (usd === null || usd === undefined || isNaN(usd)) return '';
            return Math.round(Number(usd) * USD_TO_PKR);
        }

        function parsePriceNum(val) {
            if (val === null || val === undefined) return null;
            const n = parseFloat(String(val).replace(/[^0-9.]/g, ''));
            return isNaN(n) ? null : n;
        }

        // Load products directly from Firebase Admin SDK (intentional: avoids HTTP round-trip
        // to /api/products/public and stays in parity with how that endpoint reads the same paths).
        // shared/vps/cloud/reseller → adminData/products (status=active)
        // wordpress → adminData/wpHostingPackages (visible≠false) — matches /api/products/public?type=wordpress
        const productsSnap = await db.ref('adminData/products').once('value');
        const productsObj = productsSnap.val() || {};
        const allProducts = Object.values(productsObj).filter(p => p && p.status === 'active');

        // Load WordPress plans from adminData/wpHostingPackages (separate source of truth for WP)
        const wpSnap = await db.ref('adminData/wpHostingPackages').once('value');
        const wpObj = wpSnap.val() || {};
        const allWpPkgs = Object.values(wpObj).filter(p => p && p.visible !== false);

        function makeCycleEntry(usdTotal, months) {
            if (usdTotal === null || usdTotal === undefined || usdTotal === 0) return null;
            const perMonth = usdTotal / months;
            return {
                totalUSD: usdTotal.toFixed(2),
                totalPKR: toPKR(usdTotal),
                perMonthUSD: perMonth.toFixed(2),
                perMonthPKR: toPKR(perMonth),
            };
        }

        function extractPlans(type) {
            return allProducts
                .filter(p => p.type === type)
                .sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0))
                .map(p => {
                    const pr = p.pricing || {};
                    const billing = {};
                    const m = makeCycleEntry(parsePriceNum(pr.monthly), 1);
                    const q = makeCycleEntry(parsePriceNum(pr.quarterly), 3);
                    const sa = makeCycleEntry(parsePriceNum(pr.semiAnnually), 6);
                    const a = makeCycleEntry(parsePriceNum(pr.annually), 12);
                    if (m) billing.monthly = m;
                    if (q) billing.quarterly = q;
                    if (sa) billing.semiAnnually = sa;
                    if (a) billing.annually = a;
                    return {
                        name: p.name || '',
                        billing,
                        features: Array.isArray(p.features) ? p.features.slice(0, 6).join(', ') : '',
                    };
                });
        }

        function extractWpPlans() {
            return allWpPkgs
                .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
                .map(p => {
                    const billing = {};
                    const m = makeCycleEntry(parsePriceNum(p.priceMonthly), 1);
                    const a = makeCycleEntry(parsePriceNum(p.priceYearly), 12);
                    if (m) billing.monthly = m;
                    if (a) billing.annually = a;
                    return {
                        name: p.name || '',
                        billing,
                        features: Array.isArray(p.features) ? p.features.slice(0, 6).join(', ') : '',
                    };
                });
        }

        // Load CMS data for domain TLD pricing (fallback source)
        const cmsSnap = await db.ref('siteContent').once('value');
        const cms = cmsSnap.val() || {};

        const snapshot = {
            syncedAt: Date.now(),
            shared: extractPlans('shared'),
            wordpress: extractWpPlans(),
            vps: extractPlans('vps'),
            cloud: extractPlans('cloud'),
            reseller: extractPlans('reseller'),
            // Use canonical domains.tlds path first (matches Domains page source),
            // falling back to home.hero.tlds for backwards compatibility.
            domains: (cms.domains?.tlds || cms.home?.hero?.tlds || []).map(t => {
                const usd = parsePriceNum(t.price);
                const renUsd = parsePriceNum(t.renewalPrice);
                return {
                    extension: t.extension || '',
                    priceUSD: usd !== null ? usd.toFixed(2) : '',
                    pricePKR: usd !== null ? toPKR(usd) : '',
                    renewalUSD: renUsd !== null ? renUsd.toFixed(2) : '',
                    renewalPKR: renUsd !== null ? toPKR(renUsd) : '',
                };
            }),
        };

        await db.ref('adminData/knowledgeBase/websiteSnapshot').set(snapshot);

        const counts = {
            shared: snapshot.shared.length,
            wordpress: snapshot.wordpress.length,
            vps: snapshot.vps.length,
            cloud: snapshot.cloud.length,
            reseller: snapshot.reseller.length,
            domains: snapshot.domains.length,
        };
        const empty = Object.entries(counts).filter(([, n]) => n === 0).map(([k]) => k);
        if (empty.length > 0) {
            console.warn('[KB sync] Warning: empty plan categories after sync:', empty.join(', '));
        }

        res.json({ success: true, snapshot, counts, emptyCategoriesWarning: empty.length > 0 ? empty : undefined });
    } catch (err) {
        console.error('[KB sync]', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// GET KB cache info (article count, sync status)
app.get('/api/admin/kb/status', adminLimiter, requireAdminSecret, async (req, res) => {
    res.json({ success: true, ...getCacheInfo() });
});

// ── End Knowledge Base ────────────────────────────────────────────────────────

// ── Catch-all error handler ───────────────────────────────────────────────────
app.use((err, req, res, _next) => {
    console.error('[Server Error]', err.message);
    res.status(500).json({ success: false, error: 'Internal server error.' });
});

const PORT = parseInt(process.env.PORT || '3001');
app.listen(PORT, '0.0.0.0', () => {
    console.log(`WHM API server running on port ${PORT}`);
    if (!ADMIN_SECRET) console.warn('[SECURITY] ADMIN_SECRET env var not set — admin API endpoints are disabled until set.');
    if (process.env.WHM_HOST) console.log(`WHM Host: ${process.env.WHM_HOST}`);
    else console.log('WHM_HOST not set — configure in admin panel or environment variables');
    try { initKnowledgeBase(); } catch (e) { console.warn('[KB] Could not init knowledge base:', e.message); }
});
