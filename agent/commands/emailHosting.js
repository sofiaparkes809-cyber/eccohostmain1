import { exec } from 'child_process';
import { promisify } from 'util';
import https from 'https';
import http from 'http';

const execAsync = promisify(exec);
const EXEC_OPTS = { maxBuffer: 50 * 1024 * 1024 };

// ── Load env vars ─────────────────────────────────────────────────────────────
const MAILCOW_API_URL  = process.env.MAILCOW_API_URL  || '';
const MAILCOW_API_KEY  = process.env.MAILCOW_API_KEY  || '';
const WEBMAIL_URL      = process.env.WEBMAIL_URL      || '';

// ── Helpers ───────────────────────────────────────────────────────────────────

async function run(cmd, opts = {}) {
    const { stdout, stderr } = await execAsync(cmd, { ...EXEC_OPTS, ...opts });
    return { stdout: (stdout || '').trim(), stderr: (stderr || '').trim() };
}

function mailcowRequest(method, path, body = null) {
    return new Promise((resolve, reject) => {
        if (!MAILCOW_API_URL || !MAILCOW_API_KEY) {
            return reject(new Error('MAILCOW_API_URL or MAILCOW_API_KEY not set in agent .env'));
        }

        const url = new URL(path, MAILCOW_API_URL);
        const isHttps = url.protocol === 'https:';
        const lib = isHttps ? https : http;

        const bodyStr = body ? JSON.stringify(body) : null;
        const options = {
            hostname: url.hostname,
            port: url.port || (isHttps ? 443 : 80),
            path: url.pathname + url.search,
            method,
            headers: {
                'X-API-Key': MAILCOW_API_KEY,
                'Content-Type': 'application/json',
                ...(bodyStr ? { 'Content-Length': Buffer.byteLength(bodyStr) } : {}),
            },
            // Allow self-signed certs on LAN mailcow installs
            rejectUnauthorized: false,
        };

        const req = lib.request(options, res => {
            let data = '';
            res.on('data', chunk => { data += chunk; });
            res.on('end', () => {
                try { resolve({ status: res.statusCode, body: JSON.parse(data) }); }
                catch { resolve({ status: res.statusCode, body: data }); }
            });
        });

        req.on('error', reject);
        if (bodyStr) req.write(bodyStr);
        req.end();
    });
}

// ── setup-email-domain ────────────────────────────────────────────────────────
// payload: { siteId, domain }
export async function setupEmailDomain(payload) {
    const { siteId, domain } = payload;
    if (!siteId || !domain) return { success: false, error: 'siteId and domain are required' };

    try {
        // Add domain to Mailcow
        const addRes = await mailcowRequest('POST', '/api/v1/add/domain', {
            domain,
            description: `EccoHost site ${siteId}`,
            aliases: 0,
            mailboxes: 10,
            defquota: 3072,
            maxquota: 10240,
            quota: 10240,
            active: 1,
            restart_sogo: 0,
        });

        if (addRes.status !== 200 && addRes.status !== 201) {
            const msg = JSON.stringify(addRes.body);
            // Ignore "domain already exists" as idempotent
            if (!msg.toLowerCase().includes('already')) {
                return { success: false, error: `Mailcow add domain failed: ${msg}` };
            }
        }

        // Fetch DKIM key for this domain
        const dkimRes = await mailcowRequest('GET', `/api/v1/get/dkim/${domain}`);
        const dkimPublic = dkimRes.body?.dkim_txt || dkimRes.body?.txt || null;
        const dkimSelector = dkimRes.body?.dkim_selector || 'dkim';

        return {
            success: true,
            domain,
            dkimPublic,
            dkimSelector,
            webmailUrl: WEBMAIL_URL || 'https://eccomail.com',
        };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ── delete-email-domain ───────────────────────────────────────────────────────
// payload: { domain }
export async function deleteEmailDomain(payload) {
    const { domain } = payload;
    if (!domain) return { success: false, error: 'domain is required' };

    try {
        const res = await mailcowRequest('POST', '/api/v1/delete/domain', [domain]);
        if (res.status !== 200) {
            return { success: false, error: `Mailcow delete domain failed: ${JSON.stringify(res.body)}` };
        }
        return { success: true, domain };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ── create-mailbox ────────────────────────────────────────────────────────────
// payload: { siteId, localPart, domain, password, quotaMB }
export async function createMailbox(payload) {
    const { siteId, localPart, domain, password, quotaMB = 1024 } = payload;
    if (!localPart || !domain || !password) {
        return { success: false, error: 'localPart, domain, and password are required' };
    }

    try {
        const res = await mailcowRequest('POST', '/api/v1/add/mailbox', {
            local_part: localPart,
            domain,
            password,
            password2: password,
            quota: quotaMB,
            active: 1,
            force_pw_update: 0,
            tls_enforce_in: 0,
            tls_enforce_out: 0,
        });

        if (res.status !== 200 && res.status !== 201) {
            const msg = JSON.stringify(res.body);
            return { success: false, error: `Mailcow create mailbox failed: ${msg}` };
        }

        return {
            success: true,
            address: `${localPart}@${domain}`,
            quotaMB,
            webmailUrl: WEBMAIL_URL || 'https://eccomail.com',
        };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ── delete-mailbox ────────────────────────────────────────────────────────────
// payload: { address }  e.g. john@domain.com
export async function deleteMailbox(payload) {
    const { address } = payload;
    if (!address) return { success: false, error: 'address is required' };

    try {
        const res = await mailcowRequest('POST', '/api/v1/delete/mailbox', [address]);
        if (res.status !== 200) {
            return { success: false, error: `Mailcow delete mailbox failed: ${JSON.stringify(res.body)}` };
        }
        return { success: true, address };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ── get-mailbox-stats ─────────────────────────────────────────────────────────
// payload: { domain }
export async function getMailboxStats(payload) {
    const { domain } = payload;
    if (!domain) return { success: false, error: 'domain is required' };

    try {
        const res = await mailcowRequest('GET', `/api/v1/get/mailbox/all/${domain}`);
        if (res.status !== 200) {
            return { success: false, error: `Mailcow get mailboxes failed: ${JSON.stringify(res.body)}` };
        }

        const mailboxes = Object.values(res.body || {}).map(m => ({
            address: m.username,
            name: m.name,
            quotaMB: Number(m.quota) || 0,
            usedMB: Math.round((Number(m.quota_used) || 0) / 1024 / 1024),
            messages: Number(m.messages) || 0,
            active: m.active === 1 || m.active === '1',
        }));

        return { success: true, domain, mailboxes };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ── update-dkim ───────────────────────────────────────────────────────────────
// payload: { domain }
export async function updateDkim(payload) {
    const { domain } = payload;
    if (!domain) return { success: false, error: 'domain is required' };

    try {
        // Generate new DKIM key
        const genRes = await mailcowRequest('POST', '/api/v1/add/dkim', {
            dkim_selector: 'dkim',
            domain,
            key_size: 2048,
        });

        if (genRes.status !== 200) {
            return { success: false, error: `Mailcow generate DKIM failed: ${JSON.stringify(genRes.body)}` };
        }

        // Fetch new key
        const dkimRes = await mailcowRequest('GET', `/api/v1/get/dkim/${domain}`);
        const dkimPublic = dkimRes.body?.dkim_txt || dkimRes.body?.txt || null;

        return { success: true, domain, dkimPublic, dkimSelector: 'dkim' };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ── migrate-mailbox ───────────────────────────────────────────────────────────
// payload: {
//   migrationId, siteId,
//   sourceHost, sourcePort, sourceUser, sourcePass, sourceSSL,
//   destAddress, destPass
// }
// Streams progress lines to Firebase: adminData/emailMigrations/{migrationId}/progress
export async function migrateMailbox(payload, db) {
    const {
        migrationId, siteId,
        sourceHost, sourcePort = 993, sourceUser, sourcePass, sourceSSL = true,
        destAddress, destPass,
    } = payload;

    if (!migrationId || !sourceHost || !sourceUser || !sourcePass || !destAddress || !destPass) {
        return { success: false, error: 'migrationId, sourceHost, sourceUser, sourcePass, destAddress, destPass are required' };
    }

    // Determine destination IMAP host from Mailcow config
    const destHost = MAILCOW_API_URL
        ? new URL(MAILCOW_API_URL).hostname
        : 'localhost';

    // SSL flags
    const srcSslFlag = sourceSSL ? '' : '--nossl1';
    const dstSslFlag = '--ssl2';

    // Build imapsync command
    const cmd = [
        'imapsync',
        '--host1', sourceHost,
        '--port1', sourcePort,
        '--user1', `"${sourceUser}"`,
        '--password1', `"${sourcePass}"`,
        sourceSSL ? '--ssl1' : '--nossl1',
        '--host2', destHost,
        '--port2', '993',
        '--user2', `"${destAddress}"`,
        '--password2', `"${destPass}"`,
        '--ssl2',
        '--nofoldersizes',
        '--noexpungeaftereach',
        '--useheader', 'ALL',
        '--syncinternaldates',
        '--addheader',
        '--noreleasecheck',
        '--nolog',
    ].join(' ');

    // Update Firebase status to running
    if (db) {
        await db.ref(`adminData/emailMigrations/${migrationId}`).update({
            status: 'running',
            startedAt: new Date().toISOString(),
            progress: [],
        });
    }

    return new Promise(resolve => {
        const child = exec(cmd, { ...EXEC_OPTS, timeout: 3600000 });
        const progressLines = [];
        let emailsMigrated = 0;

        const pushLine = async (line) => {
            if (!line.trim()) return;
            progressLines.push(line);
            // Extract message count from imapsync output
            const match = line.match(/(\d+)\s+messages/i);
            if (match) emailsMigrated = Math.max(emailsMigrated, parseInt(match[1]));

            if (db) {
                await db.ref(`adminData/emailMigrations/${migrationId}/progress`).set(
                    progressLines.slice(-100) // keep last 100 lines
                ).catch(() => {});
            }
        };

        child.stdout?.on('data', async data => {
            const lines = data.toString().split('\n');
            for (const line of lines) await pushLine(line);
        });

        child.stderr?.on('data', async data => {
            const lines = data.toString().split('\n');
            for (const line of lines) await pushLine(`[stderr] ${line}`);
        });

        child.on('close', async (code) => {
            const success = code === 0;
            if (db) {
                await db.ref(`adminData/emailMigrations/${migrationId}`).update({
                    status: success ? 'done' : 'failed',
                    completedAt: new Date().toISOString(),
                    emailsMigrated,
                    exitCode: code,
                }).catch(() => {});
            }
            resolve({
                success,
                migrationId,
                emailsMigrated,
                exitCode: code,
                error: success ? null : `imapsync exited with code ${code}`,
            });
        });
    });
}

// ── get-migration-status ──────────────────────────────────────────────────────
// payload: { migrationId }
export async function getMigrationStatus(payload, db) {
    const { migrationId } = payload;
    if (!migrationId) return { success: false, error: 'migrationId is required' };

    if (!db) return { success: false, error: 'No database connection' };

    try {
        const snap = await db.ref(`adminData/emailMigrations/${migrationId}`).once('value');
        const migration = snap.val();
        if (!migration) return { success: false, error: 'Migration not found' };
        return { success: true, migration };
    } catch (err) {
        return { success: false, error: err.message };
    }
}
