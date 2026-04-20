import { exec } from 'child_process';
import { promisify } from 'util';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

const execAsync = promisify(exec);
// Large buffer needed for wp core download output; 50MB covers all WP-CLI operations
const EXEC_OPTS = { maxBuffer: 50 * 1024 * 1024 };

function rnd(len = 16) {
    return crypto.randomBytes(len).toString('base64').replace(/[^a-zA-Z0-9]/g, '').substring(0, len);
}

function safeDbName(str) {
    return str.replace(/[^a-z0-9_]/g, '_').substring(0, 16);
}

async function countUserDatabases(linuxUser) {
    const stripped = linuxUser.replace('ecco_', '');
    const { stdout } = await execAsync(`mysql -BN -e "SHOW DATABASES"`).catch(() => ({ stdout: '' }));
    const dbs = stdout.split('\n').map(l => l.trim()).filter(Boolean);
    return dbs.filter(db => db.startsWith(`wp_${stripped}`) || db.startsWith(`${linuxUser}_sub_`)).length;
}

export default async function createSite(payload) {
    const {
        siteId, domain, linuxUser, wpAdminUser, wpAdminEmail,
        wpSiteTitle, phpVersion = '8.2', diskQuotaGB = 5,
        maxDatabases = 5,
        backupRetentionDays = 7, b2AccountId, b2AppKey, b2Bucket,
    } = payload;

    const dbName = `wp_${safeDbName(linuxUser.replace('ecco_', ''))}_d1`;
    const dbUser = `${safeDbName(linuxUser.replace('ecco_', ''))}_u1`;
    const dbPass = rnd(24);
    const sftpPass = rnd(20);
    const wpAdminPass = `${rnd(8)}@Wp1`;
    const lsphpVer = phpVersion === '8.1' ? 'lsphp81' : 'lsphp82';
    // WP-CLI rejects the 'litespeed' SAPI (lsphp) — it requires the 'cli' SAPI.
    // Find a real PHP CLI binary for WP-CLI to use.
    const PHP_CLI_CANDIDATES = ['/usr/bin/php8.2', '/usr/bin/php8.1', '/usr/local/bin/php', '/usr/bin/php'];
    const phpBin = PHP_CLI_CANDIDATES.find(p => fs.existsSync(p)) || '/usr/bin/php8.2';
    const lsphpBin = `/usr/local/lsws/${lsphpVer}/bin/lsphp`; // used only for vhost config
    const homeDir = `/home/${linuxUser}`;
    const siteDir = `${homeDir}/sites/${domain}`;
    const publicHtml = `${siteDir}/public_html`;
    const logsDir = `${siteDir}/logs`;
    const tmpDir = `${siteDir}/tmp`;
    const diskBlocks = diskQuotaGB * 1024 * 1024;

    const steps = [];

    try {
        // 1. Create Linux user (idempotent — skip if already exists)
        const userExists = await execAsync(`id ${linuxUser}`).then(() => true).catch(() => false);
        if (!userExists) {
            await execAsync(`useradd -m -d ${homeDir} -s /usr/sbin/nologin ${linuxUser}`);
        }
        await execAsync(`echo "${linuxUser}:${sftpPass}" | chpasswd`);
        // setquota may fail on VPS providers without kernel quota support — non-fatal
        await execAsync(`setquota -u ${linuxUser} ${diskBlocks} ${diskBlocks} 0 0 -a`).catch(e =>
            console.warn(`[createSite] setquota skipped: ${e.message}`)
        );
        steps.push('user created');

        // 2. Create directories
        await execAsync(`mkdir -p ${publicHtml} ${logsDir} ${tmpDir} ${homeDir}/backups`);
        await execAsync(`chown -R ${linuxUser}:${linuxUser} ${homeDir}`);
        // 711: owner rwx, others --x (can traverse but not list) so OLS worker (nobody) can reach docRoot
        await execAsync(`chmod 711 ${homeDir}`);
        steps.push('directories created');

        // 3. Enforce MySQL database quota, then create MariaDB database
        const currentDbCount = await countUserDatabases(linuxUser);
        if (currentDbCount >= maxDatabases) {
            return { success: false, error: `MySQL database limit reached (${currentDbCount}/${maxDatabases}). Upgrade your plan to add more databases.`, steps };
        }
        await execAsync(`mysql -e "CREATE DATABASE IF NOT EXISTS \\\`${dbName}\\\`"`);
        await execAsync(`mysql -e "CREATE USER IF NOT EXISTS '${dbUser}'@'localhost' IDENTIFIED BY '${dbPass}'"`);
        await execAsync(`mysql -e "GRANT ALL PRIVILEGES ON \\\`${dbName}\\\`.* TO '${dbUser}'@'localhost'"`);
        await execAsync(`mysql -e "FLUSH PRIVILEGES"`);
        steps.push('database created');

        // 4. Create OpenLiteSpeed virtual host config (uses lsphpBin for the web SAPI)
        const vhostConf = generateVhostConfig({ domain, publicHtml, logsDir, tmpDir, linuxUser, lsphpVer, phpBin: lsphpBin });
        const vhostDir = `/usr/local/lsws/conf/vhosts/${domain}`;
        await execAsync(`mkdir -p ${vhostDir}`);
        fs.writeFileSync(`${vhostDir}/vhconf.conf`, vhostConf);
        await addVhostToHttpd(domain, vhostDir);
        steps.push('virtual host created');

        // 5. Install WordPress
        // Verify a PHP CLI binary is available (WP-CLI rejects lsphp/litespeed SAPI)
        if (!fs.existsSync(phpBin)) {
            throw new Error(`No PHP CLI binary found. Tried: ${PHP_CLI_CANDIDATES.join(', ')}. Run: apt-get install -y php8.2-cli`);
        }
        // Agent runs as root — use --allow-root directly, no sudo needed.
        // WP_CLI_PHP tells WP-CLI which PHP CLI binary to use (must be 'cli' SAPI, not lsphp/litespeed).
        const wpEnv = { ...process.env, WP_CLI_PHP: phpBin };
        const wpExec = (cmd) => execAsync(cmd, { ...EXEC_OPTS, env: wpEnv });
        const wpCliBase = `wp --path=${publicHtml} --allow-root`;
        await wpExec(`wp core download --path=${publicHtml} --locale=en_US --allow-root`);
        await wpExec(`${wpCliBase} config create --dbname=${dbName} --dbuser=${dbUser} --dbpass="${dbPass}" --dbhost=127.0.0.1`);
        await wpExec(`${wpCliBase} core install --url="https://${domain}" --title="${(wpSiteTitle || domain).replace(/"/g, '')}" --admin_user="${wpAdminUser}" --admin_password="${wpAdminPass}" --admin_email="${wpAdminEmail}" --skip-email`);
        await wpExec(`${wpCliBase} plugin install litespeed-cache --activate`);
        await wpExec(`${wpCliBase} rewrite structure "/%postname%/" --hard`);

        // Ensure Redis server is running (LiteSpeed Cache uses it for object caching)
        await execAsync(`systemctl start redis-server 2>/dev/null || systemctl start redis 2>/dev/null || service redis-server start 2>/dev/null || true`);
        await new Promise(r => setTimeout(r, 1500));

        // Configure LiteSpeed Cache plugin to use Redis for object caching
        // (We do NOT install the separate 'redis-cache' plugin — it conflicts with LSCWP's own object-cache.php)
        await wpExec(`${wpCliBase} litespeed-option set object true`).catch(() => {});
        await wpExec(`${wpCliBase} litespeed-option set object-kind 1`).catch(() => {});
        await wpExec(`${wpCliBase} litespeed-option set object-host 127.0.0.1`).catch(() => {});
        await wpExec(`${wpCliBase} litespeed-option set object-port 6379`).catch(() => {});
        steps.push('redis object cache configured');
        await wpExec(`${wpCliBase} plugin delete hello akismet`).catch(() => {});
        await wpExec(`${wpCliBase} theme install astra`).catch(() => {});
        await execAsync(`chown -R ${linuxUser}:${linuxUser} ${publicHtml}`);
        steps.push('wordpress installed');

        // 6. Reload OpenLiteSpeed
        await execAsync(`/usr/local/lsws/bin/lswsctrl restart`).catch(() => {});
        steps.push('openlitespeed reloaded');

        // 7. Issue SSL via certonly+webroot (non-blocking — retry cron handles it)
        execAsync(`certbot certonly --webroot --webroot-path ${publicHtml} -d ${domain} -d www.${domain} --non-interactive --agree-tos --email admin@eccohost.com`).catch(() => {});
        steps.push('ssl requested');

        // 8. Set up backup cron
        if (b2AccountId && b2AppKey && b2Bucket) {
            const backupScript = generateBackupScript({ domain, linuxUser, siteDir, dbName, dbUser, dbPass, b2Bucket, backupRetentionDays });
            fs.writeFileSync(`${homeDir}/backup.sh`, backupScript);
            await execAsync(`chmod +x ${homeDir}/backup.sh`);
            const cronLine = `0 2 * * * root ${homeDir}/backup.sh >> ${logsDir}/backup.log 2>&1`;
            fs.appendFileSync('/etc/cron.d/eccohost-backups', cronLine + '\n');
        }
        steps.push('backup configured');

        return {
            success: true,
            domain,
            wpAdminUrl: `https://${domain}/wp-admin`,
            adminUser: wpAdminUser,
            adminPassword: wpAdminPass,
            dbName, dbUser, dbPassword: dbPass,
            sftpUser: linuxUser,
            sftpPassword: sftpPass,
            phpVersion, steps,
        };
    } catch (err) {
        const detail = [err.message, err.stderr, err.stdout].filter(Boolean).join(' | ').slice(0, 2000);
        return { success: false, error: detail, steps };
    }
}

function generateVhostConfig({ domain, publicHtml, logsDir, tmpDir, linuxUser, lsphpVer, phpBin }) {
    return `docRoot                   ${publicHtml}
vhDomain                  ${domain}
vhAliases                 www.${domain}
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
  location                ${publicHtml}/.well-known/acme-challenge/
  allowBrowse             1
}

context /wp-content/uploads/ {
  location                ${publicHtml}/wp-content/uploads/
  allowBrowse             1
  accessControl  {
    deny                  .php
  }
}
`;
}

async function addVhostToHttpd(domain, vhostDir) {
    const httpdConf = '/usr/local/lsws/conf/httpd_config.conf';
    const entry = `
virtualhost ${domain} {
  vhRoot                  ${vhostDir}/
  configFile              ${vhostDir}/vhconf.conf
  allowSymbolLink         1
  enableScript            1
  restrained              0
}`;
    const listenerEntry = `\nmapping                 ${domain}:${domain}`;
    let content = fs.readFileSync(httpdConf, 'utf8');
    if (!content.includes(`virtualhost ${domain}`)) {
        const insertAt = content.lastIndexOf('\nlistener');
        content = content.substring(0, insertAt) + entry + content.substring(insertAt);
    }
    const listenerMatch = content.match(/listener Default \{[\s\S]*?map\s+.*?(\n)/);
    if (listenerMatch && !content.includes(`mapping ${domain}`)) {
        content = content.replace(/(listener Default \{[\s\S]*?)(^\})/m, (m, p1, p2) =>
            p1 + `  map                     ${domain} ${domain}\n` + p2
        );
    }
    fs.writeFileSync(httpdConf, content);
}

function generateBackupScript({ domain, linuxUser, siteDir, dbName, dbUser, dbPass, b2Bucket, backupRetentionDays }) {
    return `#!/bin/bash
set -e
DATE=$(date +%Y-%m-%d_%H-%M)
BACKUP_NAME="${domain}_${Date}_backup"
BACKUP_TMP="/tmp/ecco_backup_${domain}"
mkdir -p "$BACKUP_TMP"

# Dump database
mysqldump -u "${dbUser}" -p"${dbPass}" "${dbName}" > "$BACKUP_TMP/database.sql"

# Archive files
tar -czf "$BACKUP_TMP/files.tar.gz" -C "${siteDir}/public_html" .

# Bundle together
tar -czf "/tmp/${domain}_${Date}_backup.tar.gz" -C "$BACKUP_TMP" .
rm -rf "$BACKUP_TMP"

# Upload to Backblaze B2
rclone copy "/tmp/${domain}_${Date}_backup.tar.gz" "b2:${b2Bucket}/${domain}/"
rm -f "/tmp/${domain}_${Date}_backup.tar.gz"

# Clean old backups
rclone delete --min-age ${backupRetentionDays}d "b2:${b2Bucket}/${domain}/"

echo "Backup completed: $DATE"
`;
}
