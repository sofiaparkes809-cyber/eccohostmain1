import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';

const execAsync = promisify(exec);
const EXEC_OPTS = { maxBuffer: 50 * 1024 * 1024 };

// ── Helpers ───────────────────────────────────────────────────────────────────

async function run(cmd, opts = {}) {
    const { stdout, stderr } = await execAsync(cmd, { ...EXEC_OPTS, ...opts });
    return { stdout: (stdout || '').trim(), stderr: (stderr || '').trim() };
}

function nginxConfig(domain, port, extraHeaders = '') {
    return `server {
    listen 80;
    server_name ${domain};

    location / {
        proxy_pass http://127.0.0.1:${port};
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_connect_timeout 60s;
        proxy_send_timeout 60s;
        proxy_read_timeout 120s;
        proxy_buffering off;
${extraHeaders}    }
}
`;
}

async function ensureDockerInstalled() {
    try {
        await run('docker --version');
    } catch {
        await run('curl -fsSL https://get.docker.com | sh');
    }
}

async function ensureNginxInstalled() {
    try {
        await run('nginx -v');
    } catch {
        await run('apt-get install -y nginx');
    }
}

async function nginxReload() {
    await run('nginx -t && systemctl reload nginx');
}

async function issueSsl(domain) {
    try {
        await run(`certbot --nginx -d ${domain} --non-interactive --agree-tos --email admin@eccohost.com --redirect`, { timeout: 120000 });
        return true;
    } catch (e) {
        console.warn(`[AI Agent] SSL issue skipped for ${domain}:`, e.message?.slice(0, 200));
        return false;
    }
}

// ── install-n8n ───────────────────────────────────────────────────────────────
// payload: { siteId, domain, port, adminEmail, adminPassword, timezone }
export async function installN8n(payload) {
    const { siteId, domain, port, adminEmail = 'admin@example.com', adminPassword, timezone = 'UTC' } = payload;

    if (!siteId || !domain || !port) {
        return { success: false, error: 'siteId, domain, and port are required' };
    }

    const containerName = `n8n_${siteId}`;
    const volumeName = `n8n_data_${siteId}`;

    try {
        await ensureDockerInstalled();
        await ensureNginxInstalled();

        // Stop + remove existing container if any (idempotent)
        await run(`docker stop ${containerName} 2>/dev/null || true`);
        await run(`docker rm ${containerName} 2>/dev/null || true`);

        // Pull latest n8n image
        await run('docker pull n8nio/n8n:latest', { timeout: 300000 });

        // Build env vars for n8n
        const envVars = [
            `-e GENERIC_TIMEZONE=${timezone}`,
            `-e TZ=${timezone}`,
            `-e N8N_HOST=${domain}`,
            `-e N8N_PROTOCOL=https`,
            `-e N8N_PORT=443`,
            `-e WEBHOOK_URL=https://${domain}/`,
            `-e N8N_EDITOR_BASE_URL=https://${domain}/`,
        ];
        if (adminEmail) envVars.push(`-e N8N_BASIC_AUTH_ACTIVE=false`);

        const dockerCmd = [
            'docker run -d',
            `--name ${containerName}`,
            `--restart always`,
            `-p 127.0.0.1:${port}:5678`,
            `-v ${volumeName}:/home/node/.n8n`,
            ...envVars,
            'n8nio/n8n:latest',
        ].join(' ');

        await run(dockerCmd);

        // Wait for container to be healthy
        await new Promise(r => setTimeout(r, 3000));

        // Nginx vhost (extra header for n8n cookie forwarding)
        const vhostPath = `/etc/nginx/sites-available/${domain}`;
        const vhostEnabled = `/etc/nginx/sites-enabled/${domain}`;
        const conf = nginxConfig(domain, port);
        fs.writeFileSync(vhostPath, conf, 'utf8');
        if (!fs.existsSync(vhostEnabled)) {
            await run(`ln -s ${vhostPath} ${vhostEnabled}`);
        }
        await nginxReload();

        // SSL
        const sslIssued = await issueSsl(domain);

        // Check container is running
        const { stdout: statusOut } = await run(`docker inspect -f '{{.State.Running}}' ${containerName}`);
        const running = statusOut.trim() === 'true';

        return {
            success: true,
            appName: 'n8n',
            domain,
            port,
            url: `https://${domain}`,
            sslIssued,
            containerName,
            running,
        };
    } catch (err) {
        const detail = [err.message, err.stderr, err.stdout].filter(Boolean).join(' | ').slice(0, 2000);
        return { success: false, error: detail };
    }
}

// ── install-openwebui ─────────────────────────────────────────────────────────
// payload: { siteId, domain, port }
export async function installOpenWebUI(payload) {
    const { siteId, domain, port } = payload;

    if (!siteId || !domain || !port) {
        return { success: false, error: 'siteId, domain, and port are required' };
    }

    const containerName = `openwebui_${siteId}`;
    const volumeName = `openwebui_data_${siteId}`;

    try {
        await ensureDockerInstalled();
        await ensureNginxInstalled();

        // Stop + remove existing
        await run(`docker stop ${containerName} 2>/dev/null || true`);
        await run(`docker rm ${containerName} 2>/dev/null || true`);

        // Pull latest Open WebUI
        await run('docker pull ghcr.io/open-webui/open-webui:main', { timeout: 600000 });

        const dockerCmd = [
            'docker run -d',
            `--name ${containerName}`,
            `--restart always`,
            `-p 127.0.0.1:${port}:8080`,
            `-v ${volumeName}:/app/backend/data`,
            '-e WEBUI_AUTH=true',
            `'-e WEBUI_URL=https://${domain}'`,
            'ghcr.io/open-webui/open-webui:main',
        ].join(' ');

        await run(dockerCmd);

        // Wait for startup (Open WebUI takes a bit longer)
        await new Promise(r => setTimeout(r, 8000));

        // Nginx vhost
        const vhostPath = `/etc/nginx/sites-available/${domain}`;
        const vhostEnabled = `/etc/nginx/sites-enabled/${domain}`;
        const conf = nginxConfig(domain, port);
        fs.writeFileSync(vhostPath, conf, 'utf8');
        if (!fs.existsSync(vhostEnabled)) {
            await run(`ln -s ${vhostPath} ${vhostEnabled}`);
        }
        await nginxReload();

        // SSL
        const sslIssued = await issueSsl(domain);

        const { stdout: statusOut } = await run(`docker inspect -f '{{.State.Running}}' ${containerName}`);
        const running = statusOut.trim() === 'true';

        return {
            success: true,
            appName: 'openwebui',
            domain,
            port,
            url: `https://${domain}`,
            sslIssued,
            containerName,
            running,
        };
    } catch (err) {
        const detail = [err.message, err.stderr, err.stdout].filter(Boolean).join(' | ').slice(0, 2000);
        return { success: false, error: detail };
    }
}

// ── uninstall-ai-app ──────────────────────────────────────────────────────────
// payload: { siteId, appName } — appName: 'n8n' | 'openwebui'
export async function uninstallAiApp(payload) {
    const { siteId, appName, domain } = payload;
    if (!siteId || !appName) return { success: false, error: 'siteId and appName are required' };

    const prefix = appName === 'n8n' ? 'n8n' : 'openwebui';
    const containerName = `${prefix}_${siteId}`;
    const volumeName = `${prefix}_data_${siteId}`;

    try {
        await run(`docker stop ${containerName} 2>/dev/null || true`);
        await run(`docker rm ${containerName} 2>/dev/null || true`);
        await run(`docker volume rm ${volumeName} 2>/dev/null || true`);

        // Remove Nginx vhost if domain provided
        if (domain) {
            const vhostEnabled = `/etc/nginx/sites-enabled/${domain}`;
            const vhostPath = `/etc/nginx/sites-available/${domain}`;
            await run(`rm -f ${vhostEnabled} ${vhostPath}`);
            await nginxReload().catch(() => {});
        }

        return { success: true, appName, containerName };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ── get-ai-status ─────────────────────────────────────────────────────────────
// payload: { siteId, apps: ['n8n', 'openwebui'] }
export async function getAiStatus(payload) {
    const { siteId, apps = [] } = payload;
    if (!siteId) return { success: false, error: 'siteId is required' };

    const result = {};
    for (const appName of apps) {
        const prefix = appName === 'n8n' ? 'n8n' : 'openwebui';
        const containerName = `${prefix}_${siteId}`;
        try {
            const { stdout } = await run(`docker inspect -f '{{.State.Running}}|{{.State.Status}}|{{.State.StartedAt}}' ${containerName} 2>/dev/null || echo "missing||"`);
            const [running, status, startedAt] = stdout.split('|');
            result[appName] = {
                containerName,
                running: running.trim() === 'true',
                status: status.trim() || 'not_found',
                startedAt: startedAt.trim() || null,
            };
        } catch {
            result[appName] = { containerName, running: false, status: 'not_found', startedAt: null };
        }
    }

    return { success: true, apps: result };
}

// ── restart-ai-app ────────────────────────────────────────────────────────────
// payload: { siteId, appName }
export async function restartAiApp(payload) {
    const { siteId, appName } = payload;
    if (!siteId || !appName) return { success: false, error: 'siteId and appName are required' };

    const prefix = appName === 'n8n' ? 'n8n' : 'openwebui';
    const containerName = `${prefix}_${siteId}`;

    try {
        await run(`docker restart ${containerName}`);
        return { success: true, containerName };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

// ── get-ai-resources ──────────────────────────────────────────────────────────
// payload: { siteId, apps: ['n8n', 'openwebui'] }
export async function getAiResources(payload) {
    const { siteId, apps = [] } = payload;
    if (!siteId) return { success: false, error: 'siteId is required' };

    const result = {};
    for (const appName of apps) {
        const prefix = appName === 'n8n' ? 'n8n' : 'openwebui';
        const containerName = `${prefix}_${siteId}`;
        try {
            const { stdout } = await run(
                `docker stats --no-stream --format "{{.CPUPerc}}|{{.MemUsage}}|{{.MemPerc}}" ${containerName} 2>/dev/null || echo "N/A|N/A|N/A"`
            );
            const [cpu, mem, memPerc] = stdout.split('|');
            result[appName] = { cpu: cpu.trim(), mem: mem.trim(), memPerc: memPerc.trim() };
        } catch {
            result[appName] = { cpu: 'N/A', mem: 'N/A', memPerc: 'N/A' };
        }
    }

    return { success: true, resources: result };
}

// ── update-ai-app ─────────────────────────────────────────────────────────────
// payload: { siteId, appName, domain, port }
export async function updateAiApp(payload) {
    const { siteId, appName, domain, port } = payload;
    if (!siteId || !appName || !port) return { success: false, error: 'siteId, appName, and port are required' };

    if (appName === 'n8n') {
        return installN8n({ siteId, domain, port });
    } else if (appName === 'openwebui') {
        return installOpenWebUI({ siteId, domain, port });
    }
    return { success: false, error: `Unknown app: ${appName}` };
}
