import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const execAsync = promisify(exec);

export async function createStaging({ domain, linuxUser, stagingDomain }) {
    try {
        const siteDir = `/home/${linuxUser}/sites/${domain}`;
        const stagingDir = `/home/${linuxUser}/sites/${stagingDomain}`;
        const publicHtml = `${siteDir}/public_html`;
        const stagingPublicHtml = `${stagingDir}/public_html`;
        const stagingLogsDir = `${stagingDir}/logs`;

        await execAsync(`mkdir -p ${stagingPublicHtml} ${stagingLogsDir}`);

        await execAsync(`cp -r "${publicHtml}/." "${stagingPublicHtml}/"`);

        const mysqlConf = await getMysqlDbInfo(domain, linuxUser);
        let stagingDbName = null, stagingDbUser = null, stagingDbPass = null;
        if (mysqlConf) {
            stagingDbName = `stg_${mysqlConf.dbName}`.substring(0, 32);
            stagingDbUser = `stg_${mysqlConf.dbUser}`.substring(0, 16);
            stagingDbPass = crypto.randomBytes(12).toString('hex');
            await execAsync(`mysql -e "CREATE DATABASE IF NOT EXISTS \\\`${stagingDbName}\\\`"`);
            await execAsync(`mysql -e "CREATE USER IF NOT EXISTS '${stagingDbUser}'@'localhost' IDENTIFIED BY '${stagingDbPass}'"`);
            await execAsync(`mysql -e "GRANT ALL PRIVILEGES ON \\\`${stagingDbName}\\\`.* TO '${stagingDbUser}'@'localhost'"`);
            await execAsync(`mysqldump -u "${mysqlConf.dbUser}" -p"${mysqlConf.dbPass}" "${mysqlConf.dbName}" | mysql -u "${stagingDbUser}" -p"${stagingDbPass}" "${stagingDbName}"`);

            const wpConfig = `${stagingPublicHtml}/wp-config.php`;
            if (fs.existsSync(wpConfig)) {
                let conf = fs.readFileSync(wpConfig, 'utf8');
                conf = conf.replace(/define\(\s*'DB_NAME',\s*'[^']+'\s*\)/, `define('DB_NAME', '${stagingDbName}')`);
                conf = conf.replace(/define\(\s*'DB_USER',\s*'[^']+'\s*\)/, `define('DB_USER', '${stagingDbUser}')`);
                conf = conf.replace(/define\(\s*'DB_PASSWORD',\s*'[^']+'\s*\)/, `define('DB_PASSWORD', '${stagingDbPass}')`);
                fs.writeFileSync(wpConfig, conf);
            }

            const wpCliBase = `sudo -u ${linuxUser} wp --path=${stagingPublicHtml} --allow-root`;
            await execAsync(`${wpCliBase} search-replace "https://${domain}" "https://${stagingDomain}" --all-tables --quiet`).catch(() => {});
            await execAsync(`${wpCliBase} search-replace "http://${domain}" "http://${stagingDomain}" --all-tables --quiet`).catch(() => {});
        }

        const vhostConf = `/usr/local/lsws/conf/vhosts/${stagingDomain}`;
        await execAsync(`mkdir -p "${vhostConf}"`);
        fs.writeFileSync(`${vhostConf}/vhconf.conf`, `docRoot                   ${stagingPublicHtml}
vhDomain                  ${stagingDomain}
enableGzip                1
index  {
  useServer               0
  indexFiles              index.php, index.html
}
errorlog ${stagingLogsDir}/error.log {
  useServer               0
}
`);

        await execAsync(`chown -R ${linuxUser}:${linuxUser} "${stagingDir}"`);
        execAsync(`/usr/local/lsws/bin/lswsctrl restart`).catch(() => {});
        execAsync(`certbot --authenticator webroot --installer ols --webroot-path ${stagingPublicHtml} -d ${stagingDomain} --non-interactive --agree-tos --email admin@eccohost.com`).catch(() => {});

        return { success: true, stagingDomain };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function pushStaging({ domain, linuxUser, stagingDomain }) {
    try {
        const siteDir = `/home/${linuxUser}/sites/${domain}`;
        const stagingDir = `/home/${linuxUser}/sites/${stagingDomain}`;
        const publicHtml = `${siteDir}/public_html`;
        const stagingPublicHtml = `${stagingDir}/public_html`;

        const liveMysqlConf = await getMysqlDbInfo(domain, linuxUser);
        const stagingMysqlConf = await getMysqlDbInfo(stagingDomain, linuxUser);

        await execAsync(`rsync -a --delete "${stagingPublicHtml}/" "${publicHtml}/"`);

        if (liveMysqlConf && stagingMysqlConf) {
            await execAsync(`mysqldump -u "${stagingMysqlConf.dbUser}" -p"${stagingMysqlConf.dbPass}" "${stagingMysqlConf.dbName}" | mysql -u "${liveMysqlConf.dbUser}" -p"${liveMysqlConf.dbPass}" "${liveMysqlConf.dbName}"`);
            const wpCliBase = `sudo -u ${linuxUser} wp --path=${publicHtml} --allow-root`;
            await execAsync(`${wpCliBase} search-replace "https://${stagingDomain}" "https://${domain}" --all-tables --quiet`).catch(() => {});
            await execAsync(`${wpCliBase} search-replace "http://${stagingDomain}" "http://${domain}" --all-tables --quiet`).catch(() => {});
        }

        await execAsync(`chown -R ${linuxUser}:${linuxUser} "${publicHtml}"`);
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

async function getMysqlDbInfo(domain, linuxUser) {
    const publicHtml = `/home/${linuxUser}/sites/${domain}/public_html`;
    const wpConfig = `${publicHtml}/wp-config.php`;
    if (!fs.existsSync(wpConfig)) return null;
    const content = fs.readFileSync(wpConfig, 'utf8');
    const dbName = content.match(/define\(\s*'DB_NAME',\s*'([^']+)'\s*\)/)?.[1];
    const dbUser = content.match(/define\(\s*'DB_USER',\s*'([^']+)'\s*\)/)?.[1];
    const dbPass = content.match(/define\(\s*'DB_PASSWORD',\s*'([^']+)'\s*\)/)?.[1];
    if (!dbName || !dbUser) return null;
    return { dbName, dbUser, dbPass };
}
