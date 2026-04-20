import fs from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

function siteRoot(linuxUser, domain) {
    return `/home/${linuxUser}/sites/${domain}/public_html`;
}

function safePath(root, reqPath) {
    const resolved = path.resolve(root, reqPath.replace(/^\//, ''));
    if (!resolved.startsWith(root)) throw new Error('Path traversal not allowed');
    return resolved;
}

export async function listFiles({ linuxUser, domain, path: reqPath = '/' }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const target = safePath(root, reqPath);
        if (!fs.existsSync(target)) return { success: false, error: 'Path not found' };
        const entries = fs.readdirSync(target, { withFileTypes: true });
        const items = entries.map(e => {
            const fullPath = path.join(target, e.name);
            let size = 0, mtime = null;
            try { const stat = fs.statSync(fullPath); size = stat.size; mtime = stat.mtime.toISOString(); } catch {}
            return {
                name: e.name,
                type: e.isDirectory() ? 'dir' : 'file',
                size,
                mtime,
                path: path.join(reqPath, e.name),
            };
        });
        return { success: true, items, path: reqPath };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function readFile({ linuxUser, domain, path: reqPath }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const target = safePath(root, reqPath);
        const content = fs.readFileSync(target, 'utf8');
        return { success: true, content, path: reqPath };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function writeFile({ linuxUser, domain, path: reqPath, content }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const target = safePath(root, reqPath);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content, 'utf8');
        await execAsync(`chown ${linuxUser}:${linuxUser} "${target}"`).catch(() => {});
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function createFile({ linuxUser, domain, path: reqPath }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const target = safePath(root, reqPath);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, '');
        await execAsync(`chown ${linuxUser}:${linuxUser} "${target}"`).catch(() => {});
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function createFolder({ linuxUser, domain, path: reqPath }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const target = safePath(root, reqPath);
        fs.mkdirSync(target, { recursive: true });
        await execAsync(`chown ${linuxUser}:${linuxUser} "${target}"`).catch(() => {});
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function deletePath({ linuxUser, domain, path: reqPath }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const target = safePath(root, reqPath);
        if (fs.existsSync(target)) {
            fs.rmSync(target, { recursive: true, force: true });
        }
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function renamePath({ linuxUser, domain, path: reqPath, newName }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const target = safePath(root, reqPath);
        const newTarget = path.join(path.dirname(target), newName);
        if (!newTarget.startsWith(root)) throw new Error('Path traversal not allowed');
        fs.renameSync(target, newTarget);
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function copyPath({ linuxUser, domain, source, dest }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const src = safePath(root, source);
        const dst = safePath(root, dest);
        await execAsync(`cp -r "${src}" "${dst}"`);
        await execAsync(`chown -R ${linuxUser}:${linuxUser} "${dst}"`).catch(() => {});
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function movePath({ linuxUser, domain, source, dest }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const src = safePath(root, source);
        const dst = safePath(root, dest);
        fs.renameSync(src, dst);
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function compress({ linuxUser, domain, paths, dest, format = 'zip' }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const destPath = safePath(root, dest);
        const srcPaths = paths.map(p => `"${safePath(root, p)}"`).join(' ');
        if (format === 'zip') {
            await execAsync(`zip -r "${destPath}" ${srcPaths}`);
        } else {
            await execAsync(`tar -czf "${destPath}" ${srcPaths}`);
        }
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function extract({ linuxUser, domain, path: reqPath, dest }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const src = safePath(root, reqPath);
        const destPath = safePath(root, dest || path.dirname(reqPath));
        fs.mkdirSync(destPath, { recursive: true });
        if (src.endsWith('.zip')) {
            await execAsync(`unzip -o "${src}" -d "${destPath}"`);
        } else {
            await execAsync(`tar -xzf "${src}" -C "${destPath}"`);
        }
        await execAsync(`chown -R ${linuxUser}:${linuxUser} "${destPath}"`).catch(() => {});
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}

export async function setPermissions({ linuxUser, domain, path: reqPath, mode }) {
    try {
        const root = siteRoot(linuxUser, domain);
        const target = safePath(root, reqPath);
        await execAsync(`chmod ${mode} "${target}"`);
        return { success: true };
    } catch (err) {
        return { success: false, error: err.message };
    }
}
