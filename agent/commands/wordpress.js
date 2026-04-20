import { exec } from 'child_process';
import { promisify } from 'util';
import { existsSync, readFileSync, writeFileSync } from 'fs';

const execAsync = promisify(exec);

function findPhpBin() {
    // WP-CLI requires the 'cli' SAPI — lsphp uses 'litespeed' SAPI and is rejected.
    // Prefer the standard php-cli binary installed by apt (php8.2-cli, php8.1-cli, etc.)
    const candidates = ['/usr/bin/php8.2', '/usr/bin/php8.1', '/usr/local/bin/php', '/usr/bin/php'];
    const found = candidates.find(p => existsSync(p));
    return found || null;
}

// Returns an exec wrapper with WP_CLI_PHP set, and the base wp command string.
// Agent runs as root so no sudo needed — --allow-root handles it.
function wpContext(domain, linuxUser) {
    const publicHtml = `/home/${linuxUser}/sites/${domain}/public_html`;
    const phpBin = findPhpBin();
    const wpEnv = { ...process.env };
    if (phpBin) wpEnv.WP_CLI_PHP = phpBin;
    const exec = (cmd) => execAsync(cmd, { env: wpEnv });
    const base = `wp --path=${publicHtml} --allow-root`;
    return { exec, base };
}

export async function getWpInfo({ domain, linuxUser }) {
    try {
        const { exec, base } = wpContext(domain, linuxUser);
        const [coreOut, pluginOut, updateOut] = await Promise.all([
            exec(`${base} core version`).catch(() => ({ stdout: 'unknown' })),
            exec(`${base} plugin list --format=json`).catch(() => ({ stdout: '[]' })),
            exec(`${base} core check-update --format=json`).catch(() => ({ stdout: '[]' })),
        ]);
        const coreVersion = coreOut.stdout.trim();
        let plugins = [];
        let coreUpdates = [];
        try { plugins = JSON.parse(pluginOut.stdout); } catch {}
        try { coreUpdates = JSON.parse(updateOut.stdout); } catch {}
        return { success: true, version: coreVersion, plugins, coreUpdates };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function updateWpCore({ domain, linuxUser }) {
    try {
        const { exec, base } = wpContext(domain, linuxUser);
        const { stdout } = await exec(`${base} core update`);
        return { success: true, output: stdout.trim() };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function updatePlugins({ domain, linuxUser, plugins }) {
    try {
        const { exec, base } = wpContext(domain, linuxUser);
        const pluginArg = plugins && plugins.length ? plugins.join(' ') : '--all';
        const { stdout } = await exec(`${base} plugin update ${pluginArg}`);
        return { success: true, output: stdout.trim() };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function resetWpPassword({ domain, linuxUser, adminUser, newPassword }) {
    try {
        const { exec, base } = wpContext(domain, linuxUser);
        await exec(`${base} user update ${adminUser} --user_pass="${newPassword}"`);
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function togglePlugin({ domain, linuxUser, plugin, action }) {
    try {
        const { exec, base } = wpContext(domain, linuxUser);
        const cmd = action === 'activate' ? 'activate' : 'deactivate';
        const { stdout } = await exec(`${base} plugin ${cmd} ${plugin}`);
        return { success: true, output: stdout.trim() };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function changePhp({ domain, linuxUser, phpVersion }) {
    try {
        const lsphpVer = phpVersion === '8.1' ? 'lsphp81' : 'lsphp82';
        const phpBin = `/usr/local/lsws/${lsphpVer}/bin/lsphp`;
        const vhostConf = `/usr/local/lsws/conf/vhosts/${domain}/vhconf.conf`;
        let conf = readFileSync(vhostConf, 'utf8');
        conf = conf.replace(/lsphp\d{2}/g, lsphpVer);
        conf = conf.replace(/\/usr\/local\/lsws\/lsphp\d{2}\/bin\/lsphp/g, phpBin);
        writeFileSync(vhostConf, conf);
        await execAsync('/usr/local/lsws/bin/lswsctrl restart');
        return { success: true, phpVersion };
    } catch (err) {
        return { success: false, error: err.message };
    }
}
