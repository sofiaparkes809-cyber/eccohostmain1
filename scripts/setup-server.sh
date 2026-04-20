#!/bin/bash
# ═══════════════════════════════════════════════════════════════════════════════
# Eccohost Managed WordPress — Server Setup Script
# Run once on a fresh Ubuntu 22.04 VPS as root.
# Usage: bash setup-server.sh
# ═══════════════════════════════════════════════════════════════════════════════

set -uo pipefail
export DEBIAN_FRONTEND=noninteractive
APT="apt-get -y -qq -o Dpkg::Options::=--force-confold -o Dpkg::Options::=--force-confdef"

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; NC='\033[0m'
log()  { echo -e "${GREEN}[+]${NC} $1"; }
warn() { echo -e "${YELLOW}[!]${NC} $1"; }
err()  { echo -e "${RED}[✗]${NC} $1"; exit 1; }

[[ $EUID -ne 0 ]] && err "Run as root: sudo bash setup-server.sh"
[[ $(lsb_release -rs) != "22.04" ]] && warn "Tested on Ubuntu 22.04. Proceed with caution on other versions."

# ── Prompt for configuration ───────────────────────────────────────────────────
read -rp "Enter your server's public IP: " SERVER_IP
read -rp "Enter your SSH port (default 22): " SSH_PORT
SSH_PORT=${SSH_PORT:-22}
read -rp "Enter Backblaze B2 Account ID (leave blank to skip): " B2_ACCOUNT_ID
read -rp "Enter Backblaze B2 App Key (leave blank to skip): " B2_APP_KEY
read -rp "Enter Backblaze B2 Bucket Name (leave blank to skip): " B2_BUCKET
read -rp "Enter Firebase Database URL (e.g. https://xxx.firebaseio.com): " FIREBASE_DB_URL
read -rp "Enter Firebase Service Account JSON path (you will copy this file manually): " FIREBASE_SA_PATH
read -rp "Enter Server ID (e.g. srv_001 — must match what you add in Eccohost admin): " SERVER_ID

log "Starting Eccohost WordPress server setup..."
apt-get update -qq
$APT upgrade

# ── System packages ────────────────────────────────────────────────────────────
log "Installing system packages..."
$APT install curl wget gnupg2 ca-certificates lsb-release apt-transport-https \
    software-properties-common unzip zip tar rsync quota \
    certbot fail2ban ufw git bc jq

# ── OpenLiteSpeed ──────────────────────────────────────────────────────────────
log "Installing OpenLiteSpeed..."
wget -O - https://repo.litespeed.sh | bash || err "Failed to add LiteSpeed repo"
$APT install openlitespeed || err "Failed to install OpenLiteSpeed"
# lsws.service is a symlink/alias — OLS installs its own startup scripts.
# Use lswsctrl to start; systemctl enable may refuse on the alias safely.
systemctl enable lsws 2>/dev/null || /usr/local/lsws/admin/misc/rc-inst.sh 2>/dev/null || true
/usr/local/lsws/bin/lswsctrl start 2>/dev/null || systemctl start lsws 2>/dev/null || true

# ── PHP PPA (needed for php8.x-cli — not in OLS repo) ─────────────────────────
log "Adding Ondrej Sury PHP PPA for PHP CLI packages..."
$APT install software-properties-common
add-apt-repository -y ppa:ondrej/php 2>/dev/null || true
apt-get update -qq

# ── LSPHP 8.1 + 8.2 + PHP CLI ─────────────────────────────────────────────────
log "Installing LSPHP 8.1, 8.2 and PHP 8.2 CLI..."
$APT install lsphp81 lsphp81-common lsphp81-mysql lsphp81-opcache lsphp81-redis \
             lsphp82 lsphp82-common lsphp82-mysql lsphp82-opcache lsphp82-redis \
             php8.2-cli php8.2-mysql php8.2-curl php8.2-zip php8.2-mbstring php8.2-xml

# Configure PHP settings for both versions
for VER in 81 82; do
    PHP_INI="/usr/local/lsws/lsphp${VER}/etc/php/8.${VER##8}/litespeed/php.ini"
    [[ -f "$PHP_INI" ]] && sed -i \
        -e 's/upload_max_filesize = .*/upload_max_filesize = 512M/' \
        -e 's/post_max_size = .*/post_max_size = 512M/' \
        -e 's/memory_limit = .*/memory_limit = 512M/' \
        -e 's/max_execution_time = .*/max_execution_time = 300/' \
        -e 's/;opcache.enable=.*/opcache.enable=1/' \
        -e 's/;opcache.memory_consumption=.*/opcache.memory_consumption=256/' \
        -e 's/;opcache.max_accelerated_files=.*/opcache.max_accelerated_files=10000/' \
        "$PHP_INI"
    warn "PHP 8.${VER##8} configured: $PHP_INI"
done

# ── MariaDB ────────────────────────────────────────────────────────────────────
log "Installing MariaDB..."
curl -LsS https://downloads.mariadb.com/MariaDB/mariadb_repo_setup | bash || err "Failed to add MariaDB repo"
$APT install mariadb-server mariadb-client || err "Failed to install MariaDB"
systemctl enable mariadb 2>/dev/null || true
systemctl start mariadb || err "Failed to start MariaDB"

TOTAL_MEM_MB=$(free -m | awk '/^Mem:/{print $2}')
IB_POOL=$((TOTAL_MEM_MB * 40 / 100))
cat >> /etc/mysql/mariadb.conf.d/99-eccohost.cnf << EOF
[mysqld]
innodb_buffer_pool_size = ${IB_POOL}M
innodb_log_file_size = 256M
innodb_flush_log_at_trx_commit = 2
innodb_flush_method = O_DIRECT
query_cache_type = 0
query_cache_size = 0
max_connections = 150
bind-address = 127.0.0.1
EOF
systemctl restart mariadb

mysql -e "DELETE FROM mysql.user WHERE User='';"
mysql -e "DELETE FROM mysql.user WHERE User='root' AND Host NOT IN ('localhost', '127.0.0.1', '::1');"
mysql -e "DROP DATABASE IF EXISTS test;"
mysql -e "DELETE FROM mysql.db WHERE Db='test' OR Db='test\\_%';"
mysql -e "FLUSH PRIVILEGES;"
log "MariaDB secured."

# ── Redis ─────────────────────────────────────────────────────────────────────
log "Installing Redis..."
$APT install redis-server || err "Failed to install Redis"
sed -i 's/^bind .*/bind 127.0.0.1/' /etc/redis/redis.conf
sed -i 's/^# maxmemory .*/maxmemory 512mb/' /etc/redis/redis.conf
sed -i 's/^# maxmemory-policy .*/maxmemory-policy allkeys-lru/' /etc/redis/redis.conf
sed -i 's/^appendonly .*/appendonly yes/' /etc/redis/redis.conf
systemctl enable redis-server 2>/dev/null || true
systemctl restart redis-server || err "Failed to start Redis"

# ── WP-CLI ────────────────────────────────────────────────────────────────────
log "Installing WP-CLI..."
curl -O https://raw.githubusercontent.com/wp-cli/builds/gh-pages/phar/wp-cli.phar
chmod +x wp-cli.phar
mv wp-cli.phar /usr/local/bin/wp

# WP-CLI requires the PHP 'cli' SAPI — lsphp uses the 'litespeed' SAPI and is rejected by WP-CLI.
# Link /usr/local/bin/php to the CLI binary installed above.
for CLI_BIN in /usr/bin/php8.2 /usr/bin/php8.1 /usr/bin/php; do
    if [ -x "$CLI_BIN" ] && "$CLI_BIN" -v 2>/dev/null | grep -q '(cli)'; then
        ln -sf "$CLI_BIN" /usr/local/bin/php
        log "Linked /usr/local/bin/php -> $CLI_BIN ($(${CLI_BIN} -v | head -1))"
        break
    fi
done

wp --info --allow-root

# ── Certbot ───────────────────────────────────────────────────────────────────
log "Installing Certbot with OpenLiteSpeed plugin..."
$APT install certbot python3-certbot
pip3 install certbot-plugin-ols 2>/dev/null || warn "certbot-plugin-ols pip install skipped"
(crontab -l 2>/dev/null; echo "0 0,12 * * * root certbot renew --quiet") | crontab -

# ── Rclone + Backblaze ────────────────────────────────────────────────────────
log "Installing Rclone..."
curl https://rclone.org/install.sh | bash
if [[ -n "$B2_ACCOUNT_ID" && -n "$B2_APP_KEY" ]]; then
    mkdir -p /root/.config/rclone
    cat > /root/.config/rclone/rclone.conf << EOF
[b2]
type = b2
account = ${B2_ACCOUNT_ID}
key = ${B2_APP_KEY}
hard_delete = false
EOF
    log "Rclone configured with Backblaze B2."
else
    warn "Backblaze credentials not provided — configure rclone manually later."
fi

# ── Fail2ban ──────────────────────────────────────────────────────────────────
log "Configuring Fail2ban..."
cat > /etc/fail2ban/jail.local << 'EOF'
[DEFAULT]
bantime  = 3600
findtime = 600
maxretry = 5

[sshd]
enabled = true
port    = ssh
filter  = sshd
logpath = /var/log/auth.log

[wordpress-auth]
enabled  = true
filter   = wordpress-auth
logpath  = /home/*/sites/*/logs/access.log
port     = http,https
maxretry = 5
EOF

cat > /etc/fail2ban/filter.d/wordpress-auth.conf << 'EOF'
[Definition]
failregex = ^<HOST> .* "POST /wp-login\.php
            ^<HOST> .* "POST /xmlrpc\.php
ignoreregex =
EOF
systemctl enable fail2ban 2>/dev/null || true
systemctl restart fail2ban 2>/dev/null || true

# ── UFW Firewall ──────────────────────────────────────────────────────────────
log "Configuring UFW firewall..."
ufw --force reset
ufw default deny incoming
ufw default allow outgoing
ufw allow "$SSH_PORT/tcp" comment 'SSH'
ufw allow 80/tcp comment 'HTTP'
ufw allow 443/tcp comment 'HTTPS'
ufw --force enable
log "Firewall active. Ports: $SSH_PORT (SSH), 80 (HTTP), 443 (HTTPS)."

# ── Disk Quota ────────────────────────────────────────────────────────────────
log "Enabling disk quotas..."
FSTAB_LINE=$(grep -E "^\S+\s+/\s+" /etc/fstab | head -1)
if ! echo "$FSTAB_LINE" | grep -q "usrquota"; then
    sed -i "s|^\(\S\+\s\+/\s\+\S\+\s\+\)\(\S\+\)|\\1\\2,usrquota|" /etc/fstab
fi
mount -o remount / 2>/dev/null || true
quotacheck -cugm / 2>/dev/null || true
quotaon -a 2>/dev/null || warn "quotaon failed — quota may need manual setup on some VPS providers"

# ── Adminer ───────────────────────────────────────────────────────────────────
log "Installing Adminer..."
ADMINER_PATH="/usr/local/lsws/Example/html/dbmgr_$(openssl rand -hex 8)"
mkdir -p "$ADMINER_PATH"
wget -O "$ADMINER_PATH/index.php" https://github.com/vrana/adminer/releases/download/v4.8.1/adminer-4.8.1.php
chmod 644 "$ADMINER_PATH/index.php"
log "Adminer installed at: $ADMINER_PATH"
echo "ADMINER_PATH=$ADMINER_PATH" >> /opt/eccohost-agent/.env

# ── Backup cron directory ─────────────────────────────────────────────────────
touch /etc/cron.d/eccohost-backups
chmod 644 /etc/cron.d/eccohost-backups

# ── Node.js + PM2 + Eccohost Agent ────────────────────────────────────────────
log "Installing Node.js 20..."
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
$APT install nodejs
npm install -g pm2

log "Setting up Eccohost provisioning agent..."
mkdir -p /opt/eccohost-agent
cd /opt/eccohost-agent

cat > package.json << 'PKGJSON'
{
  "name": "eccohost-wp-agent",
  "version": "1.0.0",
  "type": "module",
  "main": "index.js",
  "dependencies": {
    "firebase-admin": "^12.0.0"
  }
}
PKGJSON

cat > .env << EOF
SERVER_ID=${SERVER_ID}
FIREBASE_DATABASE_URL=${FIREBASE_DB_URL}
FIREBASE_SERVICE_ACCOUNT_PATH=/opt/eccohost-agent/firebase-service-account.json
B2_BUCKET=${B2_BUCKET}
ADMINER_DOMAIN=
EOF

warn "IMPORTANT: Copy your agent files to /opt/eccohost-agent/"
warn "Then copy your Firebase service account JSON to: /opt/eccohost-agent/firebase-service-account.json"
warn "Then run: cd /opt/eccohost-agent && npm install"
warn "Then run: pm2 start index.js --name eccohost-agent && pm2 save && pm2 startup"

# ── SSL retry cron ────────────────────────────────────────────────────────────
cat > /etc/cron.d/eccohost-ssl-retry << 'EOF'
0 */6 * * * root certbot renew --quiet 2>/dev/null
EOF

# ── OLS vhosts directory ──────────────────────────────────────────────────────
mkdir -p /usr/local/lsws/conf/vhosts

log "=================================================================="
log "Server setup complete!"
log ""
log "Next steps:"
log "1. Copy agent files: scp -r ./agent/* root@${SERVER_IP}:/opt/eccohost-agent/"
log "2. Copy Firebase SA: scp ./firebase-service-account.json root@${SERVER_IP}:/opt/eccohost-agent/"
log "3. SSH in and run:   cd /opt/eccohost-agent && npm install"
log "4. Start agent:      pm2 start index.js --name eccohost-agent"
log "5. Save PM2:         pm2 save && pm2 startup"
log "6. Add server in Eccohost admin panel with ID: ${SERVER_ID}"
log "7. Click 'Test Connection' in admin to verify agent is online"
log ""
log "Server IP: ${SERVER_IP}"
log "=================================================================="
