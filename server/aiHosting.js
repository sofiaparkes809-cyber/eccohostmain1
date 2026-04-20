import { Router } from 'express';
import { getAdminAuth, getAdminDb } from './firebaseAdmin.js';
import crypto from 'crypto';

// ── Helpers ───────────────────────────────────────────────────────────────────

function genId(prefix = '') {
    return prefix + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

async function dispatchJob(db, serverId, command, payload) {
    const jobId = genId('aijob_');
    const job = {
        jobId, serverId, command, payload,
        status: 'pending',
        createdAt: new Date().toISOString(),
        result: null,
        completedAt: null,
    };
    await db.ref(`adminData/agentJobs/${jobId}`).set(job);
    return jobId;
}

function waitForJob(db, jobId, timeoutMs = 600000) {
    return new Promise((resolve, reject) => {
        const ref = db.ref(`adminData/agentJobs/${jobId}`);
        const timer = setTimeout(() => {
            ref.off('value');
            reject(new Error('Job timed out'));
        }, timeoutMs);
        ref.on('value', snap => {
            const job = snap.val();
            if (!job) return;
            if (job.status === 'done' || job.status === 'error' || job.status === 'cancelled') {
                clearTimeout(timer);
                ref.off('value');
                resolve(job);
            }
        });
    });
}

// Find the next free port on an AI server by checking all sites on it
async function allocatePort(db, serverId, startPort = 40000) {
    const snap = await db.ref('adminData/aiSites').orderByChild('serverId').equalTo(serverId).once('value');
    const usedPorts = new Set();
    snap.forEach(c => {
        const site = c.val();
        if (site.apps) {
            Object.values(site.apps).forEach(app => {
                if (app.port) usedPorts.add(Number(app.port));
            });
        }
    });
    let port = startPort;
    while (usedPorts.has(port)) port++;
    return port;
}

function requireAuth(adminAuth) {
    return async (req, res, next) => {
        const token = req.headers['authorization']?.replace('Bearer ', '');
        if (!token) return res.status(401).json({ success: false, error: 'Unauthorized' });
        try {
            req.user = await adminAuth.verifyIdToken(token);
            next();
        } catch {
            return res.status(401).json({ success: false, error: 'Invalid token' });
        }
    };
}

function requireAdminSecret(adminSecret) {
    return (req, res, next) => {
        if (!adminSecret) return res.status(500).json({ success: false, error: 'Admin secret not configured' });
        if (req.headers['x-admin-secret'] !== adminSecret) return res.status(401).json({ success: false, error: 'Unauthorized' });
        next();
    };
}

async function resolveClientFromReq(db, req) {
    const uid = req.user?.uid;
    if (!uid) return null;
    const snap = await db.ref('adminData/clients').orderByChild('firebaseUid').equalTo(uid).limitToFirst(1).once('value');
    let client = null;
    snap.forEach(c => { client = { id: c.key, ...c.val() }; });
    return client;
}

// ── Admin Router ──────────────────────────────────────────────────────────────

export function createAdminRouter(adminSecret) {
    const router = Router();
    const guard = requireAdminSecret(adminSecret);

    // ── Plans ──────────────────────────────────────────────────────────────────

    router.get('/plans', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref('adminData/aiPlans').once('value');
            const plans = [];
            snap.forEach(c => plans.push({ id: c.key, ...c.val() }));
            res.json({ success: true, plans });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/plans', guard, async (req, res) => {
        const { id, name, ramGB, cpu, diskGB, price, maxSites = 1, allowedApps = ['n8n', 'openwebui'] } = req.body;
        if (!name || !ramGB || !diskGB || price == null) return res.status(400).json({ success: false, error: 'name, ramGB, diskGB, price required' });
        try {
            const db = getAdminDb();
            const planId = id || genId('aiplan_');
            const plan = { name, ramGB: Number(ramGB), cpu: Number(cpu) || 1, diskGB: Number(diskGB), price: Number(price), maxSites: Number(maxSites), allowedApps, updatedAt: new Date().toISOString() };
            await db.ref(`adminData/aiPlans/${planId}`).set({ id: planId, ...plan });
            res.json({ success: true, id: planId });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.delete('/plans/:id', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/aiPlans/${req.params.id}`).remove();
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ── AI Servers ─────────────────────────────────────────────────────────────

    router.get('/servers', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref('adminData/aiServers').once('value');
            const servers = [];
            snap.forEach(c => servers.push({ id: c.key, ...c.val() }));
            // Merge heartbeat info from wpServers (agent uses that path)
            for (const srv of servers) {
                const hb = await db.ref(`adminData/wpServers/${srv.serverId}`).once('value');
                if (hb.exists()) {
                    const h = hb.val();
                    srv.agentStatus = h.agentStatus || 'unknown';
                    srv.lastSeen = h.lastSeen || null;
                }
            }
            res.json({ success: true, servers });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/servers', guard, async (req, res) => {
        const { id, name, ip, serverId, location = '' } = req.body;
        if (!name || !ip || !serverId) return res.status(400).json({ success: false, error: 'name, ip, serverId required' });
        try {
            const db = getAdminDb();
            const srvId = id || genId('aisrv_');
            const server = { id: srvId, name, ip, serverId, location, createdAt: new Date().toISOString() };
            await db.ref(`adminData/aiServers/${srvId}`).set(server);
            res.json({ success: true, id: srvId });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.delete('/servers/:id', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/aiServers/${req.params.id}`).remove();
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ── Sites ──────────────────────────────────────────────────────────────────

    router.get('/sites', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref('adminData/aiSites').once('value');
            const sites = [];
            snap.forEach(c => sites.push({ id: c.key, ...c.val() }));
            res.json({ success: true, sites });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/sites', guard, async (req, res) => {
        const { clientId, clientName, clientEmail, domain, planId, serverId, appsToInstall = [] } = req.body;
        if (!clientId || !domain || !planId || !serverId) {
            return res.status(400).json({ success: false, error: 'clientId, domain, planId, serverId required' });
        }
        try {
            const db = getAdminDb();

            // Validate server exists
            const srvSnap = await db.ref(`adminData/aiServers`).orderByChild('serverId').equalTo(serverId).limitToFirst(1).once('value');
            let serverRecord = null;
            srvSnap.forEach(c => { serverRecord = { id: c.key, ...c.val() }; });
            if (!serverRecord) return res.status(400).json({ success: false, error: 'AI server not found' });

            const siteId = genId('ais_');
            const site = {
                clientId, clientName: clientName || '', clientEmail: clientEmail || '',
                domain: domain.trim().toLowerCase(),
                planId, serverId,
                serverIp: serverRecord.ip,
                status: 'pending',
                apps: {},
                appsToInstall,
                createdAt: new Date().toISOString(),
            };
            await db.ref(`adminData/aiSites/${siteId}`).set(site);
            res.json({ success: true, id: siteId });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.get('/sites/:id', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/aiSites/${req.params.id}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Not found' });
            res.json({ success: true, site: { id: snap.key, ...snap.val() } });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.delete('/sites/:id', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/aiSites/${req.params.id}`).remove();
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // Provision site — installs all appsToInstall on the AI server
    router.post('/sites/:id/provision', guard, async (req, res) => {
        const siteId = req.params.id;
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/aiSites/${siteId}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Site not found' });
            const site = snap.val();

            if (site.status === 'provisioning') return res.status(400).json({ success: false, error: 'Already provisioning' });

            const appsToInstall = req.body.apps || site.appsToInstall || [];
            if (!appsToInstall.length) return res.status(400).json({ success: false, error: 'No apps selected' });

            await db.ref(`adminData/aiSites/${siteId}`).update({ status: 'provisioning', provisionError: null });

            // Fire-and-forget — provision each app in sequence on the server
            (async () => {
                try {
                    const appResults = {};
                    for (const appName of appsToInstall) {
                        const port = await allocatePort(db, site.serverId);
                        // Reserve port immediately so concurrent provisions don't clash
                        await db.ref(`adminData/aiSites/${siteId}/apps/${appName}`).update({ port, status: 'installing' });

                        const command = appName === 'n8n' ? 'install-n8n' : 'install-openwebui';
                        const payload = { siteId, domain: site.domain, port };
                        const jobId = await dispatchJob(db, site.serverId, command, payload);
                        await db.ref(`adminData/aiSites/${siteId}`).update({ [`provisionJobId_${appName}`]: jobId });

                        const job = await waitForJob(db, jobId);
                        if (job.status === 'done' && job.result?.success) {
                            const r = job.result;
                            appResults[appName] = {
                                installed: true, status: 'running',
                                port: r.port || port,
                                url: r.url || `https://${site.domain}`,
                                ssl: r.sslIssued || false,
                                installedAt: new Date().toISOString(),
                            };
                            await db.ref(`adminData/aiSites/${siteId}/apps/${appName}`).set(appResults[appName]);
                        } else {
                            appResults[appName] = { installed: false, status: 'error', port, error: job.result?.error || 'Install failed' };
                            await db.ref(`adminData/aiSites/${siteId}/apps/${appName}`).set(appResults[appName]);
                        }
                    }

                    const allOk = Object.values(appResults).every(a => a.installed);
                    await db.ref(`adminData/aiSites/${siteId}`).update({
                        status: allOk ? 'active' : 'provision-failed',
                        provisionedAt: allOk ? new Date().toISOString() : null,
                        provisionError: allOk ? null : 'One or more apps failed to install',
                    });
                    console.log(`[AI Provision] Site ${siteId} => ${allOk ? 'active' : 'provision-failed'}`);
                } catch (e) {
                    await db.ref(`adminData/aiSites/${siteId}`).update({ status: 'provision-failed', provisionError: e.message });
                    console.error(`[AI Provision] Site ${siteId} error:`, e.message);
                }
            })();

            res.json({ success: true, message: 'Provisioning started' });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // Suspend / unsuspend
    router.post('/sites/:id/suspend', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/aiSites/${req.params.id}`).update({ status: 'suspended', suspendedAt: new Date().toISOString() });
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/sites/:id/unsuspend', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/aiSites/${req.params.id}`).update({ status: 'active', suspendedAt: null });
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // Install a single app on an existing active site
    router.post('/sites/:id/install-app', guard, async (req, res) => {
        const { appName } = req.body;
        if (!appName) return res.status(400).json({ success: false, error: 'appName required' });
        const siteId = req.params.id;
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/aiSites/${siteId}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Site not found' });
            const site = snap.val();
            const port = await allocatePort(db, site.serverId);
            await db.ref(`adminData/aiSites/${siteId}/apps/${appName}`).set({ port, status: 'installing', installed: false });

            const command = appName === 'n8n' ? 'install-n8n' : 'install-openwebui';
            const jobId = await dispatchJob(db, site.serverId, command, { siteId, domain: site.domain, port });

            waitForJob(db, jobId).then(async job => {
                if (job.status === 'done' && job.result?.success) {
                    const r = job.result;
                    await db.ref(`adminData/aiSites/${siteId}/apps/${appName}`).set({
                        installed: true, status: 'running', port: r.port || port,
                        url: r.url || `https://${site.domain}`, ssl: r.sslIssued || false,
                        installedAt: new Date().toISOString(),
                    });
                } else {
                    await db.ref(`adminData/aiSites/${siteId}/apps/${appName}`).update({ status: 'error', error: job.result?.error });
                }
            }).catch(e => db.ref(`adminData/aiSites/${siteId}/apps/${appName}`).update({ status: 'error', error: e.message }));

            res.json({ success: true, jobId });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // Restart an app
    router.post('/sites/:id/restart-app', guard, async (req, res) => {
        const { appName } = req.body;
        const siteId = req.params.id;
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/aiSites/${siteId}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Site not found' });
            const site = snap.val();
            const jobId = await dispatchJob(db, site.serverId, 'restart-ai-app', { siteId, appName });
            const job = await waitForJob(db, jobId, 30000);
            res.json({ success: job.result?.success || false, error: job.result?.error });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // Get live resources
    router.get('/sites/:id/resources', guard, async (req, res) => {
        const siteId = req.params.id;
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/aiSites/${siteId}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Not found' });
            const site = snap.val();
            const apps = Object.keys(site.apps || {});
            const jobId = await dispatchJob(db, site.serverId, 'get-ai-resources', { siteId, apps });
            const job = await waitForJob(db, jobId, 30000);
            res.json({ success: true, resources: job.result?.resources || {} });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    return router;
}

// ── Client Router ─────────────────────────────────────────────────────────────

export function createClientRouter() {
    const router = Router();
    const adminAuth = getAdminAuth();
    const auth = requireAuth(adminAuth);

    router.get('/sites', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const client = await resolveClientFromReq(db, req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const snap = await db.ref('adminData/aiSites').orderByChild('clientId').equalTo(client.id).once('value');
            const sites = [];
            snap.forEach(c => sites.push({ id: c.key, ...c.val() }));
            res.json({ success: true, sites });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.get('/sites/:id', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const client = await resolveClientFromReq(db, req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const snap = await db.ref(`adminData/aiSites/${req.params.id}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Not found' });
            const site = { id: snap.key, ...snap.val() };
            if (site.clientId !== client.id) return res.status(403).json({ success: false, error: 'Access denied' });
            res.json({ success: true, site });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/sites/:id/restart-app', auth, async (req, res) => {
        const { appName } = req.body;
        const siteId = req.params.id;
        try {
            const db = getAdminDb();
            const client = await resolveClientFromReq(db, req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const snap = await db.ref(`adminData/aiSites/${siteId}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Not found' });
            const site = snap.val();
            if (site.clientId !== client.id) return res.status(403).json({ success: false, error: 'Access denied' });
            const jobId = await dispatchJob(db, site.serverId, 'restart-ai-app', { siteId, appName });
            const job = await waitForJob(db, jobId, 30000);
            res.json({ success: job.result?.success || false, error: job.result?.error });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.get('/sites/:id/resources', auth, async (req, res) => {
        const siteId = req.params.id;
        try {
            const db = getAdminDb();
            const client = await resolveClientFromReq(db, req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const snap = await db.ref(`adminData/aiSites/${siteId}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Not found' });
            const site = snap.val();
            if (site.clientId !== client.id) return res.status(403).json({ success: false, error: 'Access denied' });
            const apps = Object.keys(site.apps || {});
            if (!apps.length) return res.json({ success: true, resources: {} });
            const jobId = await dispatchJob(db, site.serverId, 'get-ai-resources', { siteId, apps });
            const job = await waitForJob(db, jobId, 30000);
            res.json({ success: true, resources: job.result?.resources || {} });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.get('/plans', async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref('adminData/aiPlans').once('value');
            const plans = [];
            snap.forEach(c => plans.push({ id: c.key, ...c.val() }));
            res.json({ success: true, plans });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    return router;
}
