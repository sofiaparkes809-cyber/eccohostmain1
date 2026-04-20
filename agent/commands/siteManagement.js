import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';

const execAsync = promisify(exec);

export async function deleteSite({ domain, linuxUser }) {
    const steps = [];
    try {
        const vhostDir = `/usr/local/lsws/conf/vhosts/${domain}`;
        if (fs.existsSync(vhostDir)) {
            fs.rmSync(vhostDir, { recursive: true, force: true });
        }

        const httpdConf = '/usr/local/lsws/conf/httpd_config.conf';
        if (fs.existsSync(httpdConf)) {
            let content = fs.readFileSync(httpdConf, 'utf8');
            content = content.replace(new RegExp(`\\nvirtualhost ${domain.replace('.', '\\.')} \\{[\\s\\S]*?^\\}`, 'm'), '');
            fs.writeFileSync(httpdConf, content);
        }
        steps.push('vhost removed');

        const dbSnap = await execAsync(`mysql -e "SHOW DATABASES LIKE 'wp_%'" 2>/dev/null`).catch(() => ({ stdout: '' }));
        const dbRow = dbSnap.stdout.split('\n').find(l => l.includes(linuxUser?.replace('ecco_', '')));
        if (dbRow) {
            const dbName = dbRow.trim();
            await execAsync(`mysql -e "DROP DATABASE IF EXISTS \\\`${dbName}\\\`"`).catch(() => {});
        }
        steps.push('database removed');

        if (linuxUser && linuxUser.startsWith('ecco_')) {
            await execAsync(`userdel -r ${linuxUser}`).catch(() => {});
        }
        steps.push('user removed');

        await execAsync(`/usr/local/lsws/bin/lswsctrl restart`).catch(() => {});
        steps.push('server reloaded');

        return { success: true, steps };
    } catch (err) {
        return { success: false, error: err.message, steps };
    }
}

export async function suspendSite({ domain }) {
    try {
        const vhostDir = `/usr/local/lsws/conf/vhosts/${domain}`;
        const suspendConf = `
rewrite  {
  enable                  1
  rules                   <<<END_RULES
RewriteEngine On
RewriteCond %{REQUEST_URI} !^/suspended\\.html$
RewriteRule ^ /suspended.html [R=503,L]
END_RULES
}`;
        const suspendHtml = `<!DOCTYPE html>
<html><head><title>Account Suspended</title>
<style>body{font-family:Arial,sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#f9fafb}
.box{text-align:center;padding:48px;background:#fff;border-radius:8px;box-shadow:0 2px 8px rgba(0,0,0,.1);max-width:480px}
h1{color:#dc2626;margin-bottom:8px}p{color:#6b7280}a{color:#2563eb}</style>
</head><body><div class="box"><h1>Account Suspended</h1>
<p>This site has been suspended due to a billing issue.</p>
<p>Please <a href="https://eccohost.com/client-area">log in to your account</a> to resolve any outstanding invoices.</p>
</div></body></html>`;

        if (fs.existsSync(vhostDir)) {
            let conf = fs.readFileSync(`${vhostDir}/vhconf.conf`, 'utf8');
            const docRootMatch = conf.match(/docRoot\s+(\S+)/);
            if (docRootMatch) {
                const publicHtml = docRootMatch[1];
                fs.writeFileSync(`${publicHtml}/suspended.html`, suspendHtml);
            }
            if (!conf.includes('ECCO_SUSPENDED')) {
                conf = conf.replace(/rewrite\s+\{[\s\S]*?\}/, `# ECCO_SUSPENDED\n${suspendConf}`);
                fs.writeFileSync(`${vhostDir}/vhconf.conf`, conf);
            }
        }
        await execAsync(`/usr/local/lsws/bin/lswsctrl restart`).catch(() => {});
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function unsuspendSite({ domain }) {
    try {
        const vhostDir = `/usr/local/lsws/conf/vhosts/${domain}`;
        if (fs.existsSync(`${vhostDir}/vhconf.conf`)) {
            let conf = fs.readFileSync(`${vhostDir}/vhconf.conf`, 'utf8');
            conf = conf.replace(/# ECCO_SUSPENDED\n[\s\S]*?END_RULES\n\}/, `rewrite  {
  enable                  1
  autoLoadHtaccess        1
  rules                   <<<END_RULES
RewriteEngine On
RewriteBase /
RewriteRule ^index\\.php$ - [L]
RewriteCond %{REQUEST_FILENAME} !-f
RewriteCond %{REQUEST_FILENAME} !-d
RewriteRule . /index.php [L]
END_RULES
}`);
            fs.writeFileSync(`${vhostDir}/vhconf.conf`, conf);
        }
        await execAsync(`/usr/local/lsws/bin/lswsctrl restart`).catch(() => {});
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function addDomain({ domain, newDomain, linuxUser }) {
    try {
        const siteDir = `/home/${linuxUser}/sites/${domain}`;
        const vhostDir = `/usr/local/lsws/conf/vhosts/${newDomain}`;
        await execAsync(`mkdir -p ${vhostDir}`);
        const conf = `docRoot                   ${siteDir}/public_html
vhDomain                  ${newDomain}
enableGzip                1
index  {
  useServer               0
  indexFiles              index.php, index.html
}
`;
        fs.writeFileSync(`${vhostDir}/vhconf.conf`, conf);
        execAsync(`certbot certonly --webroot --webroot-path ${siteDir}/public_html -d ${newDomain} --non-interactive --agree-tos --email admin@eccohost.com`).catch(() => {});
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function issueSSL({ domain, linuxUser }) {
    const OLS = '/usr/local/lsws/bin/lswsctrl';
    const httpdConf = '/usr/local/lsws/conf/httpd_config.conf';

    function certbotLog() {
        try { return fs.readFileSync('/var/log/letsencrypt/letsencrypt.log', 'utf8').split('\n').slice(-60).join('\n'); } catch { return ''; }
    }

    function buildSslListenerBlock(listenerName, keyFile, certFile) {
        // 'secure 1' is required — OLS uses it to enable TLS mode on the listener
        return `\nlistener ${listenerName} {\n  address                 *:443\n  secure                  1\n  keyFile                 ${keyFile}\n  certFile                ${certFile}\n  map                     ${domain} ${domain}\n}\n`;
    }

    async function configureOlsSSL() {
        const certDir = `/etc/letsencrypt/live/${domain}`;
        const keyFile = `${certDir}/privkey.pem`;
        const certFile = `${certDir}/fullchain.pem`;
        let content = fs.readFileSync(httpdConf, 'utf8');
        const listenerName = `SSL_${domain.replace(/[^a-zA-Z0-9]/g, '_')}`;
        if (content.includes(`listener ${listenerName}`)) {
            // Replace any existing block (may have stale 'secure 1' field that breaks OLS)
            content = content.replace(
                new RegExp(`\\nlistener ${listenerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\}\\n`),
                buildSslListenerBlock(listenerName, keyFile, certFile)
            );
        } else {
            content += buildSslListenerBlock(listenerName, keyFile, certFile);
        }
        fs.writeFileSync(httpdConf, content);
    }

    async function startOls() {
        // restart handles stale pidfiles; fall back to start if OLS was fully stopped
        try { await execAsync(`${OLS} restart`); return null; } catch {}
        try { await execAsync(`${OLS} start`); return null; } catch {}
        // If still failing, read error log to understand why
        return certbotLog().replace('/var/log/letsencrypt/letsencrypt.log', '') ||
               (() => { try { return fs.readFileSync('/usr/local/lsws/logs/error.log', 'utf8').split('\n').slice(-30).join('\n'); } catch { return 'Could not read OLS error log'; } })();
    }

    try {
        const publicHtml = `/home/${linuxUser}/sites/${domain}/public_html`;
        await execAsync(`mkdir -p ${publicHtml}/.well-known/acme-challenge`).catch(() => {});

        // Strategy 1: webroot (apex only — most lenient, doesn't need www DNS)
        try {
            await execAsync(`certbot certonly --webroot --webroot-path ${publicHtml} -d ${domain} --non-interactive --agree-tos --email admin@eccohost.com --preferred-challenges http-01`);
            await configureOlsSSL();
            const olsErr = await startOls();
            if (olsErr) return { success: false, error: `SSL issued but OLS failed to restart:\n${olsErr}` };
            return { success: true, method: 'webroot' };
        } catch (e1) {
            // Strategy 2: standalone — stop OLS briefly, use certbot's own HTTP server
            try {
                await execAsync(`${OLS} stop`).catch(() => {});
                await execAsync(`certbot certonly --standalone -d ${domain} --non-interactive --agree-tos --email admin@eccohost.com --preferred-challenges http-01`);
                await configureOlsSSL();
                const olsErr = await startOls();
                if (olsErr) return { success: false, error: `SSL issued but OLS failed to restart:\n${olsErr}` };
                return { success: true, method: 'standalone' };
            } catch (e2) {
                await startOls(); // always try to bring OLS back up
                const log = certbotLog();
                return {
                    success: false,
                    error: `Webroot failed: ${e1.message}\n\nStandalone failed: ${e2.message}\n\n--- certbot log ---\n${log}`,
                };
            }
        }
    } catch (err) {
        await startOls();
        return { success: false, error: err.message };
    }
}
