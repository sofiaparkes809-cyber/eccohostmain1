import express from 'express';
import cors from 'cors';
import https from 'https';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(express.json());

// --- Server-side WHM config (saved by admin, never exposed to browser) ---
const CONFIG_FILE = path.join(__dirname, 'whm-config.json');
let savedConfig = { host: '', token: '', defaultPackage: '', defaultNameservers: '' };
try {
    if (fs.existsSync(CONFIG_FILE)) savedConfig = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
} catch {}

// Save config endpoint — called by admin dashboard
app.post('/api/whm/config', (req, res) => {
    const { host, token, defaultPackage, defaultNameservers } = req.body;
    if (!host || !token) return res.status(400).json({ success: false, error: 'host and token are required.' });
    savedConfig = { host: host.trim(), token: token.trim(), defaultPackage: defaultPackage || '', defaultNameservers: defaultNameservers || '' };
    try {
        fs.writeFileSync(CONFIG_FILE, JSON.stringify(savedConfig, null, 2));
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: 'Failed to save config to disk: ' + err.message });
    }
});

// --- WHM API Helper ---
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
            headers: {
                'Authorization': `whm root:${token}`,
            },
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
            reject(new Error(`WHM request timed out after ${timeoutMs / 1000}s. The server may be slow or the operation is taking longer than expected.`));
        }, timeoutMs);

        req.on('response', () => clearTimeout(timer));
        req.on('error', (err) => { clearTimeout(timer); reject(new Error(`Cannot reach WHM server: ${err.message}`)); });
        req.end();
    });
}

function getWhmConfig(req) {
    const host = process.env.WHM_HOST || savedConfig.host || req.headers['x-whm-host'] || '';
    const token = process.env.WHM_TOKEN || savedConfig.token || req.headers['x-whm-token'] || '';
    return { host: host.trim(), token: token.trim() };
}

function getServerConfig() {
    return {
        host: process.env.WHM_HOST || savedConfig.host || '',
        token: process.env.WHM_TOKEN || savedConfig.token || '',
    };
}

// --- WHM API v1 Response Helpers ---
// With api.version=1, all responses are wrapped: { metadata: { result, reason }, data: {...} }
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
function whmData(r) {
    return r?.data ?? r;
}

// --- WHM API Routes ---

// Test connection
app.get('/api/whm/test', async (req, res) => {
    const { host, token } = getWhmConfig(req);
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM host and API token are required. Configure them in the WHM / cPanel tab.' });
    try {
        const result = await whmRequest('GET', host, token, 'version');
        console.log('[WHM] version:', JSON.stringify(result).slice(0, 300));
        if (!whmOk(result)) {
            return res.status(403).json({ success: false, error: whmReason(result) || 'Authentication failed.' });
        }
        const d = whmData(result);
        res.json({ success: true, version: d?.version || d?.cpanelversion || 'Connected', host });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// List available packages
app.get('/api/whm/packages', async (req, res) => {
    const { host, token } = getWhmConfig(req);
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    try {
        const result = await whmRequest('GET', host, token, 'listpkgs');
        console.log('[WHM] listpkgs:', JSON.stringify(result).slice(0, 300));
        const d = whmData(result);
        const pkgList = d?.package || d?.pkg || [];
        const packages = pkgList.map(p => p.name || p).filter(Boolean);
        res.json({ success: true, packages });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// List all cPanel accounts on server
app.get('/api/whm/accounts', async (req, res) => {
    const { host, token } = getWhmConfig(req);
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    try {
        const result = await whmRequest('GET', host, token, 'listaccts');
        const d = whmData(result);
        const acctList = d?.acct || [];
        const accounts = acctList.map(a => ({
            user: a.user, domain: a.domain, plan: a.plan,
            suspended: a.suspended === 1 || a.suspended === '1',
            diskused: a.diskused, disklimit: a.disklimit, email: a.email,
        }));
        res.json({ success: true, accounts });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Provision (create) a new cPanel account
app.post('/api/whm/provision', async (req, res) => {
    const { host, token } = getWhmConfig(req);
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured. Enter your WHM host and API token in the WHM / cPanel tab first.' });

    const { domain, username, password, email, packageName } = req.body;
    if (!domain || !username || !password) return res.status(400).json({ success: false, error: 'domain, username, and password are required.' });

    const cleanUsername = username.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 8);

    try {
        const params = {
            domain,
            username: cleanUsername,
            password,
            contactemail: email || '',
            ip: 'n',
            cgi: 1,
            frontpage: 0,
        };
        if (packageName) params.plan = packageName;

        console.log(`[WHM] Provisioning: domain=${domain}, user=${cleanUsername}, server=${host}`);
        const result = await whmRequest('GET', host, token, 'createacct', params, 120000);
        console.log('[WHM] createacct response:', JSON.stringify(result).slice(0, 600));

        if (whmOk(result)) {
            console.log(`[WHM] Account created: ${cleanUsername}`);
            res.json({ success: true, username: cleanUsername, password, domain, server: host });
        } else {
            const errMsg = whmReason(result) || JSON.stringify(result).slice(0, 200);
            console.error('[WHM] createacct failed:', errMsg);
            res.status(500).json({ success: false, error: errMsg });
        }
    } catch (err) {
        console.error('[WHM] Provision error:', err.message);
        res.status(500).json({ success: false, error: err.message });
    }
});

// Generate cPanel auto-login URL (uses server-side credentials only — safe for client browsers)
app.get('/api/whm/autologin', async (req, res) => {
    const { host, token } = getServerConfig();
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM server not configured. Contact your administrator.' });

    const { username } = req.query;
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });

    try {
        const result = await whmRequest('GET', host, token, 'create_user_session', {
            user: username,
            service: 'cpaneld',
        });
        console.log('[WHM] create_user_session:', JSON.stringify(result).slice(0, 300));
        const url = whmData(result)?.url;
        if (url) {
            res.json({ success: true, url });
        } else {
            res.status(500).json({ success: false, error: whmReason(result) || 'Could not create cPanel session.' });
        }
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Suspend cPanel account
app.post('/api/whm/suspend', async (req, res) => {
    const { host, token } = getWhmConfig(req);
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const { username, reason } = req.body;
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    try {
        const result = await whmRequest('GET', host, token, 'suspendacct', { user: username, reason: reason || 'Suspended by admin' });
        if (!whmOk(result)) return res.status(500).json({ success: false, error: whmReason(result) });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Unsuspend cPanel account
app.post('/api/whm/unsuspend', async (req, res) => {
    const { host, token } = getWhmConfig(req);
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const { username } = req.body;
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    try {
        const result = await whmRequest('GET', host, token, 'unsuspendacct', { user: username });
        if (!whmOk(result)) return res.status(500).json({ success: false, error: whmReason(result) });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Terminate/remove cPanel account
app.post('/api/whm/terminate', async (req, res) => {
    const { host, token } = getWhmConfig(req);
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const { username } = req.body;
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    try {
        const result = await whmRequest('GET', host, token, 'removeacct', { user: username });
        if (!whmOk(result)) return res.status(500).json({ success: false, error: whmReason(result) });
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// Get account details
app.get('/api/whm/account', async (req, res) => {
    const { host, token } = getWhmConfig(req);
    if (!host || !token) return res.status(400).json({ success: false, error: 'WHM not configured.' });
    const { username } = req.query;
    if (!username) return res.status(400).json({ success: false, error: 'username is required.' });
    try {
        const result = await whmRequest('GET', host, token, 'accountsummary', { user: username });
        const acct = (whmData(result)?.acct || [])[0];
        if (acct) {
            res.json({ success: true, account: { user: acct.user, domain: acct.domain, plan: acct.plan, diskused: acct.diskused, disklimit: acct.disklimit, suspended: acct.suspended === 1 } });
        } else {
            res.status(404).json({ success: false, error: 'Account not found.' });
        }
    } catch (err) {
        res.status(500).json({ success: false, error: err.message });
    }
});

// --- Promo Code validation (server-side so unauthenticated order page can access) ---
const PROMO_FILE = path.join(__dirname, 'promo-codes.json');
let promoCodes = {};
try {
    if (fs.existsSync(PROMO_FILE)) promoCodes = JSON.parse(fs.readFileSync(PROMO_FILE, 'utf8'));
} catch {}

// Sync endpoint — called by admin whenever promo codes change
app.post('/api/promo/sync', (req, res) => {
    const codes = req.body;
    if (!codes || typeof codes !== 'object') return res.status(400).json({ success: false, error: 'Invalid payload' });
    promoCodes = codes;
    try {
        fs.writeFileSync(PROMO_FILE, JSON.stringify(promoCodes, null, 2));
        res.json({ success: true });
    } catch (err) {
        res.status(500).json({ success: false, error: String(err.message) });
    }
});

// Validate endpoint — called by order wizard (no auth required)
app.get('/api/promo/validate', (req, res) => {
    const code = (req.query.code || '').toString().toUpperCase().trim();
    if (!code) return res.status(400).json({ valid: false, error: 'Code is required' });
    const promo = promoCodes[code];
    if (!promo) return res.json({ valid: false, error: 'Invalid promo code.' });
    if (!promo.active) return res.json({ valid: false, error: 'This promo code is no longer active.' });
    if (promo.maxUses && promo.usedCount >= promo.maxUses) return res.json({ valid: false, error: 'This promo code has reached its maximum uses.' });
    if (promo.expiresAt && new Date(promo.expiresAt) < new Date()) return res.json({ valid: false, error: 'This promo code has expired.' });
    res.json({ valid: true, type: promo.type, value: promo.value, description: promo.description || '' });
});

// --- Bank Transfer Config (server-side so unauthenticated order page can access) ---
const BANK_CONFIG_FILE = path.join(__dirname, 'bank-config.json');
let bankConfigData = null;
try {
    if (fs.existsSync(BANK_CONFIG_FILE)) bankConfigData = JSON.parse(fs.readFileSync(BANK_CONFIG_FILE, 'utf8'));
} catch {}

app.post('/api/bank-config/sync', (req, res) => {
    const config = req.body;
    if (!config || typeof config !== 'object') return res.status(400).json({ success: false });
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

// Health check
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', whmConfigured: !!(process.env.WHM_HOST && process.env.WHM_TOKEN) });
});

// Serve Vite build in production
if (process.env.NODE_ENV === 'production') {
    const distPath = path.join(__dirname, '../dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
        if (!req.path.startsWith('/api')) {
            res.sendFile(path.join(distPath, 'index.html'));
        }
    });
}

const PORT = parseInt(process.env.PORT || '3001');
app.listen(PORT, '0.0.0.0', () => {
    console.log(`WHM API server running on port ${PORT}`);
    if (process.env.WHM_HOST) console.log(`WHM Host: ${process.env.WHM_HOST}`);
    else console.log('WHM_HOST not set — configure in admin panel or environment variables');
});
