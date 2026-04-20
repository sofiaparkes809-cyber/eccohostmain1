import fs from 'fs';
import { exec, execSync } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

function run(cmd, opts = {}) {
    return execAsync(cmd, { timeout: 90000, maxBuffer: 10 * 1024 * 1024, ...opts });
}

// Mirrors the path layout used by createSite.js / fileManager.js
function siteDir(linuxUser, fullDomain) {
    return `/home/${linuxUser}/sites/${fullDomain}`;
}
function docRoot(linuxUser, fullDomain) {
    return `${siteDir(linuxUser, fullDomain)}/public_html`;
}

const LSWS_CONF = '/usr/local/lsws/conf/httpd_config.conf';
const PHP_CLI_CANDIDATES = ['/usr/bin/php8.3', '/usr/bin/php8.2', '/usr/bin/php8.1', '/usr/bin/php8.0', '/usr/local/bin/php', '/usr/bin/php'];

function detectPhpBin() {
    return PHP_CLI_CANDIDATES.find(p => fs.existsSync(p)) || 'php';
}

function detectLsphpVer() {
    if (fs.existsSync('/usr/bin/lsphp83')) return { ver: 'lsphp83', bin: '/usr/bin/lsphp83' };
    if (fs.existsSync('/usr/bin/lsphp82')) return { ver: 'lsphp82', bin: '/usr/bin/lsphp82' };
    if (fs.existsSync('/usr/bin/lsphp81')) return { ver: 'lsphp81', bin: '/usr/bin/lsphp81' };
    return { ver: 'lsphp82', bin: '/usr/bin/lsphp82' };
}

function generateVhostConfig({ fullDomain, dr, linuxUser, lsphpVer, phpBin }) {
    const logsDir = `${siteDir(linuxUser, fullDomain)}/logs`;
    return `docRoot                   ${dr}
vhDomain                  ${fullDomain}
vhAliases                 www.${fullDomain}
adminEmails               admin@eccohost.com
enableGzip                1
enableBr                  1
setUIDMode                2

index  {
  useServer               0
  indexFiles              index.php, index.html
}

errorlog ${logsDir}/error.log {
  useServer               0
  logLevel                WARN
  rollingSize             10M
}

accesslog ${logsDir}/access.log {
  useServer               0
  logFormat               "%h %l %u %t \\"%r\\" %>s %b"
  logHeaders              5
  rollingSize             10M
}

scripthandler  {
  add                     lsapi:${lsphpVer} php
}

extprocessor ${lsphpVer} {
  type                    lsapi
  address                 UDS://tmp/lshttpd/${lsphpVer}.sock
  maxConns                35
  env                     PHP_LSAPI_CHILDREN=35
  initTimeout             60
  retryTimeout            0
  persistConn             1
  respBuffer              0
  autoStart               2
  path                    ${phpBin}
  backlog                 100
  instances               1
  extUser                 ${linuxUser}
  extGroup                ${linuxUser}
  memSoftLimit            2047M
  memHardLimit            2047M
  procSoftLimit           400
  procHardLimit           500
}

rewrite  {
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
}

context /.well-known/acme-challenge/ {
  location                ${dr}/.well-known/acme-challenge/
  allowBrowse             1
}

context /wp-content/uploads/ {
  location                ${dr}/wp-content/uploads/
  allowBrowse             1
  accessControl  {
    deny                  .php
  }
}
`;
}

function addVhostToHttpd(fullDomain, vhostDir) {
    const entry = `
virtualhost ${fullDomain} {
  vhRoot                  ${vhostDir}/
  configFile              ${vhostDir}/vhconf.conf
  allowSymbolLink         1
  enableScript            1
  restrained              0
}`;
    let content = fs.readFileSync(LSWS_CONF, 'utf8');
    if (content.includes(`virtualhost ${fullDomain}`)) return; // already there
    const insertAt = content.lastIndexOf('\nlistener');
    if (insertAt > -1) {
        content = content.substring(0, insertAt) + entry + content.substring(insertAt);
    } else {
        content += entry;
    }
    // Add listener mapping
    if (!content.includes(`mapping ${fullDomain}`)) {
        content = content.replace(/(listener Default \{[\s\S]*?)(^\})/m, (m, p1, p2) =>
            p1 + `  map                     ${fullDomain} ${fullDomain}\n` + p2
        );
    }
    fs.writeFileSync(LSWS_CONF, content, 'utf8');
}

function removeVhostFromHttpd(fullDomain) {
    if (!fs.existsSync(LSWS_CONF)) return;
    let content = fs.readFileSync(LSWS_CONF, 'utf8');
    const escaped = fullDomain.replace(/\./g, '\\.').replace(/\[/g, '\\[');
    // Remove the virtualhost block (multiline)
    const vhRe = new RegExp(`\\n?virtualhost ${escaped} \\{[\\s\\S]*?\\}`, 'g');
    content = content.replace(vhRe, '');
    // Remove listener map entry
    content = content.replace(new RegExp(`[ \\t]*map[ \\t]+${escaped}[ \\t]+${escaped}[ \\t]*\\n?`, 'g'), '');
    fs.writeFileSync(LSWS_CONF, content, 'utf8');
}

// ── createSubdomain ────────────────────────────────────────────────────────

export async function createSubdomain(payload) {
    const { linuxUser, subdomain, mainDomain } = payload;
    if (!linuxUser || !subdomain || !mainDomain) {
        return { success: false, error: 'linuxUser, subdomain, and mainDomain are required' };
    }

    const fullDomain = `${subdomain}.${mainDomain}`;
    const dr = docRoot(linuxUser, fullDomain);
    const sd = siteDir(linuxUser, fullDomain);
    const logsDir = `${sd}/logs`;
    const vhostDir = `/usr/local/lsws/conf/vhosts/${fullDomain}`;
    const { ver: lsphpVer, bin: phpBin } = detectLsphpVer();

    try {
        // 1. Create directory structure
        fs.mkdirSync(dr, { recursive: true });
        fs.mkdirSync(logsDir, { recursive: true });
        await run(`chown -R ${linuxUser}:${linuxUser} "${sd}"`);
        await run(`chmod 711 "/home/${linuxUser}"`);
        await run(`chmod 755 "${dr}"`);

        // 2. Write a placeholder index.php
        const indexContent = `<?php echo '<h1>${fullDomain} is ready!</h1><p>Your subdomain is active.</p>'; ?>`;
        fs.writeFileSync(`${dr}/index.php`, indexContent, 'utf8');
        await run(`chown ${linuxUser}:${linuxUser} "${dr}/index.php"`);

        // 3. Write OLS vhost config
        fs.mkdirSync(vhostDir, { recursive: true });
        const vhconf = generateVhostConfig({ fullDomain, dr, linuxUser, lsphpVer, phpBin });
        fs.writeFileSync(`${vhostDir}/vhconf.conf`, vhconf, 'utf8');

        // 4. Add virtualhost entry to httpd_config.conf
        addVhostToHttpd(fullDomain, vhostDir);

        // 5. Reload OLS
        await run(`/usr/local/lsws/bin/lswsctrl restart`).catch(() => run(`/usr/local/lsws/bin/lswsctrl start`));

        // 6. Issue SSL (non-blocking — may take a moment for DNS to propagate)
        run(`certbot certonly --webroot --webroot-path "${dr}" -d ${fullDomain} --non-interactive --agree-tos --email admin@eccohost.com 2>&1`).catch(() => {});

        return { success: true, fullDomain, docRoot: dr };
    } catch (err) {
        const detail = [err.message, err.stderr, err.stdout].filter(Boolean).join(' | ').slice(0, 2000);
        return { success: false, error: detail };
    }
}

// ── deleteSubdomain ────────────────────────────────────────────────────────

export async function deleteSubdomain(payload) {
    const { linuxUser, subdomain, mainDomain } = payload;
    if (!linuxUser || !subdomain || !mainDomain) {
        return { success: false, error: 'linuxUser, subdomain, and mainDomain are required' };
    }

    const fullDomain = `${subdomain}.${mainDomain}`;
    const sd = siteDir(linuxUser, fullDomain);
    const vhostDir = `/usr/local/lsws/conf/vhosts/${fullDomain}`;

    try {
        // Remove site files
        if (fs.existsSync(sd)) await run(`rm -rf "${sd}"`).catch(() => {});

        // Remove vhost config directory
        if (fs.existsSync(vhostDir)) await run(`rm -rf "${vhostDir}"`).catch(() => {});

        // Remove from httpd_config.conf
        removeVhostFromHttpd(fullDomain);

        // Reload OLS
        await run(`/usr/local/lsws/bin/lswsctrl restart`).catch(() => {});

        // Revoke / delete SSL cert (best-effort)
        run(`certbot delete --cert-name ${fullDomain} --non-interactive 2>&1`).catch(() => {});

        return { success: true };
    } catch (err) {
        const detail = [err.message, err.stderr, err.stdout].filter(Boolean).join(' | ').slice(0, 2000);
        return { success: false, error: detail };
    }
}

// ── installWpSubdomain ─────────────────────────────────────────────────────

function countUserDatabases(linuxUser) {
    const stripped = linuxUser.replace('ecco_', '');
    try {
        const stdout = execSync('mysql -BN -e "SHOW DATABASES"', { encoding: 'utf8', timeout: 15000 });
        return stdout.split('\n').map(l => l.trim()).filter(l =>
            l.startsWith(`wp_${stripped}`) || l.startsWith(`${linuxUser}_sub_`)
        ).length;
    } catch { return 0; }
}

// ── checkWpSubdomain ───────────────────────────────────────────────────────
// Detects whether WordPress is installed at a subdomain by checking for
// wp-config.php and reading DB credentials from it via WP-CLI.

export async function checkWpSubdomain(payload) {
    const { linuxUser, subdomain, mainDomain } = payload;
    if (!linuxUser || !subdomain || !mainDomain) {
        return { success: false, error: 'linuxUser, subdomain, and mainDomain are required' };
    }
    const fullDomain = `${subdomain}.${mainDomain}`;
    const dr = docRoot(linuxUser, fullDomain);
    const wpConfig = `${dr}/wp-config.php`;

    if (!fs.existsSync(wpConfig)) {
        return { success: true, installed: false };
    }

    // WP is installed — read DB creds and admin URL via WP-CLI
    const phpBin = detectPhpBin();
    const wpEnv = { ...process.env, WP_CLI_PHP: phpBin };
    const wpExec = (cmd) => execAsync(cmd, { env: wpEnv, maxBuffer: 5 * 1024 * 1024, timeout: 30000 });
    const WP = `wp --path="${dr}" --allow-root`;

    try {
        const [dbNameR, dbUserR, dbPassR] = await Promise.all([
            wpExec(`${WP} config get DB_NAME 2>/dev/null`).then(r => r.stdout.trim()).catch(() => ''),
            wpExec(`${WP} config get DB_USER 2>/dev/null`).then(r => r.stdout.trim()).catch(() => ''),
            wpExec(`${WP} config get DB_PASSWORD 2>/dev/null`).then(r => r.stdout.trim()).catch(() => ''),
        ]);
        return {
            success: true,
            installed: true,
            wpAdminUrl: `https://${fullDomain}/wp-admin`,
            dbName: dbNameR,
            dbUser: dbUserR,
            dbPass: dbPassR,
        };
    } catch {
        // Even if WP-CLI fails, we know WP is installed
        return { success: true, installed: true, wpAdminUrl: `https://${fullDomain}/wp-admin` };
    }
}

// ── installWpSubdomain ─────────────────────────────────────────────────────

export async function installWpSubdomain(payload) {
    const {
        linuxUser, subdomain, mainDomain,
        dbName, dbUser, dbPass,
        siteTitle, adminUser, adminEmail, adminPassword,
        maxDatabases = 5,
    } = payload;
    if (!linuxUser || !subdomain || !mainDomain) {
        return { success: false, error: 'linuxUser, subdomain, and mainDomain are required' };
    }

    const fullDomain = `${subdomain}.${mainDomain}`;
    const dr = docRoot(linuxUser, fullDomain);
    const phpBin = detectPhpBin();

    const resolvedDbName = (dbName || `${linuxUser}_sub_${subdomain}`).slice(0, 64);
    // Use a subdomain-specific MySQL user so multiple subdomains never share one user.
    // If the caller supplies a dbUser (e.g. on retry) keep it; otherwise derive a unique name.
    // MySQL username limit is 32 chars — truncate if needed.
    const defaultDbUser = `${linuxUser}_s_${subdomain}`.slice(0, 32);
    const resolvedDbUser = (dbUser || defaultDbUser).slice(0, 32);
    const resolvedDbPass = dbPass || (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));
    const resolvedTitle = siteTitle || fullDomain;
    const resolvedAdminUser = adminUser || 'admin';
    const resolvedAdminEmail = adminEmail || `admin@${mainDomain}`;
    const resolvedAdminPass = adminPassword || (Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2));

    const wpEnv = { ...process.env, WP_CLI_PHP: phpBin };
    const wpExec = (cmd) => execAsync(cmd, { env: wpEnv, maxBuffer: 20 * 1024 * 1024, timeout: 300000 });
    const WP = `wp --path="${dr}" --allow-root`;

    try {
        // Check database quota
        const currentDbCount = countUserDatabases(linuxUser);
        if (currentDbCount >= maxDatabases) {
            return { success: false, error: `MySQL database limit reached (${currentDbCount}/${maxDatabases}). Upgrade your plan to add more databases.` };
        }

        // Ensure doc root exists with correct ownership
        fs.mkdirSync(dr, { recursive: true });
        await run(`chown -R ${linuxUser}:${linuxUser} "${dr}"`);

        // Create MySQL database and user
        try {
            await run(`mysql -e "CREATE DATABASE IF NOT EXISTS \\\`${resolvedDbName}\\\`;"`);
            // CREATE USER IF NOT EXISTS is safe for first-time setup.
            // Always follow with ALTER USER to ensure the password matches our resolvedDbPass
            // even on retries (where the user may already exist with a different password).
            await run(`mysql -e "CREATE USER IF NOT EXISTS '${resolvedDbUser}'@'localhost' IDENTIFIED BY '${resolvedDbPass}';"`);
            await run(`mysql -e "ALTER USER '${resolvedDbUser}'@'localhost' IDENTIFIED BY '${resolvedDbPass}';"`);
            await run(`mysql -e "GRANT ALL PRIVILEGES ON \\\`${resolvedDbName}\\\`.* TO '${resolvedDbUser}'@'localhost';"`);
            await run(`mysql -e "FLUSH PRIVILEGES;"`);
        } catch (dbErr) {
            const msg = [dbErr.message, dbErr.stderr].filter(Boolean).join(' ').slice(0, 300);
            return { success: false, error: 'Database setup failed: ' + msg };
        }

        // Download WordPress core. --force overwrites any core files left behind by a previous
        // failed attempt. --skip-content avoids re-downloading themes/plugins on retries.
        await wpExec(`${WP} core download --locale=en_US --force 2>&1`);
        // --force overwrites any partial wp-config.php from a previous failed attempt
        await wpExec(`${WP} config create --dbname="${resolvedDbName}" --dbuser="${resolvedDbUser}" --dbpass="${resolvedDbPass}" --dbhost=localhost --force 2>&1`);
        await wpExec(`${WP} core install --url="https://${fullDomain}" --title="${resolvedTitle}" --admin_user="${resolvedAdminUser}" --admin_password="${resolvedAdminPass}" --admin_email="${resolvedAdminEmail}" --skip-email 2>&1`);

        // Install LiteSpeed Cache
        await wpExec(`${WP} plugin install litespeed-cache --activate 2>&1`).catch(() => {});

        // Set correct file ownership
        await run(`chown -R ${linuxUser}:${linuxUser} "${dr}"`);
        await run(`chmod 711 "/home/${linuxUser}"`);

        return {
            success: true,
            fullDomain,
            docRoot: dr,
            wpAdminUrl: `https://${fullDomain}/wp-admin`,
            adminUser: resolvedAdminUser,
            adminPassword: resolvedAdminPass,
            adminEmail: resolvedAdminEmail,
            dbName: resolvedDbName,
            dbUser: resolvedDbUser,
            dbPass: resolvedDbPass,
        };
    } catch (err) {
        const detail = [err.message, err.stderr, err.stdout].filter(Boolean).join(' | ').slice(0, 2000);
        return { success: false, error: detail };
    }
}
