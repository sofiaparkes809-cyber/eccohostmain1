import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const execAsync = promisify(exec);

export async function diagnoseSite({ domain, linuxUser }) {
    const vhostDir = `/usr/local/lsws/conf/vhosts/${domain}`;
    const siteDir = `/home/${linuxUser}/sites/${domain}`;
    const publicHtml = `${siteDir}/public_html`;
    const OLS_LOG = '/usr/local/lsws/logs/error.log';
    const siteLog = `${siteDir}/logs/error.log`;

    const run = async (cmd) => {
        try { return (await execAsync(cmd)).stdout.trim(); } catch (e) { return `ERR: ${e.message}`; }
    };

    const olsLogTail = await run(`tail -80 "${OLS_LOG}" 2>/dev/null`);
    const siteLogTail = fs.existsSync(siteLog) ? await run(`tail -50 "${siteLog}"`) : '(no site error log)';
    const permPublicHtml = await run(`ls -la "${siteDir}/"`);
    // Check home dir separately — 750 blocks OLS worker (nobody) from traversing to docRoot
    const permHomeDir = await run(`stat -c '%a %U %n' "/home/${linuxUser}" 2>/dev/null`);
    const vhconf = fs.existsSync(`${vhostDir}/vhconf.conf`) ? fs.readFileSync(`${vhostDir}/vhconf.conf`, 'utf8') : '(not found)';
    const lsphpBins = await run(`ls -la /usr/local/lsws/lsphp*/bin/lsphp 2>/dev/null`);
    const lsphpProcs = await run(`ps aux | grep lsphp | grep -v grep | head -10`);
    const sslCert = await run(`ls -la /etc/letsencrypt/live/${domain}/ 2>/dev/null`);
    const httpdExcerpt = await run(`grep -A5 "virtualhost ${domain}" /usr/local/lsws/conf/httpd_config.conf 2>/dev/null`);
    const listenerExcerpt = await run(`grep -A8 "SSL_${domain.replace(/[^a-zA-Z0-9]/g, '_')}" /usr/local/lsws/conf/httpd_config.conf 2>/dev/null`);
    // OLS process is named 'litespeed', not 'lshttpd'
    const olsRunning = await run(`pgrep -x litespeed | head -1`);
    const portCheck = await run(`ss -tlnp | grep -E ':(80|443)'`);
    // Quick HTTP check to see what OLS actually serves for this domain
    const curlTest = await run(`curl -s -o /dev/null -w "%{http_code}" --max-time 5 -H "Host: ${domain}" http://localhost/ 2>/dev/null`);

    return {
        success: true,
        olsRunning: !!olsRunning,
        portCheck,
        homeDirPerms: permHomeDir,
        curlHttpCode: curlTest,
        olsLog: olsLogTail,
        siteLog: siteLogTail,
        permissions: permPublicHtml,
        vhconf,
        lsphpBins,
        lsphpProcs,
        sslCert,
        httpdExcerpt,
        listenerExcerpt,
    };
}

export async function repairSite({ domain, linuxUser }) {
    const vhostDir = `/usr/local/lsws/conf/vhosts/${domain}`;
    const siteDir = `/home/${linuxUser}/sites/${domain}`;
    const publicHtml = `${siteDir}/public_html`;
    const OLS = '/usr/local/lsws/bin/lswsctrl';
    const steps = [];

    const run = async (cmd, label) => {
        try { await execAsync(cmd); steps.push(`OK: ${label}`); }
        catch (e) { steps.push(`WARN: ${label} — ${e.message.slice(0, 120)}`); }
    };

    const homeDir = `/home/${linuxUser}`;

    // 1. Fix home directory: 711 allows OLS worker (nobody) to traverse into docRoot
    //    750 blocks nobody (other=---), causing OLS to return 403 on all requests
    await run(`chmod 711 "${homeDir}"`, 'chmod 711 home dir (fix OLS nobody traversal)');
    // 2. Fix ownership
    await run(`chown -R ${linuxUser}:${linuxUser} "${siteDir}"`, 'chown site dir');
    // 3. Directories 755, files 644 (standard WordPress permissions)
    await run(`find "${publicHtml}" -type d -exec chmod 755 {} \\;`, 'chmod dirs 755');
    await run(`find "${publicHtml}" -type f -exec chmod 644 {} \\;`, 'chmod files 644');
    // wp-config.php should be 640
    await run(`chmod 640 "${publicHtml}/wp-config.php" 2>/dev/null`, 'chmod wp-config 640');

    // 4. Fix SSL listener block (ensure secure 1 + correct keyFile/certFile/map)
    const httpdConf = '/usr/local/lsws/conf/httpd_config.conf';
    const certDir = `/etc/letsencrypt/live/${domain}`;
    if (fs.existsSync(httpdConf) && fs.existsSync(certDir)) {
        let content = fs.readFileSync(httpdConf, 'utf8');
        const listenerName = `SSL_${domain.replace(/[^a-zA-Z0-9]/g, '_')}`;
        const keyFile = `${certDir}/privkey.pem`;
        const certFile = `${certDir}/fullchain.pem`;
        // 'secure 1' is required — tells OLS to enable TLS mode on this listener
        const correctBlock = `\nlistener ${listenerName} {\n  address                 *:443\n  secure                  1\n  keyFile                 ${keyFile}\n  certFile                ${certFile}\n  map                     ${domain} ${domain}\n}\n`;
        if (content.includes(`listener ${listenerName}`)) {
            // Replace existing block entirely (fixes stale 'secure 1' field)
            content = content.replace(
                new RegExp(`\\nlistener ${listenerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{[\\s\\S]*?\\}\\n`),
                correctBlock
            );
            steps.push('OK: SSL listener block rewritten (secure 1 + keyFile + certFile + map)');
        } else {
            content += correctBlock;
            steps.push('OK: SSL listener added');
        }
        fs.writeFileSync(httpdConf, content);
    }

    // 4. Ensure the Default (HTTP) listener maps this domain
    if (fs.existsSync(httpdConf)) {
        let content = fs.readFileSync(httpdConf, 'utf8');
        if (!content.includes(`map                     ${domain} ${domain}`)) {
            content = content.replace(/(listener Default \{[\s\S]*?)(^\})/m, (m, p1, p2) =>
                p1 + `  map                     ${domain} ${domain}\n` + p2
            );
            fs.writeFileSync(httpdConf, content);
            steps.push('OK: Added missing Default listener map');
        } else {
            steps.push('OK: Default listener map already present');
        }
    }

    // 5. Restart OLS — 'restart' handles stale pidfiles; fall back to 'start' if stopped
    let olsStarted = false;
    try { await execAsync(`${OLS} restart`); olsStarted = true; steps.push('OK: OLS restarted'); } catch {}
    if (!olsStarted) {
        try { await execAsync(`${OLS} start`); olsStarted = true; steps.push('OK: OLS started'); } catch {}
    }
    if (!olsStarted) { steps.push('WARN: OLS could not start — check error log below'); }

    // 6. Read OLS error log for insight (read AFTER start attempt to capture startup errors)
    let olsLog = '';
    try { olsLog = fs.readFileSync('/usr/local/lsws/logs/error.log', 'utf8').split('\n').slice(-80).join('\n'); } catch { olsLog = '(could not read OLS error log)'; }

    return { success: true, steps, olsLog, olsStarted };
}

function parseDiskToMB(str) {
    if (!str) return 0;
    const s = str.trim().toUpperCase();
    const num = parseFloat(s);
    if (isNaN(num)) return 0;
    if (s.endsWith('G')) return Math.round(num * 1024);
    if (s.endsWith('M')) return Math.round(num);
    if (s.endsWith('K')) return Math.round(num / 1024);
    return Math.round(num / (1024 * 1024)); // bytes
}

export async function getStats({ domain, linuxUser }) {
    try {
        const siteDir = `/home/${linuxUser}/sites/${domain}/public_html`;
        const diskOut = await execAsync(`du -sh "${siteDir}" 2>/dev/null`).catch(() => ({ stdout: '0\t' }));
        const diskRaw = diskOut.stdout.trim().split('\t')[0];
        const diskUsedMB = parseDiskToMB(diskRaw);

        const phpOut = await execAsync(`/usr/local/lsws/lsphp82/bin/lsphp -v 2>/dev/null | head -1`).catch(() => ({ stdout: '' }));
        const phpVersion = phpOut.stdout.match(/PHP (\d+\.\d+)/)?.[1] || 'unknown';

        const sslConf = `/etc/letsencrypt/live/${domain}/cert.pem`;
        let sslExpiry = null;
        if (fs.existsSync(sslConf)) {
            const certOut = await execAsync(`openssl x509 -enddate -noout -in "${sslConf}" 2>/dev/null`).catch(() => ({ stdout: '' }));
            sslExpiry = certOut.stdout.replace('notAfter=', '').trim();
        }

        const processOut = await execAsync(`pgrep -u ${linuxUser} -c . 2>/dev/null`).catch(() => ({ stdout: '0' }));
        const processes = parseInt(processOut.stdout.trim()) || 0;

        return {
            success: true,
            diskUsed: diskRaw,
            diskUsedMB,
            phpVersion,
            sslExpiry,
            processes,
            status: 'active',
        };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function getServerStats() {
    try {
        const memOut = await execAsync(`free -m | awk '/^Mem:/{print $2,$3}'`).catch(() => ({ stdout: '0 0' }));
        const [memTotal, memUsed] = memOut.stdout.trim().split(' ').map(Number);

        const diskOut = await execAsync(`df -BG / | awk 'NR==2{print $2,$3,$4}'`).catch(() => ({ stdout: '0G 0G 0G' }));
        const [diskTotal, diskUsed, diskAvail] = diskOut.stdout.trim().split(' ');

        const cpuOut = await execAsync(`top -bn1 | grep 'Cpu(s)' | awk '{print $2+$4}'`).catch(() => ({ stdout: '0' }));
        const cpuUsed = parseFloat(cpuOut.stdout.trim()) || 0;

        const sitesOut = await execAsync(`ls /usr/local/lsws/conf/vhosts/ 2>/dev/null | wc -l`).catch(() => ({ stdout: '0' }));
        const sitesCount = parseInt(sitesOut.stdout.trim()) || 0;

        const uptimeOut = await execAsync(`uptime -p`).catch(() => ({ stdout: '' }));

        return {
            success: true,
            ram: { totalMB: memTotal, usedMB: memUsed, freeMB: memTotal - memUsed },
            disk: { total: diskTotal, used: diskUsed, available: diskAvail },
            cpu: { usedPercent: cpuUsed },
            sitesCount,
            uptime: uptimeOut.stdout.trim(),
            agentVersion: '1.0.0',
        };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function getWpLoginUrl({ domain, linuxUser, wpAdminUser }) {
    try {
        const publicHtml = `/home/${linuxUser}/sites/${domain}/public_html`;

        // Verify the WordPress root exists before attempting anything
        if (!fs.existsSync(`${publicHtml}/wp-load.php`)) {
            return { success: false, error: 'WordPress installation not found for this site.' };
        }

        // Generate a one-time cryptographic token — the token IS the security
        // (160 bits of entropy; practically unguessable)
        const token = crypto.randomBytes(20).toString('hex');
        const autologinFile = `${publicHtml}/_ecco_login_${token}.php`;

        // Self-contained autologin PHP — no WP-CLI dependency.
        // The file self-deletes on the VERY FIRST LINE so it cannot be replayed.
        // It then finds the administrator user and sets a WordPress auth cookie.
        const php = `<?php
// One-time autologin — self-destructs on first request
@unlink(__FILE__);
define('ABSPATH', dirname(__FILE__) . '/');
require_once dirname(__FILE__) . '/wp-load.php';

// Find administrator user (prefer the configured username, fall back to first admin)
$login = ${JSON.stringify(wpAdminUser || 'admin')};
$user  = get_user_by('login', $login);
if (!$user || !in_array('administrator', (array)$user->roles, true)) {
    $admins = get_users(['role' => 'administrator', 'number' => 1, 'fields' => 'all']);
    $user   = !empty($admins) ? $admins[0] : null;
}
if (!$user) {
    wp_die('No administrator account found. <a href="' . esc_url(wp_login_url()) . '">Log in manually.</a>');
}

wp_set_auth_cookie($user->ID, false);
wp_redirect(admin_url());
exit;
?>`;

        fs.writeFileSync(autologinFile, php, { mode: 0o644 });

        return { success: true, loginUrl: `https://${domain}/_ecco_login_${token}.php` };
    } catch (err) {
        // Never expose internal paths or command details in errors returned to callers
        const msg = err.message || '';
        if (msg.includes('ENOENT') || msg.includes('no such file')) {
            return { success: false, error: 'WordPress installation not found for this site.' };
        }
        if (msg.includes('EACCES') || msg.includes('permission denied')) {
            return { success: false, error: 'Permission denied writing to the site directory.' };
        }
        return { success: false, error: 'Unable to generate login link. Please try again or contact support.' };
    }
}

export async function autologinAdminer({ domain, linuxUser, dbUser, dbPassword, dbName }) {
    try {
        const publicHtml = `/home/${linuxUser}/sites/${domain}/public_html`;

        // Ensure a cached Adminer single-file exists
        const adminerCached = `${publicHtml}/_ecco_adminer.php`;
        if (!fs.existsSync(adminerCached)) {
            try {
                const { stdout } = await execAsync(
                    `curl -fsSL --max-time 20 https://www.adminer.org/latest.php -o ${adminerCached} 2>&1 && echo OK`
                );
                if (!stdout.includes('OK')) throw new Error('Download failed');
                fs.chmodSync(adminerCached, 0o644);
            } catch {
                return { success: false, error: 'Could not download Adminer. Please check server internet access.' };
            }
        }

        // Write a one-time entry file that auto-submits credentials to Adminer and then self-deletes
        const token = crypto.randomBytes(20).toString('hex');
        const filePath = `${publicHtml}/_ecco_db_${token}.php`;
        const escapedUser = dbUser.replace(/'/g, "\\'");
        const escapedPass = dbPassword.replace(/'/g, "\\'");
        const escapedDb   = dbName.replace(/'/g, "\\'");

        const php = `<?php
// One-time auto-login bridge — self-deletes on first access
@unlink(__FILE__);
$adminer = 'https://${domain}/_ecco_adminer.php';
$u = '${escapedUser}';
$p = '${escapedPass}';
$d = '${escapedDb}';
echo '<!DOCTYPE html><html><body style="background:#1a1a2e;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">';
echo '<div style="text-align:center;color:#eee;font-family:sans-serif;">';
echo '<p style="font-size:18px">Opening Database Manager...</p>';
echo '</div>';
echo '<form method="POST" action="' . htmlspecialchars($adminer) . '" id="f" style="display:none">';
echo '<input name="auth[driver]" value="server">';
echo '<input name="auth[server]" value="127.0.0.1">';
echo '<input name="auth[username]" value="' . htmlspecialchars($u) . '">';
echo '<input name="auth[password]" value="' . htmlspecialchars($p) . '">';
echo '<input name="auth[db]" value="' . htmlspecialchars($d) . '">';
echo '</form>';
echo '<script>document.getElementById("f").submit();</script>';
echo '</body></html>';
?>`;

        fs.writeFileSync(filePath, php, { mode: 0o644 });
        return { success: true, loginUrl: `https://${domain}/_ecco_db_${token}.php` };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function fixRedis({ domain, linuxUser }) {
    const steps = [];
    const publicHtml = `/home/${linuxUser}/sites/${domain}/public_html`;

    try {
        // 1. Ensure Redis server is running
        await execAsync(
            `systemctl start redis-server 2>/dev/null || systemctl start redis 2>/dev/null || service redis-server start 2>/dev/null || true`
        ).catch(() => {});
        await new Promise(r => setTimeout(r, 1500));

        const { stdout: ping } = await execAsync(`redis-cli ping 2>/dev/null || echo "FAIL"`).catch(() => ({ stdout: 'FAIL' }));
        if (ping.trim() === 'PONG') {
            steps.push('Redis server: running (PONG)');
        } else {
            await execAsync(`apt-get install -y redis-server 2>/dev/null || true`).catch(() => {});
            await execAsync(`systemctl enable redis-server 2>/dev/null; systemctl start redis-server 2>/dev/null || true`).catch(() => {});
            await new Promise(r => setTimeout(r, 2000));
            const { stdout: ping2 } = await execAsync(`redis-cli ping 2>/dev/null || echo "FAIL"`).catch(() => ({ stdout: 'FAIL' }));
            steps.push(ping2.trim() === 'PONG'
                ? 'Redis server: installed and started'
                : 'Redis server: could not start automatically — please start it manually');
        }

        if (!fs.existsSync(`${publicHtml}/wp-load.php`)) {
            steps.push('WordPress not found at expected path — skipped plugin configuration');
            return { success: true, steps };
        }

        // 2. Remove the conflicting redis-cache plugin's object-cache.php drop-in
        const objectCachePath = `${publicHtml}/wp-content/object-cache.php`;
        if (fs.existsSync(objectCachePath)) {
            const content = fs.readFileSync(objectCachePath, 'utf8');
            if (content.includes('Till') || content.includes('redis-cache') || content.includes('till@kruss')) {
                fs.unlinkSync(objectCachePath);
                steps.push('Removed conflicting object-cache.php drop-in');
            }
        }

        // Also delete the plugin directory if it still exists
        const pluginDir = `${publicHtml}/wp-content/plugins/redis-cache`;
        if (fs.existsSync(pluginDir)) {
            await execAsync(`rm -rf "${pluginDir}"`).catch(() => {});
            steps.push('Deleted redis-cache plugin directory');
        }

        // 3. Configure LSCWP Redis settings using PHP CLI (most reliable — works regardless of WP-CLI version)
        //    LSCWP v4+ stores ALL options in ONE row: option_name='litespeed.conf', value=serialized array.
        //    We read it, patch the object-cache keys, and write it back.
        const PHP_CLI_CANDIDATES = ['/usr/bin/php8.3', '/usr/bin/php8.2', '/usr/bin/php8.1', '/usr/bin/php8.0', '/usr/local/bin/php', '/usr/bin/php'];
        const phpBin = PHP_CLI_CANDIDATES.find(p => fs.existsSync(p)) || 'php';

        const phpScript = `<?php
$_SERVER['HTTP_HOST'] = '${domain}';
$_SERVER['REQUEST_URI'] = '/';
require_once '${publicHtml}/wp-load.php';

$results = [];

// ── A. Update the main litespeed.conf option array (LSCWP v4+) ─────────────
$conf = get_option('litespeed.conf');
if (is_array($conf)) {
    $conf['object']            = 1;
    $conf['object-kind']       = 1;   // 1 = Redis, 0 = Memcached
    $conf['object-host']       = '127.0.0.1';
    $conf['object-port']       = 6379;
    $conf['object-life']       = 3600;
    $conf['object-persistent'] = 1;
    update_option('litespeed.conf', $conf);
    $results[] = 'Updated litespeed.conf array: object-kind=1 object-port=6379';
} else {
    $results[] = 'litespeed.conf is not an array (may be older LSCWP or not installed)';
}

// ── B. Also write individual-row fallback (some LSCWP builds use these) ────
$individual = [
    'litespeed.conf.object'            => 1,
    'litespeed.conf.object-kind'       => 1,
    'litespeed.conf.object-host'       => '127.0.0.1',
    'litespeed.conf.object-port'       => 6379,
    'litespeed.conf.object-life'       => 3600,
    'litespeed.conf.object-persistent' => 1,
];
foreach ($individual as $key => $val) {
    update_option($key, $val);
}
$results[] = 'Wrote individual litespeed.conf.object-* options';

// ── C. Deactivate the conflicting standalone redis-cache plugin ─────────────
if (function_exists('deactivate_plugins')) {
    include_once ABSPATH . 'wp-admin/includes/plugin.php';
    if (is_plugin_active('redis-cache/redis-cache.php')) {
        deactivate_plugins('redis-cache/redis-cache.php');
        $results[] = 'Deactivated redis-cache plugin';
    }
}

// ── D. Purge all LiteSpeed Cache ────────────────────────────────────────────
do_action('litespeed_purge_all');
$results[] = 'Purged LiteSpeed Cache';

echo implode("\\n", $results) . "\\n";
`;

        const scriptPath = `/tmp/_ecco_fix_redis_${domain.replace(/\./g, '_')}.php`;
        fs.writeFileSync(scriptPath, phpScript, 'utf8');

        let phpOut = '';
        try {
            const { stdout } = await execAsync(
                `sudo -u ${linuxUser} ${phpBin} "${scriptPath}" 2>&1 || ${phpBin} "${scriptPath}" 2>&1`,
                { maxBuffer: 2 * 1024 * 1024, timeout: 60000 }
            );
            phpOut = stdout.trim();
        } finally {
            fs.unlinkSync(scriptPath);
        }

        if (phpOut) {
            phpOut.split('\n').filter(Boolean).forEach(line => steps.push(line));
        }
        steps.push('LSCWP Redis configuration complete');

        return { success: true, steps };
    } catch (err) {
        return { success: false, error: 'Redis fix failed. Please check server configuration.', steps };
    }
}
