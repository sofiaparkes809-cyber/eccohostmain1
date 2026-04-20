import { Router } from 'express';
import { getAdminAuth, getAdminDb } from './firebaseAdmin.js';
import crypto from 'crypto';

// ── Helpers ───────────────────────────────────────────────────────────────────

function genId(prefix = '') {
    return prefix + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

async function dispatchJob(db, serverId, command, payload) {
    const jobId = genId('emailjob_');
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

function waitForJob(db, jobId, timeoutMs = 300000) {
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

function requireAdminSecret(adminSecret) {
    return (req, res, next) => {
        if (!adminSecret) return res.status(500).json({ success: false, error: 'Admin secret not configured' });
        if (req.headers['x-admin-secret'] !== adminSecret) return res.status(401).json({ success: false, error: 'Unauthorized' });
        next();
    };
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

// ── Admin Router ─────────────────────────────────────────────────────────────

export function createAdminRouter(adminSecret) {
    const router = Router();
    const guard = requireAdminSecret(adminSecret);

    // ── Plans ─────────────────────────────────────────────────────────────────

    router.get('/plans', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref('adminData/emailPlans').once('value');
            const plans = snap.val() || {};
            res.json({ success: true, plans: Object.values(plans) });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/plans', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const id = genId('eplan_');
            const plan = { id, ...req.body, createdAt: new Date().toISOString() };
            await db.ref(`adminData/emailPlans/${id}`).set(plan);
            res.json({ success: true, plan });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.put('/plans/:id', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/emailPlans/${req.params.id}`).update(req.body);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.delete('/plans/:id', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/emailPlans/${req.params.id}`).remove();
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ── Servers ───────────────────────────────────────────────────────────────

    router.get('/servers', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref('adminData/emailServers').once('value');
            const servers = snap.val() || {};
            // Strip API keys from response
            const safe = Object.values(servers).map(s => ({ ...s, mailcowApiKey: '••••••' }));
            res.json({ success: true, servers: safe });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/servers', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const id = req.body.serverId || genId('esrv_');
            const server = {
                id,
                serverId: id,
                label: req.body.label || '',
                ip: req.body.ip || '',
                mailcowApiUrl: req.body.mailcowApiUrl || '',
                mailcowApiKey: req.body.mailcowApiKey || '',
                webmailUrl: req.body.webmailUrl || 'https://eccomail.com',
                status: 'active',
                createdAt: new Date().toISOString(),
            };
            await db.ref(`adminData/emailServers/${id}`).set(server);
            res.json({ success: true, server: { ...server, mailcowApiKey: '••••••' } });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.put('/servers/:id', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/emailServers/${req.params.id}`).update(req.body);
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.delete('/servers/:id', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/emailServers/${req.params.id}`).remove();
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ── Sites ─────────────────────────────────────────────────────────────────

    router.get('/sites', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref('adminData/emailSites').once('value');
            const sites = snap.val() || {};
            res.json({ success: true, sites: Object.values(sites) });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/sites', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const id = genId('esite_');
            const site = {
                id,
                clientId: req.body.clientId || '',
                domain: req.body.domain || '',
                planId: req.body.planId || '',
                serverId: req.body.serverId || '',
                status: 'pending',
                mailboxCount: 0,
                webmailUrl: 'https://eccomail.com',
                dkimPublic: null,
                dkimSelector: 'dkim',
                createdAt: new Date().toISOString(),
            };
            await db.ref(`adminData/emailSites/${id}`).set(site);
            res.json({ success: true, site });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/sites/:id/provision', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/emailSites/${req.params.id}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Site not found' });

            await db.ref(`adminData/emailSites/${req.params.id}`).update({ status: 'provisioning' });

            const jobId = await dispatchJob(db, site.serverId, 'setup-email-domain', {
                siteId: site.id,
                domain: site.domain,
            });

            // Wait for job (non-blocking response option available via ?async=1)
            if (req.query.async === '1') {
                return res.json({ success: true, jobId });
            }

            const job = await waitForJob(db, jobId);
            if (job.status === 'done' && job.result?.success) {
                await db.ref(`adminData/emailSites/${req.params.id}`).update({
                    status: 'active',
                    dkimPublic: job.result.dkimPublic || null,
                    dkimSelector: job.result.dkimSelector || 'dkim',
                    webmailUrl: job.result.webmailUrl || 'https://eccomail.com',
                });
                res.json({ success: true, site: { ...site, status: 'active' }, jobResult: job.result });
            } else {
                await db.ref(`adminData/emailSites/${req.params.id}`).update({ status: 'failed' });
                res.status(500).json({ success: false, error: job.result?.error || 'Provisioning failed' });
            }
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/sites/:id/suspend', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/emailSites/${req.params.id}`).update({ status: 'suspended' });
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/sites/:id/unsuspend', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            await db.ref(`adminData/emailSites/${req.params.id}`).update({ status: 'active' });
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.delete('/sites/:id', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/emailSites/${req.params.id}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Site not found' });

            // Dispatch delete domain job
            await dispatchJob(db, site.serverId, 'delete-email-domain', { domain: site.domain });

            await db.ref(`adminData/emailSites/${req.params.id}`).remove();
            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ── Migrations (admin view all) ───────────────────────────────────────────

    router.get('/migrations', guard, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref('adminData/emailMigrations').once('value');
            const migrations = snap.val() || {};
            // Strip passwords
            const safe = Object.values(migrations).map(m => ({ ...m, sourcePass: '••••', destPass: '••••' }));
            res.json({ success: true, migrations: safe });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    return router;
}

// ── Client Router ─────────────────────────────────────────────────────────────

export function createClientRouter() {
    const router = Router();

    let adminAuth;
    try { adminAuth = getAdminAuth(); } catch {}

    const auth = adminAuth ? requireAuth(adminAuth) : (req, res, next) => next();

    // ── Sites ─────────────────────────────────────────────────────────────────

    router.get('/sites', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const uid = req.user?.uid;
            if (!uid) return res.status(401).json({ success: false, error: 'Unauthorized' });

            // Find client record by uid
            const clientSnap = await db.ref('clients').orderByChild('uid').equalTo(uid).limitToFirst(1).once('value');
            let clientId = null;
            clientSnap.forEach(c => { clientId = c.key; });

            if (!clientId) return res.json({ success: true, sites: [] });

            const snap = await db.ref('adminData/emailSites').orderByChild('clientId').equalTo(clientId).once('value');
            const sites = [];
            snap.forEach(c => sites.push(c.val()));
            res.json({ success: true, sites });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ── Mailboxes ─────────────────────────────────────────────────────────────

    router.get('/sites/:id/mailboxes', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/emailSites/${req.params.id}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Site not found' });

            const serverSnap = await db.ref(`adminData/emailServers/${site.serverId}`).once('value');
            const server = serverSnap.val();
            if (!server) return res.status(404).json({ success: false, error: 'Server not found' });

            // Dispatch stats job
            const jobId = await dispatchJob(db, site.serverId, 'get-mailbox-stats', { domain: site.domain });
            const job = await waitForJob(db, jobId, 30000);

            if (job.status === 'done' && job.result?.success) {
                res.json({ success: true, mailboxes: job.result.mailboxes || [] });
            } else {
                res.json({ success: true, mailboxes: [] });
            }
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/sites/:id/mailboxes', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/emailSites/${req.params.id}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Site not found' });

            // Check plan limits
            const planSnap = await db.ref(`adminData/emailPlans/${site.planId}`).once('value');
            const plan = planSnap.val();
            const maxMailboxes = plan?.maxMailboxes || 5;
            const currentCount = site.mailboxCount || 0;
            if (currentCount >= maxMailboxes) {
                return res.status(400).json({ success: false, error: `Plan limit reached (${maxMailboxes} mailboxes)` });
            }

            const { localPart, password, quotaMB } = req.body;
            if (!localPart || !password) {
                return res.status(400).json({ success: false, error: 'localPart and password are required' });
            }

            const defaultQuota = (plan?.quotaPerMailboxGB || 1) * 1024;
            const jobId = await dispatchJob(db, site.serverId, 'create-mailbox', {
                siteId: site.id,
                localPart,
                domain: site.domain,
                password,
                quotaMB: quotaMB || defaultQuota,
            });

            const job = await waitForJob(db, jobId, 30000);
            if (job.status === 'done' && job.result?.success) {
                await db.ref(`adminData/emailSites/${req.params.id}`).update({
                    mailboxCount: currentCount + 1,
                });
                res.json({ success: true, mailbox: job.result });
            } else {
                res.status(500).json({ success: false, error: job.result?.error || 'Failed to create mailbox' });
            }
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.delete('/sites/:id/mailboxes/:address', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/emailSites/${req.params.id}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Site not found' });

            const jobId = await dispatchJob(db, site.serverId, 'delete-mailbox', {
                address: req.params.address,
            });

            const job = await waitForJob(db, jobId, 30000);
            if (job.status === 'done' && job.result?.success) {
                const currentCount = site.mailboxCount || 0;
                await db.ref(`adminData/emailSites/${req.params.id}`).update({
                    mailboxCount: Math.max(0, currentCount - 1),
                });
                res.json({ success: true });
            } else {
                res.status(500).json({ success: false, error: job.result?.error || 'Failed to delete mailbox' });
            }
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.put('/sites/:id/mailboxes/:address/password', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/emailSites/${req.params.id}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Site not found' });

            const { password } = req.body;
            if (!password) return res.status(400).json({ success: false, error: 'password is required' });

            // Get server API key to call Mailcow directly for password change
            const serverSnap = await db.ref(`adminData/emailServers/${site.serverId}`).once('value');
            const server = serverSnap.val();
            if (!server) return res.status(404).json({ success: false, error: 'Server not found' });

            // Dispatch as a create-mailbox update (Mailcow PUT /api/v1/edit/mailbox)
            const jobId = await dispatchJob(db, site.serverId, 'create-mailbox', {
                siteId: site.id,
                localPart: req.params.address.split('@')[0],
                domain: site.domain,
                password,
                quotaMB: 1024,
            });

            // Just fire and forget for password change
            res.json({ success: true, message: 'Password change job dispatched' });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ── DKIM key ──────────────────────────────────────────────────────────────

    router.get('/sites/:id/dkim', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/emailSites/${req.params.id}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Site not found' });
            res.json({ success: true, dkimPublic: site.dkimPublic, dkimSelector: site.dkimSelector || 'dkim' });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ── Migrations ────────────────────────────────────────────────────────────

    router.get('/sites/:id/migrations', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref('adminData/emailMigrations')
                .orderByChild('siteId').equalTo(req.params.id).once('value');
            const migrations = [];
            snap.forEach(c => {
                const m = c.val();
                migrations.push({ ...m, sourcePass: '••••', destPass: '••••' });
            });
            migrations.sort((a, b) => new Date(b.startedAt || 0) - new Date(a.startedAt || 0));
            res.json({ success: true, migrations });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    router.post('/sites/:id/migrations', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/emailSites/${req.params.id}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Site not found' });

            const { sourceHost, sourcePort, sourceUser, sourcePass, sourceSSL, destAddress, destPass } = req.body;
            if (!sourceHost || !sourceUser || !sourcePass || !destAddress || !destPass) {
                return res.status(400).json({ success: false, error: 'sourceHost, sourceUser, sourcePass, destAddress, destPass are required' });
            }

            const migrationId = genId('emig_');
            const migration = {
                id: migrationId,
                siteId: req.params.id,
                sourceHost, sourcePort: sourcePort || 993,
                sourceUser, sourcePass,
                sourceSSL: sourceSSL !== false,
                destAddress, destPass,
                status: 'pending',
                progress: [],
                emailsMigrated: 0,
                startedAt: new Date().toISOString(),
                completedAt: null,
            };

            await db.ref(`adminData/emailMigrations/${migrationId}`).set(migration);

            // Dispatch migration job to agent
            const jobId = await dispatchJob(db, site.serverId, 'migrate-mailbox', {
                migrationId,
                siteId: site.id,
                sourceHost, sourcePort: sourcePort || 993,
                sourceUser, sourcePass,
                sourceSSL: sourceSSL !== false,
                destAddress, destPass,
            });

            // Return immediately — migration runs in background, client polls Firebase
            res.json({ success: true, migrationId, jobId });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // Test migration connection before starting
    router.post('/sites/:id/migrations/test-connection', auth, async (req, res) => {
        try {
            const db = getAdminDb();
            const snap = await db.ref(`adminData/emailSites/${req.params.id}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Site not found' });

            const { sourceHost, sourcePort, sourceUser, sourcePass, sourceSSL } = req.body;
            if (!sourceHost || !sourceUser || !sourcePass) {
                return res.status(400).json({ success: false, error: 'sourceHost, sourceUser, sourcePass are required' });
            }

            // Dispatch a quick imapsync --dry test
            const jobId = await dispatchJob(db, site.serverId, 'get-migration-status', {
                migrationId: 'test',
                testOnly: true,
                sourceHost, sourcePort: sourcePort || 993,
                sourceUser, sourcePass,
                sourceSSL: sourceSSL !== false,
            });

            res.json({ success: true, message: 'Connection test dispatched', jobId });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    return router;
}
