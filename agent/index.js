import admin from 'firebase-admin';
import { readFileSync, existsSync } from 'fs';
import createSite from './commands/createSite.js';
import { deleteSite, suspendSite, unsuspendSite, addDomain, issueSSL } from './commands/siteManagement.js';
import { getWpInfo, updateWpCore, updatePlugins, resetWpPassword, togglePlugin, changePhp } from './commands/wordpress.js';
import { listFiles, readFile, writeFile, createFile, createFolder, deletePath, renamePath, copyPath, movePath, compress, extract, setPermissions } from './commands/fileManager.js';
import { createBackup, listBackups, restoreBackup } from './commands/backups.js';
import { createStaging, pushStaging } from './commands/staging.js';
import { getStats, getServerStats, autologinAdminer, diagnoseSite, repairSite, getWpLoginUrl, fixRedis } from './commands/stats.js';
import { scanMalware, quarantineSite, unquarantineSite } from './commands/malwareScan.js';
import { createSubdomain, deleteSubdomain, installWpSubdomain, checkWpSubdomain } from './commands/subdomains.js';
import { installN8n, installOpenWebUI, uninstallAiApp, getAiStatus, restartAiApp, getAiResources, updateAiApp } from './commands/aiApps.js';
import { setupEmailDomain, deleteEmailDomain, createMailbox, deleteMailbox, getMailboxStats, updateDkim, migrateMailbox, getMigrationStatus } from './commands/emailHosting.js';

// Load .env file so env vars survive pm2 restart after agent updates
// PM2 does not automatically load .env files — we do it manually here
const ENV_FILE = new URL('.env', import.meta.url).pathname;
if (existsSync(ENV_FILE)) {
    const lines = readFileSync(ENV_FILE, 'utf8').split('\n');
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const idx = trimmed.indexOf('=');
        if (idx < 1) continue;
        const key = trimmed.slice(0, idx).trim();
        const val = trimmed.slice(idx + 1).trim();
        if (key && !(key in process.env)) process.env[key] = val;
    }
} else {
    console.warn('[Eccohost Agent] No .env file found at', ENV_FILE);
}

// Configuration
const FIREBASE_SERVICE_ACCOUNT = process.env.FIREBASE_SERVICE_ACCOUNT_PATH || '/opt/eccohost-agent/firebase-service-account.json';
const SERVER_ID = process.env.SERVER_ID || 'srv_default';
const JOBS_PATH = `adminData/agentJobs`;
const SERVERS_PATH = `adminData/wpServers/${SERVER_ID}`;

console.log(`[Eccohost Agent] Starting -- Server ID: ${SERVER_ID}`);
if (!process.env.FIREBASE_DATABASE_URL) {
    console.error('[Eccohost Agent] FATAL: FIREBASE_DATABASE_URL is not set. Check /opt/eccohost-agent/.env');
    process.exit(1);
}

// Firebase Init
let serviceAccount;
try {
    serviceAccount = JSON.parse(readFileSync(FIREBASE_SERVICE_ACCOUNT, 'utf8'));
} catch (err) {
    console.error('[Eccohost Agent] Failed to load Firebase service account:', err.message);
    process.exit(1);
}

admin.initializeApp({
    credential: admin.credential.cert(serviceAccount),
    databaseURL: process.env.FIREBASE_DATABASE_URL,
});

const db = admin.database();

// Command dispatcher
const COMMAND_MAP = {
    'create-site': createSite,
    'delete-site': deleteSite,
    'suspend-site': suspendSite,
    'unsuspend-site': unsuspendSite,
    'add-domain': addDomain,
    'issue-ssl': issueSSL,
    'get-wp-info': getWpInfo,
    'update-wp-core': updateWpCore,
    'update-plugins': updatePlugins,
    'reset-wp-password': resetWpPassword,
    'toggle-plugin': togglePlugin,
    'change-php': changePhp,
    'list-files': listFiles,
    'read-file': readFile,
    'write-file': writeFile,
    'create-file': createFile,
    'create-folder': createFolder,
    'delete-path': deletePath,
    'rename-path': renamePath,
    'copy-path': copyPath,
    'move-path': movePath,
    'compress': compress,
    'extract': extract,
    'set-permissions': setPermissions,
    'create-backup': createBackup,
    'list-backups': listBackups,
    'restore-backup': restoreBackup,
    'create-staging': createStaging,
    'push-staging': pushStaging,
    'get-stats': getStats,
    'get-server-stats': getServerStats,
    'autologin-adminer': autologinAdminer,
    'get-wp-login-url': getWpLoginUrl,
    'fix-redis': fixRedis,
    'diagnose-site': diagnoseSite,
    'repair-site': repairSite,
    'scan-malware': scanMalware,
    'quarantine-site': quarantineSite,
    'unquarantine-site': unquarantineSite,
    'create-subdomain': createSubdomain,
    'delete-subdomain': deleteSubdomain,
    'install-wp-subdomain': installWpSubdomain,
    'check-wp-subdomain': checkWpSubdomain,
    'install-n8n':        installN8n,
    'install-openwebui':  installOpenWebUI,
    'uninstall-ai-app':   uninstallAiApp,
    'get-ai-status':      getAiStatus,
    'restart-ai-app':     restartAiApp,
    'get-ai-resources':   getAiResources,
    'update-ai-app':      updateAiApp,
    'setup-email-domain':    setupEmailDomain,
    'delete-email-domain':   deleteEmailDomain,
    'create-mailbox':        createMailbox,
    'delete-mailbox':        deleteMailbox,
    'get-mailbox-stats':     getMailboxStats,
    'update-dkim':           updateDkim,
    'migrate-mailbox':       (payload) => migrateMailbox(payload, db),
    'get-migration-status':  (payload) => getMigrationStatus(payload, db),
};

async function handleJob(jobId, job) {
    console.log(`[Agent] Handling job ${jobId}: ${job.command}`);

    await db.ref(`${JOBS_PATH}/${jobId}`).update({
        status: 'running',
        startedAt: new Date().toISOString(),
    });

    const handler = COMMAND_MAP[job.command];
    if (!handler) {
        await db.ref(`${JOBS_PATH}/${jobId}`).update({
            status: 'error',
            result: { error: `Unknown command: ${job.command}` },
            completedAt: new Date().toISOString(),
        });
        return;
    }

    try {
        const result = await handler(job.payload || {});
        await db.ref(`${JOBS_PATH}/${jobId}`).update({
            status: result.success ? 'done' : 'error',
            result,
            completedAt: new Date().toISOString(),
        });
        if (!result.success) {
            console.error(`[Agent] Job ${jobId} failed: ${result.error || 'unknown'}`);
        } else {
            console.log(`[Agent] Job ${jobId} completed: ok`);
        }
    } catch (err) {
        const detail = [err.message, err.stderr, err.stdout].filter(Boolean).join(' | ').slice(0, 2000);
        console.error(`[Agent] Job ${jobId} threw:`, detail);
        await db.ref(`${JOBS_PATH}/${jobId}`).update({
            status: 'error',
            result: { error: detail },
            completedAt: new Date().toISOString(),
        });
    }
}

// Heartbeat
async function heartbeat() {
    try {
        await db.ref(SERVERS_PATH).update({
            agentStatus: 'online',
            lastSeen: new Date().toISOString(),
        });
    } catch (err) {
        console.error('[Agent] Heartbeat failed:', err.message);
    }
}

// Job listener
const processingJobs = new Set();

function startListening() {
    const jobsRef = db.ref(JOBS_PATH).orderByChild('serverId').equalTo(SERVER_ID);

    jobsRef.on('child_added', async (snap) => {
        const jobId = snap.key;
        const job = snap.val();

        if (job.status !== 'pending') return;
        if (processingJobs.has(jobId)) return;

        processingJobs.add(jobId);
        try {
            await handleJob(jobId, job);
        } finally {
            processingJobs.delete(jobId);
        }
    });

    jobsRef.on('child_changed', async (snap) => {
        const jobId = snap.key;
        const job = snap.val();

        if (job.status !== 'pending') return;
        if (processingJobs.has(jobId)) return;

        processingJobs.add(jobId);
        try {
            await handleJob(jobId, job);
        } finally {
            processingJobs.delete(jobId);
        }
    });

    console.log(`[Agent] Listening for jobs on server: ${SERVER_ID}`);
}

// Startup
heartbeat();
setInterval(heartbeat, 60000);
startListening();

process.on('SIGTERM', async () => {
    console.log('[Agent] SIGTERM received -- shutting down');
    await db.ref(SERVERS_PATH).update({ agentStatus: 'offline' }).catch(() => {});
    process.exit(0);
});

process.on('uncaughtException', (err) => {
    console.error('[Agent] Uncaught exception:', err);
});

process.on('unhandledRejection', (err) => {
    console.error('[Agent] Unhandled rejection:', err);
});
