import { Router } from 'express';
import { getAdminDb } from './firebaseAdmin.js';
import { encryptCredentials, decryptCredentials } from './wpCrypto.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
const __wpHostingDir = path.dirname(fileURLToPath(import.meta.url));
const AGENT_DIR = path.resolve(__wpHostingDir, '../agent');
import {
    wpWelcomeEmail,
    wpSuspensionEmail,
    wpUnsuspensionEmail,
    wpBackupSuccessEmail,
    wpBackupFailedEmail,
    wpSslExpiryEmail,
    wpUpdateAvailableEmail,
    wpSiteProvisionedAdminEmail,
    malwareAlertAdminEmail,
} from './wpHostingEmails.js';
import crypto from 'crypto';

const router = Router();

// ── Helpers ────────────────────────────────────────────────────────────────────

function genId(prefix = '') {
    return prefix + Date.now().toString(36) + crypto.randomBytes(4).toString('hex');
}

async function dispatchJob(db, serverId, command, payload) {
    const jobId = genId('job_');
    const job = {
        jobId,
        serverId,
        command,
        payload,
        status: 'pending',
        createdAt: new Date().toISOString(),
        result: null,
        completedAt: null,
    };
    await db.ref(`adminData/agentJobs/${jobId}`).set(job);
    return jobId;
}

// Process the result of a completed provision job and update site status / send email
async function applyProvisionResult(adminDb, siteId, job, sendEmail) {
    const siteSnap = await adminDb.ref(`adminData/wpSites/${siteId}`).once('value');
    const site = siteSnap.val();
    if (!site || (site.status !== 'provisioning' && site.status !== 'provision-failed')) return; // already resolved
    // Guard: if the site now has a different job (re-provision was triggered), ignore this stale result
    if (site.provisionJobId && job.jobId && site.provisionJobId !== job.jobId) {
        console.log(`[WP Provision] Ignoring stale job ${job.jobId} for site ${siteId} (current job: ${site.provisionJobId})`);
        return;
    }

    if (job.status === 'done' && job.result?.success) {
        const r = job.result;
        const creds = {
            wpAdminUrl: r.wpAdminUrl, adminUser: r.adminUser, adminPassword: r.adminPassword,
            dbName: r.dbName, dbUser: r.dbUser, dbPassword: r.dbPassword,
            sftpUser: r.sftpUser, sftpPassword: r.sftpPassword,
        };
        await adminDb.ref(`adminData/wpSites/${siteId}`).update({
            status: 'active',
            provisionedAt: new Date().toISOString(),
            phpVersion: r.phpVersion || '8.2',
            credentials: encryptCredentials(creds),
            provisionError: null,
        });
        if (site.clientEmail && sendEmail) {
            const srvSnap = await adminDb.ref(`adminData/wpServers/${site.serverId}`).once('value');
            const server = srvSnap.val() || {};
            const tpl = wpWelcomeEmail({
                clientName: site.clientName || '', domain: site.domain,
                wpAdminUrl: r.wpAdminUrl, adminUser: r.adminUser, adminPassword: r.adminPassword,
                sftpUser: r.sftpUser, sftpPassword: r.sftpPassword,
                serverIp: server.ip, dbName: r.dbName, dbUser: r.dbUser,
            });
            await sendEmail(site.clientEmail, tpl.subject, tpl.html).catch(e =>
                console.warn(`[WP Provision] Welcome email error for ${siteId}:`, e.message)
            );
        }
        console.log(`[WP Provision] Site ${siteId} is now active.`);
    } else if (job.status === 'cancelled') {
        await adminDb.ref(`adminData/wpSites/${siteId}`).update({
            status: 'provision-failed',
            provisionError: 'Previous job was cancelled — ready to re-provision',
        });
        console.warn(`[WP Provision] Site ${siteId} job was cancelled, marked provision-failed`);
    } else {
        await adminDb.ref(`adminData/wpSites/${siteId}`).update({
            status: 'provision-failed',
            provisionError: job.result?.error || 'Agent reported failure',
        });
        console.warn(`[WP Provision] Site ${siteId} provision-failed: ${job.result?.error}`);
    }
}

// On startup: re-attach waitForJob for any sites that were mid-provision when server restarted
export async function recheckProvisioningJobs(adminDb, sendEmail) {
    try {
        const snap = await adminDb.ref('adminData/wpSites').once('value');
        const promises = [];
        snap.forEach(c => {
            const site = c.val();
            if (site.status === 'provisioning' && site.provisionJobId) {
                promises.push((async () => {
                    const jobSnap = await adminDb.ref(`adminData/agentJobs/${site.provisionJobId}`).once('value');
                    const job = jobSnap.val();
                    if (!job) return;
                    if (job.status === 'done' || job.status === 'error' || job.status === 'cancelled') {
                        await applyProvisionResult(adminDb, c.key, job, sendEmail);
                    } else {
                        // Job still running — re-attach listener
                        console.log(`[WP Provision] Re-attaching waitForJob for site ${c.key}, job ${site.provisionJobId}`);
                        waitForJob(adminDb, site.provisionJobId)
                            .then(j => applyProvisionResult(adminDb, c.key, j, sendEmail))
                            .catch(async e => {
                                await adminDb.ref(`adminData/wpSites/${c.key}`).update({
                                    status: 'provision-failed',
                                    provisionError: e.message || 'Job timed out',
                                }).catch(() => {});
                            });
                    }
                })().catch(e => console.error(`[WP Provision] recheckProvisioningJobs error for ${c.key}:`, e.message)));
            }
        });
        await Promise.all(promises);
    } catch (e) {
        console.error('[WP Provision] recheckProvisioningJobs failed:', e.message);
    }
}

async function waitForJob(db, jobId, timeoutMs = 600000) {
    return new Promise((resolve, reject) => {
        const ref = db.ref(`adminData/agentJobs/${jobId}`);
        const timer = setTimeout(() => {
            ref.off('value');
            reject(new Error('Job timed out after 90 seconds'));
        }, timeoutMs);

        ref.on('value', (snap) => {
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

async function getWpSitesByClient(db, clientId) {
    const snap = await db.ref('adminData/wpSites').orderByChild('clientId').equalTo(clientId).once('value');
    const sites = [];
    snap.forEach(c => {
        const s = c.val();
        if (s.credentials) {
            s.credentials = '[encrypted]';
        }
        sites.push({ id: c.key, ...s });
    });
    return sites;
}

async function resolveClientFromReq(db, req) {
    const uid = req.user?.uid;
    if (!uid) return null;
    const snap = await db.ref('adminData/clients').orderByChild('firebaseUid').equalTo(uid).limitToFirst(1).once('value');
    let client = null;
    snap.forEach(c => { client = { id: c.key, ...c.val() }; });
    return client;
}

async function getSiteOwnership(db, siteId, clientId) {
    const snap = await db.ref(`adminData/wpSites/${siteId}`).once('value');
    const site = snap.val();
    if (!site) return null;
    if (site.clientId !== clientId) return null;
    return { id: siteId, ...site };
}

// ── Middleware: require auth token ─────────────────────────────────────────────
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

// ── Admin: middleware ──────────────────────────────────────────────────────────
function requireAdmin(adminSecret) {
    return (req, res, next) => {
        if (!adminSecret) return next(); // No secret configured — allow (matches general admin behaviour)
        const s = req.headers['x-admin-secret'];
        if (s !== adminSecret) {
            return res.status(403).json({ success: false, error: 'Forbidden' });
        }
        next();
    };
}

// ═══════════════════════════════════════════════════════════════════════════════
// ADMIN ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

export function createAdminRouter(adminDb, adminAuth, adminSecret, sendEmail) {
    const r = Router();
    r.use(requireAdmin(adminSecret));

    // ── Servers ──────────────────────────────────────────────────────────────

    r.get('/servers', async (req, res) => {
        try {
            const snap = await adminDb.ref('adminData/wpServers').once('value');
            const servers = [];
            snap.forEach(c => { servers.push({ id: c.key, ...c.val() }); });
            res.json({ success: true, servers });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/servers', async (req, res) => {
        try {
            const { name, ip, agentSecret, b2AccountId, b2AppKey, b2Bucket } = req.body;
            if (!name || !ip) return res.status(400).json({ success: false, error: 'name and ip required' });
            const id = genId('srv_');
            await adminDb.ref(`adminData/wpServers/${id}`).set({
                name, ip, agentSecret: agentSecret || '',
                b2AccountId: b2AccountId || '', b2AppKey: b2AppKey || '', b2Bucket: b2Bucket || '',
                agentStatus: 'unknown', lastSeen: null, createdAt: new Date().toISOString(),
            });
            res.json({ success: true, id });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.put('/servers/:id', async (req, res) => {
        try {
            const { name, ip, agentSecret, b2AccountId, b2AppKey, b2Bucket } = req.body;
            const updates = {};
            if (name !== undefined) updates.name = name;
            if (ip !== undefined) updates.ip = ip;
            if (agentSecret !== undefined) updates.agentSecret = agentSecret;
            if (b2AccountId !== undefined) updates.b2AccountId = b2AccountId;
            if (b2AppKey !== undefined) updates.b2AppKey = b2AppKey;
            if (b2Bucket !== undefined) updates.b2Bucket = b2Bucket;
            await adminDb.ref(`adminData/wpServers/${req.params.id}`).update(updates);
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.delete('/servers/:id', async (req, res) => {
        try {
            await adminDb.ref(`adminData/wpServers/${req.params.id}`).remove();
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/servers/:id/test', async (req, res) => {
        try {
            const serverId = req.params.id;
            const jobId = await dispatchJob(adminDb, serverId, 'get-server-stats', {});
            try {
                const job = await waitForJob(adminDb, jobId, 15000);
                res.json({ success: job.status === 'done', result: job.result, error: job.result?.error });
            } catch {
                res.json({ success: false, error: 'Agent did not respond within 15 seconds' });
            }
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Malware Scanning ──────────────────────────────────────────────────────

    // Trigger a scan on a single site
    r.post('/sites/:id/scan', async (req, res) => {
        try {
            const siteId  = req.params.id;
            const snap    = await adminDb.ref(`adminData/wpSites/${siteId}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Site not found' });
            const site = snap.val();

            await adminDb.ref(`adminData/wpSites/${siteId}`).update({ lastScanStatus: 'scanning', lastScanAt: new Date().toISOString() });

            const jobId = await dispatchJob(adminDb, site.serverId, 'scan-malware', {
                siteId, domain: site.domain, linuxUser: site.linuxUser,
            });

            let result;
            try {
                const job = await waitForJob(adminDb, jobId, 120000);
                result = job.result;
            } catch {
                await adminDb.ref(`adminData/wpSites/${siteId}`).update({ lastScanStatus: 'error' });
                return res.json({ success: false, error: 'Scan timed out' });
            }

            const scanData = {
                lastScanStatus : result.infected ? 'infected' : 'clean',
                lastScanAt     : result.scannedAt || new Date().toISOString(),
                lastScanCount  : result.count || 0,
                lastScanMethod : result.method || 'pattern',
            };
            await adminDb.ref(`adminData/wpSites/${siteId}`).update(scanData);

            if (result.infected && result.count > 0) {
                const alertId = `alert_${Date.now().toString(36)}`;
                await adminDb.ref(`adminData/malwareAlerts/${alertId}`).set({
                    alertId, siteId,
                    domain    : site.domain,
                    serverId  : site.serverId,
                    clientId  : site.clientId,
                    files     : result.files || [],
                    count     : result.count,
                    method    : result.method,
                    status    : 'open',
                    detectedAt: result.scannedAt || new Date().toISOString(),
                });
                // Email admin
                try {
                    const adminSnap = await adminDb.ref('adminData/settings/adminEmail').once('value');
                    const adminEmail = adminSnap.val() || process.env.ADMIN_EMAIL;
                    if (adminEmail && sendEmail) {
                        await sendEmail({
                            to: adminEmail,
                            subject: `[Eccohost Alert] Malware detected on ${site.domain}`,
                            bodyHtml: malwareAlertAdminEmail({ domain: site.domain, count: result.count, files: result.files, siteId }),
                        });
                    }
                } catch (emailErr) {
                    console.warn('[wp malware] admin email failed:', emailErr.message);
                }
            }

            res.json({ success: true, ...result });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // List all malware alerts
    r.get('/malware-alerts', async (req, res) => {
        try {
            const snap = await adminDb.ref('adminData/malwareAlerts').orderByChild('detectedAt').once('value');
            const alerts = [];
            snap.forEach(c => { alerts.push({ id: c.key, ...c.val() }); });
            alerts.reverse(); // newest first
            res.json({ success: true, alerts });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // Resolve an alert
    r.post('/malware-alerts/:id/resolve', async (req, res) => {
        try {
            await adminDb.ref(`adminData/malwareAlerts/${req.params.id}`).update({
                status: 'resolved', resolvedAt: new Date().toISOString(),
            });
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // Quarantine a site (disables OLS vhost)
    r.post('/sites/:id/quarantine', async (req, res) => {
        try {
            const siteId = req.params.id;
            const snap   = await adminDb.ref(`adminData/wpSites/${siteId}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Site not found' });
            const site = snap.val();

            const jobId = await dispatchJob(adminDb, site.serverId, 'quarantine-site', {
                siteId, domain: site.domain, linuxUser: site.linuxUser,
            });
            const job = await waitForJob(adminDb, jobId, 30000);
            if (job.result?.success !== false) {
                await adminDb.ref(`adminData/wpSites/${siteId}`).update({ status: 'quarantined', quarantinedAt: new Date().toISOString() });
            }
            res.json({ success: true, result: job.result });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // Unquarantine a site (re-enables OLS vhost)
    r.post('/sites/:id/unquarantine', async (req, res) => {
        try {
            const siteId = req.params.id;
            const snap   = await adminDb.ref(`adminData/wpSites/${siteId}`).once('value');
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Site not found' });
            const site = snap.val();

            const jobId = await dispatchJob(adminDb, site.serverId, 'unquarantine-site', {
                siteId, domain: site.domain, linuxUser: site.linuxUser,
            });
            const job = await waitForJob(adminDb, jobId, 30000);
            if (job.result?.success !== false) {
                await adminDb.ref(`adminData/wpSites/${siteId}`).update({ status: 'active', quarantinedAt: null });
            }
            res.json({ success: true, result: job.result });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Packages ─────────────────────────────────────────────────────────────

    // Firebase can return arrays as objects with numeric keys — normalise them
    function normalisePkg(key, val) {
        const pkg = { id: key, ...val };
        if (pkg.features && !Array.isArray(pkg.features)) {
            pkg.features = Object.values(pkg.features);
        } else if (!pkg.features) {
            pkg.features = [];
        }
        return pkg;
    }

    r.get('/packages', async (req, res) => {
        try {
            const snap = await adminDb.ref('adminData/wpHostingPackages').once('value');
            const packages = [];
            snap.forEach(c => { packages.push(normalisePkg(c.key, c.val())); });
            res.json({ success: true, packages });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/packages', async (req, res) => {
        try {
            const pkg = req.body;
            if (!pkg.name) return res.status(400).json({ success: false, error: 'name required' });
            const id = genId('pkg_');
            await adminDb.ref(`adminData/wpHostingPackages/${id}`).set({
                name: pkg.name,
                badge: pkg.badge || '',
                description: pkg.description || '',
                isPopular: pkg.isPopular ?? false,
                features: Array.isArray(pkg.features) ? pkg.features : [],
                sites: Number(pkg.sites) || 1,
                diskGB: Number(pkg.diskGB) || 5,
                databases: Number(pkg.databases) || 5,
                phpVersions: pkg.phpVersions || ['8.2'],
                phpWorkers: Number(pkg.phpWorkers) || 15,
                phpMemoryMB: Number(pkg.phpMemoryMB) || 256,
                phpMaxExecSec: Number(pkg.phpMaxExecSec) || 60,
                uploadSizeMB: Number(pkg.uploadSizeMB) || 64,
                staging: pkg.staging ?? false,
                backupDays: Number(pkg.backupDays) || 7,
                autoUpdates: pkg.autoUpdates ?? true,
                priceMonthly: Number(pkg.priceMonthly) || 0,
                priceYearly: Number(pkg.priceYearly) || 0,
                visible: pkg.visible ?? true,
                createdAt: new Date().toISOString(),
            });
            res.json({ success: true, id });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.put('/packages/:id', async (req, res) => {
        try {
            const numFields = ['sites','diskGB','databases','phpWorkers','phpMemoryMB','phpMaxExecSec','uploadSizeMB','backupDays','priceMonthly','priceYearly'];
            const allowed = [
                'name', 'badge', 'description', 'isPopular',
                'sites', 'diskGB', 'databases', 'phpVersions',
                'phpWorkers', 'phpMemoryMB', 'phpMaxExecSec', 'uploadSizeMB',
                'staging', 'backupDays', 'autoUpdates', 'priceMonthly', 'priceYearly', 'visible',
            ];
            const updates = {};
            allowed.forEach(k => {
                if (req.body[k] !== undefined) {
                    updates[k] = numFields.includes(k) ? Number(req.body[k]) : req.body[k];
                }
            });

            // Features are set with an explicit .set() call (not .update()) to guarantee
            // the full array is always replaced — .update() with arrays can leave stale keys.
            let rawFeatures = req.body.features;
            if (rawFeatures !== undefined) {
                if (!Array.isArray(rawFeatures)) rawFeatures = Object.values(rawFeatures);
                // Filter out empty strings
                rawFeatures = rawFeatures.filter(f => typeof f === 'string' && f.trim() !== '');
            }

            const ops = [];
            if (Object.keys(updates).length > 0) {
                ops.push(adminDb.ref(`adminData/wpHostingPackages/${req.params.id}`).update(updates));
            }
            if (rawFeatures !== undefined) {
                // Use set() on the features child to guarantee a clean replace
                ops.push(adminDb.ref(`adminData/wpHostingPackages/${req.params.id}/features`).set(rawFeatures.length > 0 ? rawFeatures : null));
            }
            await Promise.all(ops);
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.delete('/packages/:id', async (req, res) => {
        try {
            await adminDb.ref(`adminData/wpHostingPackages/${req.params.id}`).remove();
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Sites ─────────────────────────────────────────────────────────────────

    r.get('/sites', async (req, res) => {
        try {
            const snap = await adminDb.ref('adminData/wpSites').once('value');
            const sites = [];
            snap.forEach(c => {
                const s = c.val();
                if (s.credentials) s.credentials = '[encrypted]';
                sites.push({ id: c.key, ...s });
            });
            res.json({ success: true, sites });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.get('/sites/:id', async (req, res) => {
        try {
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            if (site.credentials) site.credentials = '[encrypted]';
            res.json({ success: true, site: { id: req.params.id, ...site } });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/suspend', async (req, res) => {
        try {
            const siteId = req.params.id;
            const snap = await adminDb.ref(`adminData/wpSites/${siteId}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'suspend-site', { domain: site.domain, siteId });
            const job = await waitForJob(adminDb, jobId);
            if (job.status === 'done') {
                await adminDb.ref(`adminData/wpSites/${siteId}`).update({ status: 'suspended', suspendedAt: new Date().toISOString() });
                if (site.clientEmail) {
                    const tpl = wpSuspensionEmail({ clientName: site.clientName || '', domain: site.domain, reason: req.body.reason });
                    await sendEmail(site.clientEmail, tpl.subject, tpl.html);
                }
            }
            res.json({ success: job.status === 'done', error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/unsuspend', async (req, res) => {
        try {
            const siteId = req.params.id;
            const snap = await adminDb.ref(`adminData/wpSites/${siteId}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'unsuspend-site', { domain: site.domain, siteId });
            const job = await waitForJob(adminDb, jobId);
            if (job.status === 'done') {
                await adminDb.ref(`adminData/wpSites/${siteId}`).update({ status: 'active', suspendedAt: null });
                if (site.clientEmail) {
                    const tpl = wpUnsuspensionEmail({ clientName: site.clientName || '', domain: site.domain });
                    await sendEmail(site.clientEmail, tpl.subject, tpl.html);
                }
            }
            res.json({ success: job.status === 'done', error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.delete('/sites/:id', async (req, res) => {
        try {
            const siteId = req.params.id;
            const snap = await adminDb.ref(`adminData/wpSites/${siteId}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'delete-site', { domain: site.domain, siteId, linuxUser: site.linuxUser });
            const job = await waitForJob(adminDb, jobId);
            if (job.status === 'done') {
                await adminDb.ref(`adminData/wpSites/${siteId}`).update({ status: 'terminated', terminatedAt: new Date().toISOString() });
            }
            res.json({ success: job.status === 'done', error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/provision', async (req, res) => {
        try {
            const siteId = req.params.id;
            const snap = await adminDb.ref(`adminData/wpSites/${siteId}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const allowedStates = ['pending', 'provisioning', 'provision-failed'];
            const isActiveReprovision = site.status === 'active' && !!site.provisionError;
            if (!allowedStates.includes(site.status) && !isActiveReprovision) {
                return res.status(400).json({ success: false, error: `Cannot provision a site with status: ${site.status}` });
            }
            // Cancel any stale job so the agent doesn't double-process it
            if (site.provisionJobId) {
                await adminDb.ref(`adminData/agentJobs/${site.provisionJobId}`).update({
                    status: 'cancelled',
                    cancelledAt: new Date().toISOString(),
                }).catch(() => {});
            }

            const srvSnap = await adminDb.ref(`adminData/wpServers/${site.serverId}`).once('value');
            const server = srvSnap.val();
            if (!server) return res.status(400).json({ success: false, error: 'Server not found' });

            const pkgSnap = await adminDb.ref(`adminData/wpHostingPackages/${site.packageId}`).once('value');
            const pkg = pkgSnap.val();

            const linuxUser = `ecco_u${Date.now().toString(36)}`;
            const jobId = await dispatchJob(adminDb, site.serverId, 'create-site', {
                siteId,
                domain: site.domain,
                linuxUser,
                wpAdminUser: site.wpAdminUser || 'admin',
                wpAdminEmail: site.wpAdminEmail || site.clientEmail,
                wpSiteTitle: site.wpSiteTitle || site.domain,
                phpVersion: site.phpVersion || '8.2',
                diskQuotaGB: pkg?.diskGB || 5,
                maxDatabases: pkg?.databases || 5,
                backupRetentionDays: pkg?.backupDays || 7,
                b2AccountId: server.b2AccountId,
                b2AppKey: server.b2AppKey,
                b2Bucket: server.b2Bucket,
            });

            await adminDb.ref(`adminData/wpSites/${siteId}`).update({
                status: 'provisioning',
                linuxUser,
                provisionJobId: jobId,
                provisionStartedAt: new Date().toISOString(),
            });

            res.json({ success: true, jobId, message: 'Provisioning started — check job status' });

            waitForJob(adminDb, jobId)
                .then(job => applyProvisionResult(adminDb, siteId, job, sendEmail))
                .catch(async (e) => {
                    console.error(`[WP Provision] waitForJob failed for ${siteId}:`, e.message);
                    await adminDb.ref(`adminData/wpSites/${siteId}`).update({
                        status: 'provision-failed',
                        provisionError: e.message || 'Job timed out',
                    }).catch(() => {});
                });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Recheck a stuck provisioning job ──────────────────────────────────────
    r.post('/sites/:id/recheck-provision', async (req, res) => {
        try {
            const siteId = req.params.id;
            const snap = await adminDb.ref(`adminData/wpSites/${siteId}`).once('value');
            const site = snap.val();
            if (!site) return res.status(404).json({ success: false, error: 'Site not found' });
            if (!site.provisionJobId) return res.status(400).json({ success: false, error: 'No provision job on record' });

            const jobSnap = await adminDb.ref(`adminData/agentJobs/${site.provisionJobId}`).once('value');
            const job = jobSnap.val();
            if (!job) return res.status(404).json({ success: false, error: 'Job not found in Firebase' });

            if (job.status === 'done' || job.status === 'error') {
                await applyProvisionResult(adminDb, siteId, job, sendEmail);
                return res.json({ success: true, jobStatus: job.status, message: 'Site status updated from completed job' });
            } else {
                // Job still pending/running — re-attach
                waitForJob(adminDb, site.provisionJobId)
                    .then(j => applyProvisionResult(adminDb, siteId, j, sendEmail))
                    .catch(async e => {
                        await adminDb.ref(`adminData/wpSites/${siteId}`).update({
                            status: 'provision-failed', provisionError: e.message,
                        }).catch(() => {});
                    });
                return res.json({ success: true, jobStatus: job.status, message: `Job is ${job.status} — re-attached listener` });
            }
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.get('/sites/:id/jobs', async (req, res) => {
        try {
            const siteId = req.params.id;
            const snap = await adminDb.ref('adminData/agentJobs')
                .orderByChild('payload/siteId').equalTo(siteId).limitToLast(20).once('value');
            const jobs = [];
            snap.forEach(c => { jobs.push({ id: c.key, ...c.val() }); });
            res.json({ success: true, jobs: jobs.reverse() });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Agent self-update script ───────────────────────────────────────────────
    // Returns a bash script that the VPS pipes to bash to update all agent files.
    // Protected by admin secret (same as all other admin routes).
    r.get('/agent-update-script', (req, res) => {
        try {
            const agentFiles = [
                'index.js',
                'commands/createSite.js',
                'commands/siteManagement.js',
                'commands/wordpress.js',
                'commands/fileManager.js',
                'commands/backups.js',
                'commands/staging.js',
                'commands/stats.js',
                'commands/malwareScan.js',
                'commands/subdomains.js',
            ];

            const lines = [
                '#!/bin/bash',
                'set -euo pipefail',
                'AGENT_DIR="/opt/eccohost-agent"',
                'echo "[Eccohost] Updating agent files in $AGENT_DIR..."',
                'mkdir -p "$AGENT_DIR/commands"',
            ];

            for (const relPath of agentFiles) {
                const fullPath = path.join(AGENT_DIR, relPath);
                if (!fs.existsSync(fullPath)) continue;
                const content = fs.readFileSync(fullPath, 'utf8');
                // Use a random delimiter to avoid conflicts with file content
                const delim = `ECCOHOST_FILE_${Math.random().toString(36).slice(2).toUpperCase()}`;
                lines.push(`cat > "$AGENT_DIR/${relPath}" << '${delim}'`);
                lines.push(content);
                lines.push(delim);
                lines.push(`echo "[Eccohost] Updated: ${relPath}"`);
            }

            lines.push('echo "[Eccohost] Restarting agent with PM2..."');
            lines.push('pm2 restart eccohost-agent 2>/dev/null || pm2 start "$AGENT_DIR/index.js" --name eccohost-agent');
            lines.push('pm2 save');
            lines.push('echo "[Eccohost] Agent update complete!"');

            res.set('Content-Type', 'text/plain');
            res.send(lines.join('\n') + '\n');
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Link WP Package to a service record ─────────────────────────────────
    r.patch('/services/:serviceId/link-package', async (req, res) => {
        try {
            const { serviceId } = req.params;
            const { wpPackageId } = req.body;
            if (!wpPackageId) return res.status(400).json({ success: false, error: 'wpPackageId required' });
            const pkgSnap = await adminDb.ref(`adminData/wpHostingPackages/${wpPackageId}`).once('value');
            if (!pkgSnap.exists()) return res.status(404).json({ success: false, error: 'WP Hosting Package not found' });
            await adminDb.ref(`adminData/services/${serviceId}`).update({ wpPackageId, type: 'wp-hosting' });
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── One-click approve a pending WordPress order ──────────────────────────
    r.post('/orders/:orderId/approve', async (req, res) => {
        try {
            const { orderId } = req.params;
            let { serviceId } = req.body;

            // Virtual order IDs are prefixed with svc_order_ — extract the real service ID
            const isVirtual = orderId.startsWith('svc_order_');
            const actualOrderId = isVirtual ? null : orderId;

            if (!serviceId) {
                if (isVirtual) {
                    serviceId = orderId.replace('svc_order_', '');
                } else {
                    const orderSnap = await adminDb.ref(`adminData/orders/${orderId}`).once('value');
                    if (!orderSnap.exists()) return res.status(404).json({ success: false, error: 'Order not found' });
                    serviceId = orderSnap.val().serviceId;
                    if (!serviceId) return res.status(400).json({ success: false, error: 'No service linked to this order' });
                }
            }

            const svcSnap = await adminDb.ref(`adminData/services/${serviceId}`).once('value');
            if (!svcSnap.exists()) return res.status(404).json({ success: false, error: 'Service record not found' });
            const svc = svcSnap.val();

            const wpPackageId = svc.wpPackageId || svc.productId || null;

            // Activate the service and confirm its type
            const svcUpdate = {
                type: 'wp-hosting',
                status: 'active',
                activatedAt: new Date().toISOString(),
            };
            if (wpPackageId) svcUpdate.wpPackageId = wpPackageId;
            await adminDb.ref(`adminData/services/${serviceId}`).update(svcUpdate);

            // Activate the real order record if we have one
            if (actualOrderId) {
                await adminDb.ref(`adminData/orders/${actualOrderId}`).update({
                    status: 'active',
                    approvedAt: new Date().toISOString(),
                });
            }

            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/create-pending', async (req, res) => {
        try {
            const { clientId, clientEmail, clientName, domain, serverId, packageId, phpVersion, wpAdminUser, wpAdminEmail, wpSiteTitle } = req.body;
            if (!clientId || !domain || !serverId || !packageId) {
                return res.status(400).json({ success: false, error: 'clientId, domain, serverId, packageId required' });
            }
            const siteId = genId('wps_');
            await adminDb.ref(`adminData/wpSites/${siteId}`).set({
                clientId, clientEmail: clientEmail || '', clientName: clientName || '',
                domain: domain.toLowerCase().trim(),
                serverId, packageId,
                phpVersion: phpVersion || '8.2',
                wpAdminUser: wpAdminUser || 'admin',
                wpAdminEmail: wpAdminEmail || clientEmail || '',
                wpSiteTitle: wpSiteTitle || domain,
                status: 'pending',
                createdAt: new Date().toISOString(),
                credentials: null,
                diskUsedMB: 0,
                bandwidthUsedGB: 0,
                ssl: { issued: false, autoRenew: true },
                backups: { lastAt: null, count: 0 },
                staging: { exists: false },
            });
            res.json({ success: true, siteId });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.get('/server-stats/:serverId', async (req, res) => {
        try {
            const jobId = await dispatchJob(adminDb, req.params.serverId, 'get-server-stats', {});
            const job = await waitForJob(adminDb, jobId, 15000);
            res.json({ success: job.status === 'done', stats: job.result, error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.get('/jobs', async (req, res) => {
        try {
            const snap = await adminDb.ref('adminData/agentJobs').orderByChild('createdAt').limitToLast(50).once('value');
            const jobs = [];
            snap.forEach(c => { jobs.push({ id: c.key, ...c.val() }); });
            res.json({ success: true, jobs: jobs.reverse() });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    return r;
}

// ═══════════════════════════════════════════════════════════════════════════════
// CLIENT ROUTES
// ═══════════════════════════════════════════════════════════════════════════════

export function createClientRouter(adminDb, adminAuth, sendEmail) {
    const r = Router();

    // ── Public packages list (no auth needed) ─────────────────────────────────
    function normalisePkg(key, val) {
        const pkg = { id: key, ...val };
        if (pkg.features && !Array.isArray(pkg.features)) {
            pkg.features = Object.values(pkg.features);
        } else if (!pkg.features) {
            pkg.features = [];
        }
        return pkg;
    }

    r.get('/packages', async (req, res) => {
        try {
            const snap = await adminDb.ref('adminData/wpHostingPackages').orderByChild('visible').equalTo(true).once('value');
            const packages = [];
            snap.forEach(c => { packages.push(normalisePkg(c.key, c.val())); });
            res.json({ success: true, packages });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.use(requireAuth(adminAuth));

    async function getClient(req) {
        return resolveClientFromReq(adminDb, req);
    }

    // ── List sites ────────────────────────────────────────────────────────────

    r.get('/sites', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const sites = await getWpSitesByClient(adminDb, client.id);
            res.json({ success: true, sites });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Active WP hosting service info ────────────────────────────────────────

    r.get('/service', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });

            const svcSnap = await adminDb.ref('adminData/services').orderByChild('clientId').equalTo(client.id).once('value');
            let wpService = null;
            svcSnap.forEach(s => {
                const sv = s.val();
                if (sv.type === 'wp-hosting' || sv.planType === 'wordpress') {
                    if (!wpService || sv.status === 'active') {
                        wpService = { id: s.key, ...sv };
                    }
                }
            });

            if (!wpService) {
                return res.json({ success: true, service: null, pkg: null, sitesUsed: 0 });
            }

            let pkgId = wpService.wpPackageId || null;
            // Fallback chain: if wpPackageId is missing, try to resolve it automatically.
            if (!pkgId) {
                // 1. productId IS the WP package ID when ordering from WP Hosting Packages directly
                if (wpService.productId) {
                    const directPkgSnap = await adminDb.ref(`adminData/wpHostingPackages/${wpService.productId}`).once('value');
                    if (directPkgSnap.exists()) pkgId = wpService.productId;
                }
                // 2. Fallback: look up via the legacy linked product in adminData/products
                if (!pkgId && wpService.productId) {
                    const prodSnap = await adminDb.ref(`adminData/products/${wpService.productId}`).once('value');
                    pkgId = prodSnap.val()?.wpPackageId || null;
                }
                // Self-heal: write resolved pkgId back to the service so future calls skip the fallback
                if (pkgId) {
                    await adminDb.ref(`adminData/services/${wpService.id}/wpPackageId`).set(pkgId).catch(() => {});
                }
            }
            const pkgSnap = pkgId ? await adminDb.ref(`adminData/wpHostingPackages/${pkgId}`).once('value') : null;
            const pkgVal = pkgSnap?.exists() ? pkgSnap.val() : null;
            const pkg = pkgVal ? { id: pkgId, ...pkgVal } : null;

            const existing = await getWpSitesByClient(adminDb, client.id);
            const activeSites = existing.filter(s => s.status !== 'terminated' && s.status !== 'cancelled');

            res.json({ success: true, service: wpService, pkg, sitesUsed: activeSites.length });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Order new site ────────────────────────────────────────────────────────

    r.post('/sites', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });

            const { domain, phpVersion, wpAdminUser, wpAdminEmail, wpSiteTitle } = req.body;
            if (!domain) return res.status(400).json({ success: false, error: 'domain is required' });

            // Look up client's active WP hosting service
            const svcSnap = await adminDb.ref('adminData/services').orderByChild('clientId').equalTo(client.id).once('value');
            let wpService = null;
            svcSnap.forEach(s => {
                const sv = s.val();
                if ((sv.type === 'wp-hosting' || sv.planType === 'wordpress') && sv.status === 'active') {
                    wpService = { id: s.key, ...sv };
                }
            });
            if (!wpService) {
                return res.status(403).json({ success: false, error: 'No active WordPress Hosting plan found. Please purchase a plan first.' });
            }

            // Get package limits from the service — fall back to the linked product's wpPackageId
            // for services created before the field was stored directly on the service record.
            let wpPkgId = wpService.wpPackageId || null;
            if (!wpPkgId) {
                // 1. productId IS the WP package ID when ordering from WP Hosting Packages directly
                if (wpService.productId) {
                    const directPkgSnap = await adminDb.ref(`adminData/wpHostingPackages/${wpService.productId}`).once('value');
                    if (directPkgSnap.exists()) wpPkgId = wpService.productId;
                }
                // 2. Fallback: look up via the legacy linked product in adminData/products
                if (!wpPkgId && wpService.productId) {
                    const prodSnap = await adminDb.ref(`adminData/products/${wpService.productId}`).once('value');
                    wpPkgId = prodSnap.val()?.wpPackageId || null;
                }
                if (wpPkgId) {
                    await adminDb.ref(`adminData/services/${wpService.id}/wpPackageId`).set(wpPkgId).catch(() => {});
                }
            }
            const pkgSnap = wpPkgId ? await adminDb.ref(`adminData/wpHostingPackages/${wpPkgId}`).once('value') : null;
            const pkg = pkgSnap?.exists() ? pkgSnap.val() : null;
            if (!pkg) return res.status(400).json({ success: false, error: 'Hosting package not configured for this account. Please ask your administrator to link a WP Hosting Package to your plan in the Products settings.' });

            // Enforce site count limit
            const existing = await getWpSitesByClient(adminDb, client.id);
            const activeSites = existing.filter(s => s.status !== 'terminated' && s.status !== 'cancelled');
            if (activeSites.length >= (pkg.sites || 1)) {
                return res.status(400).json({ success: false, error: `Site limit reached. Your ${pkg.name} plan allows ${pkg.sites} site(s). Upgrade your plan to add more sites.` });
            }

            // Pick a server (prefer one already used by this client, otherwise first available)
            const srvSnap = await adminDb.ref('adminData/wpServers').once('value');
            let serverId = null;
            srvSnap.forEach(c => { if (!serverId) serverId = c.key; });
            if (!serverId) return res.status(500).json({ success: false, error: 'No hosting servers configured. Please contact support.' });

            const siteId = genId('wps_');
            const domainClean = domain.toLowerCase().trim();
            const linuxUser = `ecco_u${Date.now().toString(36)}`;

            // Fetch server details needed for the provisioning job
            const srvDetailSnap = await adminDb.ref(`adminData/wpServers/${serverId}`).once('value');
            const serverDetail = srvDetailSnap.val();
            if (!serverDetail) {
                return res.status(500).json({ success: false, error: 'Hosting server configuration not found. Please contact support.' });
            }

            await adminDb.ref(`adminData/wpSites/${siteId}`).set({
                clientId: client.id,
                clientEmail: client.email || '',
                clientName: client.name || '',
                domain: domainClean,
                serverId,
                packageId: wpPkgId,
                serviceId: wpService.id,
                phpVersion: phpVersion || '8.2',
                wpAdminUser: wpAdminUser || 'admin',
                wpAdminEmail: wpAdminEmail || client.email || '',
                wpSiteTitle: wpSiteTitle || domain,
                linuxUser,
                status: 'provisioning',
                createdAt: new Date().toISOString(),
                provisionStartedAt: new Date().toISOString(),
                credentials: null,
                diskUsedMB: 0,
                bandwidthUsedGB: 0,
                ssl: { issued: false, autoRenew: true },
                backups: { lastAt: null, count: 0 },
                staging: { exists: false },
            });

            // Dispatch provisioning job immediately — no admin approval needed
            const jobId = await dispatchJob(adminDb, serverId, 'create-site', {
                siteId,
                domain: domainClean,
                linuxUser,
                wpAdminUser: wpAdminUser || 'admin',
                wpAdminEmail: wpAdminEmail || client.email || '',
                wpSiteTitle: wpSiteTitle || domain,
                phpVersion: phpVersion || '8.2',
                diskQuotaGB: pkg.diskGB || 5,
                maxDatabases: pkg.databases || 5,
                backupRetentionDays: pkg.backupDays || 7,
                b2AccountId: serverDetail.b2AccountId || '',
                b2AppKey: serverDetail.b2AppKey || '',
                b2Bucket: serverDetail.b2Bucket || '',
            });

            await adminDb.ref(`adminData/wpSites/${siteId}`).update({ provisionJobId: jobId });

            // Respond before waiting — provisioning runs asynchronously in the background
            res.json({ success: true, siteId, message: 'Site is being set up. This usually takes 2–5 minutes.' });

            // Handle job completion / failure asynchronously
            waitForJob(adminDb, jobId)
                .then(job => applyProvisionResult(adminDb, siteId, job, sendEmail))
                .catch(async (e) => {
                    console.error(`[WP Provision] Auto-provision failed for ${siteId}:`, e.message);
                    await adminDb.ref(`adminData/wpSites/${siteId}`).update({
                        status: 'provision-failed',
                        provisionError: e.message || 'Job timed out',
                    }).catch(() => {});
                });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Credentials ───────────────────────────────────────────────────────────

    r.get('/sites/:id/credentials', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            if (!site.credentials) return res.json({ success: true, credentials: null });
            const creds = decryptCredentials(site.credentials);
            res.json({ success: true, credentials: creds });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Stats ─────────────────────────────────────────────────────────────────

    r.get('/sites/:id/stats', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = snap.val();
            const jobId = await dispatchJob(adminDb, site.serverId, 'get-stats', {
                domain: site.domain,
                siteId: site.id,
                linuxUser: siteData?.linuxUser,
            });
            const job = await waitForJob(adminDb, jobId, 15000);
            if (job.status === 'done' && job.result?.diskUsedMB != null) {
                await adminDb.ref(`adminData/wpSites/${req.params.id}`).update({ diskUsedMB: job.result.diskUsedMB });
            }
            res.json({ success: job.status === 'done', stats: job.result });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── PHP version ───────────────────────────────────────────────────────────

    r.post('/sites/:id/change-php', async (req, res) => {
        try {
            const { phpVersion } = req.body;
            if (!['8.1', '8.2'].includes(phpVersion)) return res.status(400).json({ success: false, error: 'Invalid PHP version' });
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'change-php', { domain: site.domain, phpVersion });
            const job = await waitForJob(adminDb, jobId, 30000);
            if (job.status === 'done') {
                await adminDb.ref(`adminData/wpSites/${req.params.id}`).update({ phpVersion });
            }
            res.json({ success: job.status === 'done', error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── WordPress info / updates ───────────────────────────────────────────────

    r.get('/sites/:id/wp-info', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = snap.val();
            const creds = siteData?.credentials ? decryptCredentials(siteData.credentials) : null;
            const jobId = await dispatchJob(adminDb, site.serverId, 'get-wp-info', {
                domain: site.domain,
                linuxUser: siteData?.linuxUser,
            });
            const job = await waitForJob(adminDb, jobId, 30000);
            const info = job.result || {};
            if (creds) {
                info.adminUser = creds.adminUser || siteData?.wpAdminUser || 'admin';
                info.adminPassword = creds.adminPassword;
            }
            res.json({ success: job.status === 'done', info });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/update-wp', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'update-wp-core', { domain: site.domain });
            const job = await waitForJob(adminDb, jobId, 60000);
            res.json({ success: job.status === 'done', result: job.result });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/update-plugins', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'update-plugins', { domain: site.domain, plugins: req.body.plugins });
            const job = await waitForJob(adminDb, jobId, 60000);
            res.json({ success: job.status === 'done', result: job.result });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/reset-wp-password', async (req, res) => {
        try {
            const { newPassword } = req.body;
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = snap.val();
            const creds = siteData.credentials ? decryptCredentials(siteData.credentials) : {};
            const password = newPassword || crypto.randomBytes(12).toString('base64').replace(/[^a-zA-Z0-9]/g, '').substring(0, 16) + '!A1';
            const jobId = await dispatchJob(adminDb, site.serverId, 'reset-wp-password', {
                domain: site.domain,
                linuxUser: siteData?.linuxUser,
                adminUser: creds?.adminUser || siteData?.wpAdminUser || 'admin',
                newPassword: password,
            });
            const job = await waitForJob(adminDb, jobId, 30000);
            if (job.status === 'done') {
                const updatedCreds = { ...creds, adminPassword: password };
                await adminDb.ref(`adminData/wpSites/${req.params.id}`).update({ credentials: encryptCredentials(updatedCreds) });
            }
            res.json({ success: job.status === 'done', newPassword: job.status === 'done' ? password : undefined });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Backups ───────────────────────────────────────────────────────────────

    r.get('/sites/:id/backups', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'list-backups', { domain: site.domain });
            const job = await waitForJob(adminDb, jobId, 30000);
            res.json({ success: job.status === 'done', backups: job.result?.backups || [] });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/backup', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'create-backup', { domain: site.domain, siteId: site.id, linuxUser: site.linuxUser });
            const job = await waitForJob(adminDb, jobId, 120000);
            res.json({ success: job.status === 'done', result: job.result });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/restore', async (req, res) => {
        try {
            const { backupFile } = req.body;
            if (!backupFile) return res.status(400).json({ success: false, error: 'backupFile required' });
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'restore-backup', { domain: site.domain, backupFile });
            const job = await waitForJob(adminDb, jobId, 180000);
            res.json({ success: job.status === 'done', result: job.result });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Staging ───────────────────────────────────────────────────────────────

    r.post('/sites/:id/staging/create', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });

            const pkgSnap = await adminDb.ref(`adminData/wpHostingPackages/${site.packageId}`).once('value');
            const pkg = pkgSnap.val();
            if (!pkg?.staging) return res.status(403).json({ success: false, error: 'Staging not available on your plan' });

            const safeDomain = site.domain.replace(/\./g, '-');
            const stagingUrl = `staging-${safeDomain}.eccohost.com`;

            const jobId = await dispatchJob(adminDb, site.serverId, 'create-staging', {
                domain: site.domain,
                stagingDomain: stagingUrl,
            });
            const job = await waitForJob(adminDb, jobId, 120000);
            if (job.status === 'done') {
                await adminDb.ref(`adminData/wpSites/${req.params.id}/staging`).update({
                    exists: true,
                    url: `https://${stagingUrl}`,
                    createdAt: new Date().toISOString(),
                });
            }
            res.json({ success: job.status === 'done', stagingUrl: `https://${stagingUrl}`, error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/staging/push', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const safeDomain = site.domain.replace(/\./g, '-');
            const stagingUrl = `staging-${safeDomain}.eccohost.com`;
            const jobId = await dispatchJob(adminDb, site.serverId, 'push-staging', {
                domain: site.domain,
                stagingDomain: stagingUrl,
            });
            const job = await waitForJob(adminDb, jobId, 120000);
            if (job.status === 'done') {
                await adminDb.ref(`adminData/wpSites/${req.params.id}/staging`).update({ lastPushedAt: new Date().toISOString() });
            }
            res.json({ success: job.status === 'done', error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── SSL Install ───────────────────────────────────────────────────────────

    r.post('/sites/:id/install-ssl', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = snap.val();
            const linuxUser = siteData?.linuxUser;
            if (!linuxUser) return res.status(400).json({ success: false, error: 'Site not fully provisioned' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'issue-ssl', {
                domain: site.domain,
                linuxUser,
            });
            const job = await waitForJob(adminDb, jobId, 120000);
            if (job.status === 'done') {
                await adminDb.ref(`adminData/wpSites/${req.params.id}/ssl`).update({ issued: true, issuedAt: new Date().toISOString() });
            }
            res.json({ success: job.status === 'done', error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/diagnose', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = snap.val();
            if (!siteData?.linuxUser) return res.status(400).json({ success: false, error: 'Site not provisioned' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'diagnose-site', { domain: site.domain, linuxUser: siteData.linuxUser });
            const job = await waitForJob(adminDb, jobId, 60000);
            res.json({ success: job.status === 'done', result: job.result, error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/repair', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = snap.val();
            if (!siteData?.linuxUser) return res.status(400).json({ success: false, error: 'Site not provisioned' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'repair-site', { domain: site.domain, linuxUser: siteData.linuxUser });
            const job = await waitForJob(adminDb, jobId, 120000);
            res.json({ success: job.status === 'done', result: job.result, error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/fix-redis', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = snap.val();
            if (!siteData?.linuxUser) return res.status(400).json({ success: false, error: 'Site not provisioned' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'fix-redis', { domain: site.domain, linuxUser: siteData.linuxUser });
            const job = await waitForJob(adminDb, jobId, 120000);
            res.json({ success: job.status === 'done', steps: job.result?.steps, error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: 'An unexpected error occurred. Please contact support.' });
        }
    });

    // ── File Manager ──────────────────────────────────────────────────────────

    async function fmDispatch(req, res, command, extraPayload = {}) {
        const client = await getClient(req);
        if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
        const site = await getSiteOwnership(adminDb, req.params.id, client.id);
        if (!site) return res.status(404).json({ success: false, error: 'Not found' });
        const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
        const siteData = snap.val();
        const linuxUser = siteData?.linuxUser;
        if (!linuxUser) return res.status(400).json({ success: false, error: 'Site not fully provisioned' });
        const jobId = await dispatchJob(adminDb, site.serverId, command, { domain: site.domain, linuxUser, ...extraPayload });
        const job = await waitForJob(adminDb, jobId, 30000);
        return { job, site };
    }

    const fmRoutes = [
        { path: '/sites/:id/files/list', cmd: 'list-files', fields: ['path'] },
        { path: '/sites/:id/files/read', cmd: 'read-file', fields: ['path'] },
        { path: '/sites/:id/files/write', cmd: 'write-file', fields: ['path', 'content'] },
        { path: '/sites/:id/files/create-file', cmd: 'create-file', fields: ['path'] },
        { path: '/sites/:id/files/create-folder', cmd: 'create-folder', fields: ['path'] },
        { path: '/sites/:id/files/delete', cmd: 'delete-path', fields: ['path'] },
        { path: '/sites/:id/files/rename', cmd: 'rename-path', fields: ['path', 'newName'] },
        { path: '/sites/:id/files/copy', cmd: 'copy-path', fields: ['source', 'dest'] },
        { path: '/sites/:id/files/move', cmd: 'move-path', fields: ['source', 'dest'] },
        { path: '/sites/:id/files/compress', cmd: 'compress', fields: ['paths', 'dest', 'format'] },
        { path: '/sites/:id/files/extract', cmd: 'extract', fields: ['path', 'dest'] },
        { path: '/sites/:id/files/permissions', cmd: 'set-permissions', fields: ['path', 'mode'] },
    ];

    fmRoutes.forEach(({ path: p, cmd, fields }) => {
        r.post(p, async (req, res) => {
            try {
                const client = await getClient(req);
                if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
                const site = await getSiteOwnership(adminDb, req.params.id, client.id);
                if (!site) return res.status(404).json({ success: false, error: 'Not found' });
                const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
                const siteData = snap.val();
                const linuxUser = siteData?.linuxUser;
                if (!linuxUser) return res.status(400).json({ success: false, error: 'Site not provisioned' });

                // Allow browsing a subdomain's directory — must be a registered subdomain of this site
                let effectiveDomain = site.domain;
                const reqBrowseDomain = req.body.browseDomain;
                if (reqBrowseDomain && typeof reqBrowseDomain === 'string') {
                    if (reqBrowseDomain.endsWith(`.${site.domain}`)) {
                        effectiveDomain = reqBrowseDomain;
                    }
                }

                const payload = { domain: effectiveDomain, linuxUser };
                if (fields) fields.forEach(f => {
                    if (f !== 'browseDomain' && req.body[f] !== undefined) payload[f] = req.body[f];
                });
                const jobId = await dispatchJob(adminDb, site.serverId, cmd, payload);
                const job = await waitForJob(adminDb, jobId, 30000);
                res.json({ success: job.status === 'done', result: job.result, error: job.result?.error });
            } catch (e) {
                res.status(500).json({ success: false, error: e.message });
            }
        });
    });

    // ── Adminer auto-login ────────────────────────────────────────────────────

    r.post('/sites/:id/adminer-login', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = snap.val();
            const creds = siteData?.credentials ? decryptCredentials(siteData.credentials) : null;
            if (!creds) return res.status(400).json({ success: false, error: 'No credentials available' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'autologin-adminer', {
                domain: site.domain,
                linuxUser: siteData?.linuxUser,
                dbUser: creds.dbUser,
                dbPassword: creds.dbPassword,
                dbName: creds.dbName,
            });
            const job = await waitForJob(adminDb, jobId, 15000);
            res.json({ success: job.status === 'done', loginUrl: job.result?.loginUrl });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── WP Admin auto-login URL ───────────────────────────────────────────────

    r.post('/sites/:id/wp-login-url', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = snap.val();
            if (!siteData?.linuxUser) return res.status(400).json({ success: false, error: 'Site not fully provisioned' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'get-wp-login-url', {
                domain: site.domain,
                linuxUser: siteData.linuxUser,
                wpAdminUser: siteData.wpAdminUser || 'admin',
            });
            const job = await waitForJob(adminDb, jobId, 30000);
            if (job.status === 'done' && job.result?.loginUrl) {
                return res.json({ success: true, loginUrl: job.result.loginUrl });
            }
            // Return only safe, user-facing error messages — never raw system output
            const rawErr = job.result?.error || '';
            const safeErr = (rawErr && !rawErr.includes('/home/') && !rawErr.includes('wp ') && !rawErr.includes('Command failed'))
                ? rawErr
                : 'Unable to generate login link. Please try again or contact support.';
            return res.json({ success: false, error: safeErr });
        } catch (e) {
            res.status(500).json({ success: false, error: 'An unexpected error occurred. Please contact support.' });
        }
    });

    // ── Delete own site ───────────────────────────────────────────────────────

    r.delete('/sites/:id', async (req, res) => {
        try {
            const { confirmDomain } = req.body;
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            if (confirmDomain?.toLowerCase().trim() !== site.domain) {
                return res.status(400).json({ success: false, error: 'Domain confirmation does not match' });
            }
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = snap.val();
            const jobId = await dispatchJob(adminDb, site.serverId, 'delete-site', {
                domain: site.domain,
                linuxUser: siteData?.linuxUser,
            });
            const job = await waitForJob(adminDb, jobId, 120000);
            if (job.status === 'done') {
                await adminDb.ref(`adminData/wpSites/${req.params.id}`).update({
                    status: 'terminated',
                    terminatedAt: new Date().toISOString(),
                    credentials: null,
                });
            }
            res.json({ success: job.status === 'done', error: job.result?.error });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Subdomain Management ──────────────────────────────────────────────────

    r.get('/sites/:id/subdomains', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const snap = await adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains`).once('value');
            const subdomains = [];
            snap.forEach(c => { subdomains.push({ id: c.key, ...c.val() }); });
            res.json({ success: true, subdomains });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/subdomains', async (req, res) => {
        try {
            const { subdomain } = req.body;
            if (!subdomain || !/^[a-z0-9-]{1,63}$/i.test(subdomain)) {
                return res.status(400).json({ success: false, error: 'Invalid subdomain name. Use only letters, numbers and hyphens.' });
            }
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const siteSnap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = siteSnap.val();
            if (!siteData?.linuxUser) return res.status(400).json({ success: false, error: 'Site not fully provisioned yet' });
            const fullDomain = `${subdomain}.${site.domain}`;
            const existing = await adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains`).orderByChild('name').equalTo(subdomain).once('value');
            if (existing.exists()) {
                return res.status(400).json({ success: false, error: 'Subdomain already exists' });
            }
            const subdomainId = genId('sub_');
            await adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${subdomainId}`).set({
                id: subdomainId, name: subdomain, fullDomain, hasWordPress: false,
                status: 'pending', createdAt: new Date().toISOString(),
            });
            // Dispatch async — agent updates Firebase status when done
            const jobId = await dispatchJob(adminDb, site.serverId, 'create-subdomain', {
                linuxUser: siteData.linuxUser,
                subdomain,
                mainDomain: site.domain,
                subdomainId,
                siteId: req.params.id,
            });
            waitForJob(adminDb, jobId, 120000).then(job => {
                const ok = job.status === 'done' && job.result?.success;
                const errorMsg = job.result?.error || (job.status !== 'done' ? 'Agent timed out or went offline' : null);
                if (!ok) console.error(`[subdomain] create-subdomain failed for ${fullDomain} — status=${job.status} error=${errorMsg}`);
                adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${subdomainId}`).update({
                    status: ok ? 'active' : 'error',
                    ...(errorMsg ? { errorMsg } : {}),
                    jobId: null,
                });
            }).catch(err => {
                console.error(`[subdomain] create-subdomain threw for ${fullDomain}:`, err?.message);
                adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${subdomainId}`).update({
                    status: 'error', errorMsg: err?.message || 'Unexpected server error', jobId: null,
                });
            });
            return res.json({ success: true, subdomainId, fullDomain, pending: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.delete('/sites/:id/subdomains/:subId', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const siteSnap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = siteSnap.val();
            const subSnap = await adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`).once('value');
            if (!subSnap.exists()) return res.status(404).json({ success: false, error: 'Subdomain not found' });
            const sub = subSnap.val();
            // Mark as deleting immediately
            await adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`).update({ status: 'deleting' });
            // Dispatch async — remove from Firebase when agent confirms deletion
            const jobId = await dispatchJob(adminDb, site.serverId, 'delete-subdomain', {
                linuxUser: siteData?.linuxUser,
                subdomain: sub.name,
                mainDomain: site.domain,
            });
            waitForJob(adminDb, jobId, 120000).then(job => {
                if (job.status === 'done') {
                    adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`).remove();
                } else {
                    adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`).update({ status: 'error' });
                }
            }).catch(() => {
                adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`).update({ status: 'error' });
            });
            return res.json({ success: true, pending: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    r.post('/sites/:id/subdomains/:subId/install-wp', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const siteSnap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = siteSnap.val();
            const subSnap = await adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`).once('value');
            if (!subSnap.exists()) return res.status(404).json({ success: false, error: 'Subdomain not found' });
            const sub = subSnap.val();
            if (sub.hasWordPress) return res.status(400).json({ success: false, error: 'WordPress already installed on this subdomain' });
            await adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`).update({ status: 'installing-wp' });
            const pkgSnapSub = await adminDb.ref(`adminData/wpHostingPackages/${siteData?.packageId}`).once('value');
            const pkgSub = pkgSnapSub.val();
            const jobId = await dispatchJob(adminDb, site.serverId, 'install-wp-subdomain', {
                linuxUser: siteData?.linuxUser,
                subdomain: sub.name,
                mainDomain: site.domain,
                siteTitle: sub.fullDomain,
                maxDatabases: pkgSub?.databases || siteData?.databases || 5,
            });
            // Dispatch async — credentials stored in Firebase when done
            const subRef = adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`);
            waitForJob(adminDb, jobId, 300000).then(job => {
                if (job.status === 'done' && job.result?.success) {
                    const r2 = job.result;
                    subRef.update({
                        hasWordPress: true, status: 'active',
                        wpAdminUrl: r2.wpAdminUrl, wpAdminUser: r2.adminUser,
                        wpAdminPassword: r2.adminPassword,
                        dbName: r2.dbName, dbUser: r2.dbUser, dbPass: r2.dbPass,
                        installError: null,
                    });
                } else {
                    const errMsg = job.result?.error || `Job ended with status: ${job.status}`;
                    console.error(`[install-wp-subdomain] Failed for site ${req.params.id} sub ${req.params.subId}: ${errMsg}`);
                    subRef.update({ status: 'active', installError: errMsg });
                }
            }).catch(e => {
                const errMsg = e.message || 'Timeout or unknown error';
                console.error(`[install-wp-subdomain] waitForJob error for sub ${req.params.subId}: ${errMsg}`);
                subRef.update({ status: 'active', installError: errMsg });
            });
            return res.json({ success: true, pending: true });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Sync WP status for a subdomain (detect if WP is actually installed) ──

    r.post('/sites/:id/subdomains/:subId/sync-wp-status', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const siteSnap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = siteSnap.val();
            const subSnap = await adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`).once('value');
            if (!subSnap.exists()) return res.status(404).json({ success: false, error: 'Subdomain not found' });
            const sub = subSnap.val();
            if (sub.hasWordPress) return res.json({ success: true, installed: true, alreadySet: true });
            const jobId = await dispatchJob(adminDb, site.serverId, 'check-wp-subdomain', {
                linuxUser: siteData?.linuxUser,
                subdomain: sub.name,
                mainDomain: site.domain,
            });
            const job = await waitForJob(adminDb, jobId, 60000);
            if (job.status === 'done' && job.result?.installed) {
                const r2 = job.result;
                await adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`).update({
                    hasWordPress: true,
                    status: 'active',
                    wpAdminUrl: r2.wpAdminUrl || `https://${sub.fullDomain}/wp-admin`,
                    ...(r2.dbName && { dbName: r2.dbName }),
                    ...(r2.dbUser && { dbUser: r2.dbUser }),
                    ...(r2.dbPass && { dbPass: r2.dbPass }),
                });
                return res.json({ success: true, installed: true });
            }
            return res.json({ success: true, installed: false });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // ── Adminer auto-login for a subdomain ───────────────────────────────────

    r.post('/sites/:id/subdomains/:subId/adminer-login', async (req, res) => {
        try {
            const client = await getClient(req);
            if (!client) return res.status(404).json({ success: false, error: 'Client not found' });
            const site = await getSiteOwnership(adminDb, req.params.id, client.id);
            if (!site) return res.status(404).json({ success: false, error: 'Not found' });
            const siteSnap = await adminDb.ref(`adminData/wpSites/${req.params.id}`).once('value');
            const siteData = siteSnap.val();
            const subSnap = await adminDb.ref(`adminData/wpSites/${req.params.id}/subdomains/${req.params.subId}`).once('value');
            if (!subSnap.exists()) return res.status(404).json({ success: false, error: 'Subdomain not found' });
            const sub = subSnap.val();
            if (!sub.hasWordPress || !sub.dbName) return res.status(400).json({ success: false, error: 'No database credentials for this subdomain' });
            const mainCreds = siteData?.credentials ? decryptCredentials(siteData.credentials) : null;
            const dbUser = sub.dbUser || siteData?.linuxUser;
            const dbPassword = sub.dbPass || mainCreds?.dbPassword;
            if (!dbPassword) return res.status(400).json({ success: false, error: 'No database password available' });
            const jobId = await dispatchJob(adminDb, site.serverId, 'autologin-adminer', {
                domain: sub.fullDomain,
                linuxUser: siteData?.linuxUser,
                dbUser,
                dbPassword,
                dbName: sub.dbName,
            });
            const job = await waitForJob(adminDb, jobId, 15000);
            res.json({ success: job.status === 'done', loginUrl: job.result?.loginUrl });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });

    return r;
}
