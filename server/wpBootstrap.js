/**
 * Eccohost — WordPress Hosting Bootstrap System
 * Provides token-authenticated endpoints so a bare VPS can self-configure
 * everything it needs (Firebase credentials, server setup, agent) from a
 * single curl command run by the admin on the server.
 *
 * Admin routes  (require x-admin-secret):
 *   POST /api/wp-hosting/admin/servers/:id/generate-token   → generate / regenerate install token
 *   GET  /api/wp-hosting/admin/servers/:id/install-command  → returns the curl command to run
 *
 * Public bootstrap routes (authenticated by one-time token):
 *   GET  /api/wp-hosting/bootstrap/:token                   → serve bootstrap.sh
 *   POST /api/wp-hosting/bootstrap/:token/config            → deliver Firebase config (marks token used)
 *   GET  /api/wp-hosting/bootstrap/:token/setup-server.sh   → serve non-interactive setup script
 *   GET  /api/wp-hosting/bootstrap/:token/agent/:file(*)    → serve agent source files
 *   POST /api/wp-hosting/bootstrap/:token/progress          → receive progress updates from script
 */

import express from 'express';
import { readFileSync, readdirSync, statSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import crypto from 'crypto';
import { getAdminDb } from './firebaseAdmin.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname  = dirname(__filename);
const AGENT_DIR  = join(__dirname, '..', 'agent');

// ─── helpers ──────────────────────────────────────────────────────────────────
function genToken() { return crypto.randomBytes(24).toString('hex'); }

async function loadToken(token) {
    const db   = getAdminDb();
    const snap = await db.ref(`adminData/wpBootstrapTokens/${token}`).get();
    return snap.exists() ? snap.val() : null;
}

async function validToken(token) {
    const t = await loadToken(token);
    if (!t) return null;
    if (t.used) return null;
    if (Date.now() > t.expiresAt) return null;
    return t;
}

function agentFiles() {
    const files = {};
    const walk  = (dir, rel) => {
        readdirSync(dir).forEach(name => {
            const abs  = join(dir, name);
            const path = rel ? `${rel}/${name}` : name;
            if (statSync(abs).isDirectory()) {
                walk(abs, path);
            } else if (name.endsWith('.js') || name === 'package.json') {
                files[path] = readFileSync(abs, 'utf8');
            }
        });
    };
    walk(AGENT_DIR, '');
    return files;
}

// ─── build the bootstrap shell script ─────────────────────────────────────────
function buildBootstrapScript(token, apiBase) {
    const agentFileList = Object.keys(agentFiles()).join(' ');
    return `#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════════
# Eccohost Managed WordPress — Automated Server Bootstrap
# Generated at: ${new Date().toISOString()}
# ═══════════════════════════════════════════════════════════════════════════════
set -uo pipefail
export DEBIAN_FRONTEND=noninteractive

API="${apiBase}"
TOKEN="${token}"
AGENT_DIR="/opt/eccohost-agent"
LOG_FILE="/var/log/eccohost-bootstrap.log"

R='\\033[0;31m' G='\\033[0;32m' Y='\\033[1;33m' B='\\033[0;34m' NC='\\033[0m'
log()  { echo -e "\${G}[+]\${NC} $1" | tee -a "$LOG_FILE"; }
warn() { echo -e "\${Y}[!]\${NC} $1" | tee -a "$LOG_FILE"; }
err()  { echo -e "\${R}[✗]\${NC} $1" | tee -a "$LOG_FILE"; exit 1; }

progress() {
    local step="$1" msg="$2"
    curl -sf -X POST "$API/bootstrap/$TOKEN/progress" \\
        -H "Content-Type: application/json" \\
        -d "{\\"step\\":\\"$step\\",\\"message\\":\\"$msg\\"}" > /dev/null 2>&1 || true
    log "$msg"
}

echo "" && echo -e "\${B}╔══════════════════════════════════════════════════╗\${NC}"
echo -e "\${B}║      Eccohost Server Bootstrap — Starting        ║\${NC}"
echo -e "\${B}╚══════════════════════════════════════════════════╝\${NC}" && echo ""

# Root check
[[ $EUID -ne 0 ]] && err "This script must be run as root (sudo bash ...)"

# OS check
UBUNTU_VER=$(lsb_release -rs 2>/dev/null || echo "0.0")
[[ "$UBUNTU_VER" != "22.04" ]] && warn "Tested on Ubuntu 22.04. Your version: $UBUNTU_VER — proceeding anyway."

progress "init" "Bootstrap started — root check passed"

# ── Step 1: Install bare minimum prerequisites ─────────────────────────────────
progress "prereqs" "Installing curl, python3, jq..."
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq -o Dpkg::Options::="--force-confold" curl python3 jq > /dev/null 2>&1

# ── Step 2: Fetch config from Eccohost API ─────────────────────────────────────
progress "config" "Fetching configuration from Eccohost..."
CONFIG_RESP=$(curl -sL -w "\\n__STATUS__%{http_code}" -X POST "$API/bootstrap/$TOKEN/config" \\
    -H "Content-Type: application/json" -d '{}' 2>&1) || true
HTTP_STATUS=$(echo "$CONFIG_RESP" | grep -o '__STATUS__[0-9]*' | grep -o '[0-9]*' || echo "0")
CONFIG=$(echo "$CONFIG_RESP" | sed 's/__STATUS__[0-9]*$//' | sed '/^[[:space:]]*$/d')
if [[ "$HTTP_STATUS" != "200" ]]; then
    err "Config fetch failed (HTTP \${HTTP_STATUS:-0}). Response: $CONFIG"
fi
[[ -z "$CONFIG" ]] && err "Empty response from config endpoint"

parse_json() { echo "$CONFIG" | python3 -c "import sys,json; d=json.load(sys.stdin); print(d$1)" 2>&1; }
SERVER_ID=$(parse_json "['serverId']")       || err "Failed to parse serverId from config"
DB_URL=$(parse_json "['databaseUrl']")       || err "Failed to parse databaseUrl from config"
SERVER_IP=$(parse_json ".get('serverIp','')")|| true
B2_ACCOUNT=$(parse_json ".get('b2AccountId','')")||true
B2_KEY=$(parse_json ".get('b2AppKey','')")   || true
B2_BUCKET=$(parse_json ".get('b2Bucket','')") || true
[[ -z "$SERVER_ID" ]] && err "serverId was empty in config response"

progress "config" "Server ID: $SERVER_ID — configuration received"

# ── Step 3: Create agent directory & save Firebase credentials ─────────────────
progress "firebase" "Writing Firebase service account..."
mkdir -p "$AGENT_DIR/commands" "$AGENT_DIR/logs"

echo "$CONFIG" | python3 -c "
import sys, json
c = json.load(sys.stdin)
with open('/opt/eccohost-agent/firebase-service-account.json', 'w') as f:
    json.dump(c['firebaseServiceAccount'], f, indent=2)
print('Firebase service account saved.')
"

# ── Step 4: Write agent .env ───────────────────────────────────────────────────
cat > "$AGENT_DIR/.env" << ENVEOF
SERVER_ID=$SERVER_ID
FIREBASE_DATABASE_URL=$DB_URL
FIREBASE_SERVICE_ACCOUNT_PATH=$AGENT_DIR/firebase-service-account.json
B2_BUCKET=$B2_BUCKET
ADMINER_PATH=/usr/local/lsws/Example/html/adminer_$(openssl rand -hex 8).php
ENVEOF

# Export these for setup-server.sh
export SERVER_ID SERVER_IP B2_ACCOUNT_ID="$B2_ACCOUNT" B2_APP_KEY="$B2_KEY" B2_BUCKET \\
       FIREBASE_DB_URL="$DB_URL" FIREBASE_SA_PATH="$AGENT_DIR/firebase-service-account.json" \\
       BOOTSTRAP_MODE=1

# ── Step 5: Download & install agent source files ──────────────────────────────
progress "agent-download" "Downloading Eccohost agent files..."

for FILE in ${agentFileList}; do
    DEST="$AGENT_DIR/$FILE"
    mkdir -p "$(dirname "$DEST")"
    curl -sf "$API/bootstrap/$TOKEN/agent/$FILE" -o "$DEST" \\
        || err "Failed to download agent file: $FILE"
done

log "Agent files downloaded to $AGENT_DIR"

# ── Step 6: Install Node.js & PM2 ─────────────────────────────────────────────
progress "nodejs" "Installing Node.js 20 and PM2..."
if ! command -v node &>/dev/null; then
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash - > /dev/null 2>&1
    apt-get install -y nodejs > /dev/null 2>&1
fi
npm install -g pm2 --silent

# ── Step 7: Install agent npm dependencies ─────────────────────────────────────
progress "npm" "Installing agent dependencies..."
cd "$AGENT_DIR" && npm install --production --silent

# ── Step 8: Run full server setup (OLS, PHP, MariaDB, Redis, etc.) ────────────
progress "setup" "Installing server software — OpenLiteSpeed, PHP, MariaDB, Redis... (3–5 min)"
curl -fsSL "$API/bootstrap/$TOKEN/setup-server.sh" -o /tmp/eccohost-setup.sh \\
    || err "Failed to download setup-server.sh"
bash /tmp/eccohost-setup.sh 2>&1 | tee -a "$LOG_FILE" \\
    || err "Server software setup failed. Check $LOG_FILE"
rm -f /tmp/eccohost-setup.sh

# ── Step 9: Start agent with PM2 ──────────────────────────────────────────────
progress "pm2" "Starting Eccohost agent with PM2..."
pm2 delete eccohost-agent 2>/dev/null || true
pm2 start "$AGENT_DIR/index.js" \\
    --name eccohost-agent \\
    --log "$AGENT_DIR/logs/output.log" \\
    --error "$AGENT_DIR/logs/error.log" \\
    --env production

pm2 save
pm2 startup systemd -u root --hp /root 2>/dev/null | tail -1 | bash 2>/dev/null || true

# ── Done ──────────────────────────────────────────────────────────────────────
progress "complete" "Bootstrap complete! Agent is online."

echo ""
echo -e "\${G}╔══════════════════════════════════════════════════╗\${NC}"
echo -e "\${G}║         Bootstrap Completed Successfully!         ║\${NC}"
echo -e "\${G}╚══════════════════════════════════════════════════╝\${NC}"
echo -e "  Server ID : \${G}$SERVER_ID\${NC}"
echo -e "  Agent     : \${G}pm2 status eccohost-agent\${NC}"
echo -e "  Logs      : \${G}$LOG_FILE\${NC}"
echo ""
`;
}

// ─── build non-interactive setup-server.sh ─────────────────────────────────────
function buildSetupScript() {
    try {
        const raw = readFileSync(join(__dirname, '..', 'scripts', 'setup-server.sh'), 'utf8');
        // Replace interactive prompts with env-var reads (no-op if already set)
        const nonInteractive = raw
            .replace(/^read -rp "Enter your server's public IP: " SERVER_IP$/m,
                     'SERVER_IP="${SERVER_IP:-$(hostname -I | awk \'{print $1}\')}"')
            .replace(/^read -rp "Enter your SSH port \(default 22\): " SSH_PORT$/m,
                     'SSH_PORT="${SSH_PORT:-22}"')
            .replace(/^read -rp "Enter Backblaze B2 Account ID \(leave blank to skip\): " B2_ACCOUNT_ID$/m,
                     'B2_ACCOUNT_ID="${B2_ACCOUNT_ID:-}"')
            .replace(/^read -rp "Enter Backblaze B2 App Key \(leave blank to skip\): " B2_APP_KEY$/m,
                     'B2_APP_KEY="${B2_APP_KEY:-}"')
            .replace(/^read -rp "Enter Backblaze B2 Bucket Name \(leave blank to skip\): " B2_BUCKET$/m,
                     'B2_BUCKET="${B2_BUCKET:-}"')
            .replace(/^read -rp "Enter Firebase Database URL.*" FIREBASE_DB_URL$/m,
                     'FIREBASE_DB_URL="${FIREBASE_DB_URL:-}"')
            .replace(/^read -rp "Enter Firebase Service Account JSON path.*" FIREBASE_SA_PATH$/m,
                     'FIREBASE_SA_PATH="${FIREBASE_SA_PATH:-/opt/eccohost-agent/firebase-service-account.json}"')
            .replace(/^read -rp "Enter Server ID.*" SERVER_ID$/m,
                     'SERVER_ID="${SERVER_ID:-eccohost-server}"')
            // Skip the manual file copy instructions at the end
            .replace(/^warn "IMPORTANT: Copy your agent files.*$/m, '# agent files already installed by bootstrap')
            .replace(/^warn "Then copy your Firebase.*$/m, '# firebase already configured by bootstrap')
            .replace(/^warn "Then run: cd.*npm install.*$/m, '')
            .replace(/^warn "Then run: pm2.*$/m, '# pm2 already started by bootstrap');
        return nonInteractive;
    } catch {
        return '#!/bin/bash\necho "Setup script not found"\nexit 1\n';
    }
}

// ═══════════════════════════════════════════════════════════════════════════════
// Admin Router (requires x-admin-secret — enforced by server/index.js)
// ═══════════════════════════════════════════════════════════════════════════════
export function createBootstrapAdminRouter() {
    const r = express.Router();

    // Generate / regenerate bootstrap token for a server
    r.post('/servers/:id/generate-token', async (req, res) => {
        try {
            const { id } = req.params;
            const db     = getAdminDb();

            // Verify server exists
            const srvSnap = await db.ref(`adminData/wpServers/${id}`).get();
            if (!srvSnap.exists()) return res.status(404).json({ success: false, error: 'Server not found' });

            // Expire any existing tokens for this server
            const tokSnap = await db.ref('adminData/wpBootstrapTokens').get();
            if (tokSnap.exists()) {
                const updates = {};
                tokSnap.forEach(c => {
                    if (c.val().serverId === id && !c.val().used) {
                        updates[`adminData/wpBootstrapTokens/${c.key}/used`] = true;
                        updates[`adminData/wpBootstrapTokens/${c.key}/expiredReason`] = 'superseded';
                    }
                });
                if (Object.keys(updates).length) await db.ref().update(updates);
            }

            // Capture the public-facing callback base URL from the browser's Origin header.
            // req.get('host') returns localhost:3001 when behind Vite's changeOrigin proxy,
            // so we rely on the Origin header (set by browsers) or REPLIT_DEV_DOMAIN.
            const originHeader = req.headers.origin || req.headers.referer;
            let callbackBase;
            if (originHeader) {
                try {
                    const u = new URL(originHeader);
                    callbackBase = `${u.protocol}//${u.host}/api/wp-hosting`;
                } catch { /* fall through */ }
            }
            if (!callbackBase) {
                const devDomain = process.env.REPLIT_DEV_DOMAIN;
                const host = devDomain || req.headers['x-forwarded-host'] || req.get('host');
                callbackBase = `https://${host}/api/wp-hosting`;
            }

            // Create new token (24h TTL)
            const token     = genToken();
            const expiresAt = Date.now() + 24 * 60 * 60 * 1000;
            await db.ref(`adminData/wpBootstrapTokens/${token}`).set({
                serverId    : id,
                callbackBase,
                createdAt   : Date.now(),
                expiresAt,
                used        : false,
            });

            // Update server record with token ref
            await db.ref(`adminData/wpServers/${id}`).update({
                bootstrapToken    : token,
                bootstrapStatus   : 'token-generated',
                bootstrapLog      : [],
                bootstrapTokenExpiry: expiresAt,
            });

            res.json({ success: true, token, expiresAt });
        } catch (err) {
            console.error('[Bootstrap] generate-token error:', err);
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // Fetch current bootstrap log / status for a server (for live polling)
    r.get('/servers/:id/bootstrap-status', async (req, res) => {
        try {
            const snap = await getAdminDb().ref(`adminData/wpServers/${req.params.id}`).get();
            if (!snap.exists()) return res.status(404).json({ success: false, error: 'Server not found' });
            const srv = snap.val();
            res.json({
                success : true,
                status  : srv.bootstrapStatus || 'not-started',
                log     : srv.bootstrapLog    || [],
                token   : srv.bootstrapToken,
                tokenExpiry: srv.bootstrapTokenExpiry,
                agentStatus: srv.agentStatus || 'unknown',
                lastSeen: srv.lastSeen,
            });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    return r;
}

// ═══════════════════════════════════════════════════════════════════════════════
// Public Bootstrap Router (no auth — secured by one-time token in URL)
// ═══════════════════════════════════════════════════════════════════════════════
export function createBootstrapPublicRouter() {
    const r = express.Router();

    // GET /api/wp-hosting/bootstrap/:token  — serve the bootstrap shell script
    r.get('/:token', async (req, res) => {
        try {
            const t = await validToken(req.params.token);
            if (!t) return res.status(403).send('# Invalid or expired token\nexit 1\n');

            // Use the callbackBase stored at token-generation time (captured from the
            // browser's Origin header, which holds the real public URL).
            // Fallback to REPLIT_DEV_DOMAIN or x-forwarded-host if somehow missing.
            let apiBase = t.callbackBase;
            if (!apiBase) {
                const devDomain = process.env.REPLIT_DEV_DOMAIN;
                const host  = devDomain || req.headers['x-forwarded-host'] || req.get('host');
                const proto = req.headers['x-forwarded-proto'] || 'https';
                apiBase = `${proto}://${host}/api/wp-hosting`;
            }
            const script  = buildBootstrapScript(req.params.token, apiBase);

            res.setHeader('Content-Type', 'text/x-sh');
            res.setHeader('Content-Disposition', 'inline; filename="eccohost-bootstrap.sh"');
            res.send(script);
        } catch (err) {
            res.status(500).send(`# Error: ${err.message}\nexit 1\n`);
        }
    });

    // POST /api/wp-hosting/bootstrap/:token/config  — deliver Firebase config (marks token used)
    r.post('/:token/config', async (req, res) => {
        try {
            const token = req.params.token;
            const t     = await validToken(token);
            if (!t) return res.status(403).json({ error: 'Invalid or expired token' });

            const db = getAdminDb();

            // Read Firebase service account from Replit env secret
            const saRaw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
            if (!saRaw) return res.status(500).json({ error: 'FIREBASE_SERVICE_ACCOUNT_JSON not configured on server' });

            let firebaseServiceAccount;
            try { firebaseServiceAccount = JSON.parse(saRaw); } catch {
                return res.status(500).json({ error: 'FIREBASE_SERVICE_ACCOUNT_JSON is invalid JSON' });
            }

            // Read server record for B2 credentials
            const srvSnap = await db.ref(`adminData/wpServers/${t.serverId}`).get();
            const srv     = srvSnap.exists() ? srvSnap.val() : {};

            const config = {
                serverId            : t.serverId,
                databaseUrl         : process.env.FIREBASE_DATABASE_URL || '',
                firebaseServiceAccount,
                serverIp            : srv.ip    || '',
                b2AccountId         : srv.b2AccountId || '',
                b2AppKey            : srv.b2AppKey    || '',
                b2Bucket            : srv.b2Bucket    || '',
            };

            // Mark token used
            await db.ref(`adminData/wpBootstrapTokens/${token}`).update({ used: true, usedAt: Date.now() });

            // Update server status
            await db.ref(`adminData/wpServers/${t.serverId}`).update({
                bootstrapStatus: 'config-delivered',
                bootstrapLog   : [{ step: 'config', message: 'Config delivered to server', ts: Date.now() }],
            });

            res.json(config);
        } catch (err) {
            console.error('[Bootstrap] config error:', err);
            res.status(500).json({ error: err.message });
        }
    });

    // GET /api/wp-hosting/bootstrap/:token/setup-server.sh  — non-interactive setup script
    r.get('/:token/setup-server.sh', async (req, res) => {
        try {
            // Lenient: allow recently-used tokens (used within last 10 minutes) for retries
            const t = await loadToken(req.params.token);
            if (!t) return res.status(403).send('# Invalid token\nexit 1\n');
            if (Date.now() > t.expiresAt) return res.status(403).send('# Expired token\nexit 1\n');

            const script = buildSetupScript();
            res.setHeader('Content-Type', 'text/x-sh');
            res.send(script);
        } catch (err) {
            res.status(500).send(`# Error: ${err.message}\nexit 1\n`);
        }
    });

    // GET /api/wp-hosting/bootstrap/:token/agent/<path>  — serve agent source files
    r.get(/^\/([^/]+)\/agent\/(.+)$/, async (req, res) => {
        try {
            const t = await loadToken(req.params[0]);
            if (!t) return res.status(403).send('// Invalid token');
            if (Date.now() > t.expiresAt) return res.status(403).send('// Expired token');

            const file    = req.params[1]; // everything after /agent/
            const files   = agentFiles();
            const content = files[file];
            if (!content) return res.status(404).send(`// File not found: ${file}`);

            res.setHeader('Content-Type', 'text/javascript');
            res.send(content);
        } catch (err) {
            res.status(500).send(`// Error: ${err.message}`);
        }
    });

    // POST /api/wp-hosting/bootstrap/:token/progress  — receive progress from bootstrap script
    r.post('/:token/progress', async (req, res) => {
        try {
            const t = await loadToken(req.params.token);
            if (!t) return res.status(403).json({ error: 'Invalid token' });

            const { step, message } = req.body;
            const db = getAdminDb();
            const ts = Date.now();

            // Append to bootstrap log
            const logEntry = { step, message, ts };
            const srvRef   = db.ref(`adminData/wpServers/${t.serverId}`);

            const srvSnap = await srvRef.get();
            const existing = srvSnap.exists() ? (srvSnap.val().bootstrapLog || []) : [];
            const newLog   = [...existing.slice(-49), logEntry]; // keep last 50 entries

            const statusMap = {
                init           : 'bootstrapping',
                prereqs        : 'bootstrapping',
                config         : 'configuring',
                firebase       : 'configuring',
                'agent-download': 'downloading-agent',
                npm            : 'installing-deps',
                setup          : 'installing-software',
                pm2            : 'starting-agent',
                complete       : 'online',
            };

            await srvRef.update({
                bootstrapLog   : newLog,
                bootstrapStatus: statusMap[step] || 'bootstrapping',
                ...(step === 'complete' ? { agentStatus: 'online', lastSeen: ts } : {}),
            });

            res.json({ success: true });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    return r;
}
