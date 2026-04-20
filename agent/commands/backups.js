import { exec } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';

const execAsync = promisify(exec);

export async function createBackup({ domain, linuxUser, siteId }) {
    try {
        const date = new Date().toISOString().replace(/[:.]/g, '-').substring(0, 19);
        const siteDir = `/home/${linuxUser}/sites/${domain}`;
        const backupName = `${domain}_${date}.tar.gz`;
        const tmpDir = `/tmp/ecco_bk_${siteId || domain}`;
        const b2Bucket = process.env.B2_BUCKET || '';

        await execAsync(`mkdir -p ${tmpDir}`);

        const mysqlConf = await getMysqlDbInfo(domain, linuxUser);
        if (mysqlConf) {
            await execAsync(`mysqldump -u "${mysqlConf.dbUser}" -p"${mysqlConf.dbPass}" "${mysqlConf.dbName}" > "${tmpDir}/database.sql"`).catch(() => {});
        }

        await execAsync(`tar -czf "${tmpDir}/files.tar.gz" -C "${siteDir}/public_html" .`);
        await execAsync(`tar -czf "/tmp/${backupName}" -C "${tmpDir}" .`);
        await execAsync(`rm -rf "${tmpDir}"`);

        let uploaded = false;
        if (b2Bucket) {
            await execAsync(`rclone copy "/tmp/${backupName}" "b2:${b2Bucket}/${domain}/"`);
            await execAsync(`rm -f "/tmp/${backupName}"`);
            uploaded = true;
        }

        const size = await execAsync(`du -sh "/tmp/${backupName}" 2>/dev/null || echo "uploaded"`).catch(() => ({ stdout: 'unknown' }));

        return {
            success: true,
            backupName,
            size: size.stdout.trim().split('\t')[0],
            uploadedToB2: uploaded,
            timestamp: new Date().toISOString(),
        };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function listBackups({ domain }) {
    try {
        const b2Bucket = process.env.B2_BUCKET || '';
        if (!b2Bucket) {
            return { success: true, backups: [] };
        }
        const { stdout } = await execAsync(`rclone lsf "b2:${b2Bucket}/${domain}/" --format="nst" 2>/dev/null`);
        const backups = stdout.trim().split('\n').filter(Boolean).map(line => {
            const parts = line.split(';');
            return { name: parts[0], size: parts[1], date: parts[2] };
        });
        return { success: true, backups };
    } catch (err) {
        return { success: false, error: err.message, backups: [] };
    }
}

export async function restoreBackup({ domain, linuxUser, backupFile }) {
    try {
        const b2Bucket = process.env.B2_BUCKET || '';
        const tmpDir = `/tmp/ecco_restore_${domain}`;
        const siteDir = `/home/${linuxUser}/sites/${domain}/public_html`;

        if (b2Bucket) {
            await execAsync(`mkdir -p "${tmpDir}"`);
            await execAsync(`rclone copy "b2:${b2Bucket}/${domain}/${backupFile}" "${tmpDir}/"`);
        }

        const archive = `${tmpDir}/${backupFile}`;
        if (!fs.existsSync(archive)) throw new Error('Backup file not found');

        await execAsync(`tar -xzf "${archive}" -C "${tmpDir}"`);

        if (fs.existsSync(`${tmpDir}/files.tar.gz`)) {
            await execAsync(`rm -rf "${siteDir}"`);
            await execAsync(`mkdir -p "${siteDir}"`);
            await execAsync(`tar -xzf "${tmpDir}/files.tar.gz" -C "${siteDir}"`);
            await execAsync(`chown -R ${linuxUser}:${linuxUser} "${siteDir}"`);
        }

        if (fs.existsSync(`${tmpDir}/database.sql`)) {
            const mysqlConf = await getMysqlDbInfo(domain, linuxUser);
            if (mysqlConf) {
                await execAsync(`mysql -u "${mysqlConf.dbUser}" -p"${mysqlConf.dbPass}" "${mysqlConf.dbName}" < "${tmpDir}/database.sql"`);
            }
        }

        await execAsync(`rm -rf "${tmpDir}"`);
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
