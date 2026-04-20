#!/usr/bin/env bash
# =============================================================================
#  EccoHost — Email Server Setup Script
#  Tested on: Ubuntu 22.04 LTS
#  Run as root: bash setup-email-server.sh
# =============================================================================

set -euo pipefail

# ── Colours ──────────────────────────────────────────────────────────────────
RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'
CYAN='\033[0;36m'; BOLD='\033[1m'; RESET='\033[0m'

info()    { echo -e "${CYAN}[INFO]${RESET}  $*"; }
success() { echo -e "${GREEN}[OK]${RESET}    $*"; }
warn()    { echo -e "${YELLOW}[WARN]${RESET}  $*"; }
error()   { echo -e "${RED}[ERROR]${RESET} $*"; exit 1; }
header()  { echo -e "\n${BOLD}${CYAN}══════════════════════════════════════════${RESET}"; echo -e "${BOLD}  $*${RESET}"; echo -e "${BOLD}${CYAN}══════════════════════════════════════════${RESET}\n"; }

# ── Root check ───────────────────────────────────────────────────────────────
[[ $EUID -ne 0 ]] && error "Please run as root: sudo bash setup-email-server.sh"

# ── Ubuntu 22.04 check ───────────────────────────────────────────────────────
OS=$(lsb_release -rs 2>/dev/null || echo "unknown")
[[ "$OS" != "22.04" ]] && warn "This script is tested on Ubuntu 22.04. Detected: $OS — continuing anyway."

clear
echo -e "${BOLD}${CYAN}"
echo "  ███████╗ ██████╗ ██████╗ ██████╗ ███╗   ███╗ █████╗ ██╗██╗     "
echo "  ██╔════╝██╔════╝██╔════╝██╔═══██╗████╗ ████║██╔══██╗██║██║     "
echo "  █████╗  ██║     ██║     ██║   ██║██╔████╔██║███████║██║██║     "
echo "  ██╔══╝  ██║     ██║     ██║   ██║██║╚██╔╝██║██╔══██║██║██║     "
echo "  ███████╗╚██████╗╚██████╗╚██████╔╝██║ ╚═╝ ██║██║  ██║██║███████╗"
echo "  ╚══════╝ ╚═════╝ ╚═════╝ ╚═════╝ ╚═╝     ╚═╝╚═╝  ╚═╝╚═╝╚══════╝"
echo -e "${RESET}"
echo -e "${BOLD}  Email Server Setup — Mailcow + Roundcube + EccoHost Agent${RESET}"
echo ""

# =============================================================================
#  INTERACTIVE CONFIGURATION
# =============================================================================
header "Configuration"

read -rp "$(echo -e ${BOLD})Server ID (e.g. email-server-01): $(echo -e ${RESET})" SERVER_ID
[[ -z "$SERVER_ID" ]] && error "SERVER_ID cannot be empty"

read -rp "$(echo -e ${BOLD})Webmail domain (e.g. eccomail.com): $(echo -e ${RESET})" WEBMAIL_DOMAIN
[[ -z "$WEBMAIL_DOMAIN" ]] && error "WEBMAIL_DOMAIN cannot be empty"

read -rp "$(echo -e ${BOLD})Mail FQDN (e.g. mail.eccomail.com): $(echo -e ${RESET})" MAIL_FQDN
[[ -z "$MAIL_FQDN" ]] && error "MAIL_FQDN cannot be empty"

read -rp "$(echo -e ${BOLD})VPS public IP: $(echo -e ${RESET})" VPS_IP
[[ -z "$VPS_IP" ]] && error "VPS_IP cannot be empty"

read -rp "$(echo -e ${BOLD})Certbot email (for SSL alerts): $(echo -e ${RESET})" CERTBOT_EMAIL
[[ -z "$CERTBOT_EMAIL" ]] && error "CERTBOT_EMAIL cannot be empty"

echo ""
echo -e "${BOLD}EccoHost Agent — Firebase Service Account JSON${RESET}"
echo -e "Choose how to provide the Firebase JSON:"
echo -e "  ${BOLD}1)${RESET} Path to JSON file already on this server (recommended)"
echo -e "  ${BOLD}2)${RESET} Paste JSON now (must be minified — single line, no spaces)"
read -rp "Choice [1/2]: " JSON_METHOD

if [[ "$JSON_METHOD" == "2" ]]; then
    echo ""
    echo -e "${YELLOW}IMPORTANT: Paste the JSON minified on ONE line (no line breaks).${RESET}"
    echo -e "To minify your JSON, run this on your local machine first:"
    echo -e "  ${CYAN}cat service-account.json | python3 -m json.tool --compact${RESET}"
    echo ""
    read -rp "Paste minified JSON > " FIREBASE_JSON
    [[ -z "$FIREBASE_JSON" ]] && error "Firebase JSON cannot be empty"
    FIREBASE_JSON_FILE="/opt/eccohost-agent/firebase-service-account.json"
    mkdir -p "$(dirname "$FIREBASE_JSON_FILE")"
    echo "$FIREBASE_JSON" > "$FIREBASE_JSON_FILE"
else
    read -rp "$(echo -e ${BOLD})Path to Firebase JSON file: $(echo -e ${RESET})" FIREBASE_JSON_FILE
    [[ -z "$FIREBASE_JSON_FILE" ]] && error "File path cannot be empty"
    [[ ! -f "$FIREBASE_JSON_FILE" ]] && error "File not found: $FIREBASE_JSON_FILE"
    FIREBASE_JSON=$(cat "$FIREBASE_JSON_FILE")
fi

read -rp "$(echo -e ${BOLD})EccoHost panel URL (e.g. https://panel.eccohost.com): $(echo -e ${RESET})" PANEL_URL
PANEL_URL=${PANEL_URL:-""}

echo ""
info "Configuration saved. Starting setup..."
sleep 1

# =============================================================================
#  STEP 1 — SYSTEM UPDATE
# =============================================================================
header "Step 1/9 — System Update"
apt-get update -qq && apt-get upgrade -y -qq
apt-get install -y -qq curl git wget ufw software-properties-common ca-certificates gnupg lsb-release
success "System updated"

# =============================================================================
#  STEP 2 — FIREWALL
# =============================================================================
header "Step 2/9 — Firewall"
ufw --force reset > /dev/null
ufw default deny incoming > /dev/null
ufw default allow outgoing > /dev/null
ufw allow 22/tcp    comment 'SSH' > /dev/null
ufw allow 80/tcp    comment 'HTTP' > /dev/null
ufw allow 443/tcp   comment 'HTTPS' > /dev/null
ufw allow 25/tcp    comment 'SMTP' > /dev/null
ufw allow 465/tcp   comment 'SMTPS' > /dev/null
ufw allow 587/tcp   comment 'Submission' > /dev/null
ufw allow 993/tcp   comment 'IMAPS' > /dev/null
ufw allow 995/tcp   comment 'POP3S' > /dev/null
ufw --force enable > /dev/null
success "Firewall configured (ports 22, 25, 80, 443, 465, 587, 993, 995)"

# =============================================================================
#  STEP 3 — DOCKER
# =============================================================================
header "Step 3/9 — Docker"
if command -v docker &>/dev/null; then
    success "Docker already installed: $(docker --version)"
else
    info "Installing Docker..."
    curl -fsSL https://get.docker.com | sh
    systemctl enable --now docker
    success "Docker installed: $(docker --version)"
fi

# Docker Compose V2
docker compose version &>/dev/null || apt-get install -y docker-compose-plugin
success "Docker Compose ready"

# =============================================================================
#  STEP 4 — NGINX + CERTBOT
# =============================================================================
header "Step 4/9 — Nginx + Certbot"
apt-get install -y -qq nginx certbot python3-certbot-nginx
systemctl enable --now nginx
success "Nginx installed"
success "Certbot installed"

# =============================================================================
#  STEP 5 — IMAPSYNC
# =============================================================================
header "Step 5/9 — imapsync"

# imapsync is NOT in the standard Ubuntu 22.04 apt repo.
# Install Perl dependencies via apt, then download imapsync directly from GitHub.

info "Installing imapsync Perl dependencies..."
apt-get install -y -qq \
    libauthen-ntlm-perl \
    libcgi-pm-perl \
    libcrypt-openssl-rsa-perl \
    libdata-uniqid-perl \
    libfile-copy-recursive-perl \
    libfile-tail-perl \
    libio-socket-ssl-perl \
    libio-tee-perl \
    libhtml-parser-perl \
    libjson-webtoken-perl \
    libmail-imapclient-perl \
    libparse-recdescent-perl \
    libmodule-scandeps-perl \
    libreadonly-perl \
    libregexp-common-perl \
    libterm-readkey-perl \
    libtest-mockobject-perl \
    libtest-pod-perl \
    libtest-requires-perl \
    libunicode-string-perl \
    liburi-perl \
    libwww-perl \
    make \
    cpanminus 2>/dev/null || true

info "Downloading imapsync from GitHub..."
curl -fsSL https://raw.githubusercontent.com/imapsync/imapsync/master/imapsync \
    -o /usr/local/bin/imapsync
chmod +x /usr/local/bin/imapsync

# Install any remaining Perl modules via cpanm
info "Installing remaining Perl modules via cpanm..."
cpanm --notest \
    Encode::IMAPUTF7 \
    Mail::IMAPClient \
    IO::Socket::SSL \
    IO::Socket::INET6 \
    IO::Tee \
    File::Tail \
    File::Copy::Recursive \
    Digest::MD5::File \
    Readonly \
    Sys::MemInfo \
    Unicode::String \
    Data::Uniqid \
    Authen::NTLM \
    JSON::WebToken \
    Term::ReadKey \
    Parse::RecDescent \
    Module::ScanDeps \
    URI \
    HTML::Parser 2>/dev/null || true

if command -v imapsync &>/dev/null; then
    success "imapsync installed: $(imapsync --version 2>/dev/null | head -1 || echo 'ok')"
else
    warn "imapsync install encountered issues — migration feature may not work. Try: cpanm Mail::IMAPClient"
fi

# =============================================================================
#  STEP 6 — MAILCOW
# =============================================================================
header "Step 6/9 — Mailcow"

MAILCOW_DIR="/opt/mailcow-dockerized"

if [[ -d "$MAILCOW_DIR" ]]; then
    warn "Mailcow directory already exists at $MAILCOW_DIR — skipping clone"
else
    info "Cloning Mailcow..."
    git clone https://github.com/mailcow/mailcow-dockerized "$MAILCOW_DIR"
fi

cd "$MAILCOW_DIR"

if [[ ! -f "mailcow.conf" ]]; then
    info "Generating Mailcow config for $MAIL_FQDN..."
    # Generate config non-interactively
    # Answers in order: hostname, timezone, branch (1 = master/stable)
    MAILCOW_HOSTNAME="$MAIL_FQDN" \
    MAILCOW_TZ="$(cat /etc/timezone 2>/dev/null || echo 'UTC')" \
    bash generate_config.sh <<< "$(printf '%s\n%s\n1\n' "$MAIL_FQDN" "$(cat /etc/timezone 2>/dev/null || echo 'UTC')")" || true

    # If the above didn't work, create mailcow.conf manually
    if [[ ! -f "mailcow.conf" ]]; then
        info "Creating mailcow.conf manually..."
        cat > mailcow.conf << MCCONF
MAILCOW_HOSTNAME=${MAIL_FQDN}
MAILCOW_PASS_SCHEME=BLF-CRYPT
DBNAME=mailcow
DBUSER=mailcow
DBPASS=$(openssl rand -hex 16)
DBROOT=$(openssl rand -hex 16)
HTTP_PORT=8080
HTTP_BIND=127.0.0.1
HTTPS_PORT=8443
HTTPS_BIND=127.0.0.1
SMTP_PORT=25
SMTPS_PORT=465
SUBMISSION_PORT=587
IMAP_PORT=143
IMAPS_PORT=993
POP_PORT=110
POPS_PORT=995
SIEVE_PORT=4190
DOVEADM_PORT=127.0.0.1:19991
SQL_PORT=127.0.0.1:13306
SOLR_SOLR_PORT=127.0.0.1:18983
REDIS_PORT=127.0.0.1:7654
SKIP_LETS_ENCRYPT=n
ENABLE_SSL_SNI=n
SKIP_IP_CHECK=n
SKIP_HTTP_VERIFICATION=n
SKIP_UNBOUND_HEALTHCHECK=n
SKIP_CLAMD=n
SKIP_SOGO=y
ALLOW_ADMIN_EMAIL_LOGIN=n
USE_WATCHDOG=y
WATCHDOG_NOTIFY_EMAIL=
WATCHDOG_NOTIFY_BAN=y
WATCHDOG_SUBJECT=Watchdog ALERT
WATCHDOG_EXTERNAL_CHECKS=n
LOG_LINES=9999
IPV4_NETWORK=172.22.1
IPV6_NETWORK=fd4d:6169:6c63:6f77::/64
SNAT_TO_SOURCE=
SNAT6_TO_SOURCE=
API_KEY=$(openssl rand -hex 32)
API_KEY_READ_ONLY=$(openssl rand -hex 32)
MAILCOW_PASS_STRENGTH=3
ADDITIONAL_SAN=
ADDITIONAL_SERVER_NAMES=
MCCONF
    fi
fi

# Auto-disable ClamAV if RAM <= 3GB (prevents OOM kills)
TOTAL_RAM_MB=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [[ "$TOTAL_RAM_MB" -le 3072 ]]; then
    warn "Low RAM detected (${TOTAL_RAM_MB}MB) — disabling ClamAV to prevent OOM crashes"
    sed -i 's/SKIP_CLAMD=n/SKIP_CLAMD=y/' "$MAILCOW_DIR/mailcow.conf" 2>/dev/null || true
fi

# Extract API key from mailcow.conf
MAILCOW_API_KEY=$(grep '^API_KEY=' "$MAILCOW_DIR/mailcow.conf" | cut -d= -f2 | tr -d ' ')
[[ -z "$MAILCOW_API_KEY" ]] && MAILCOW_API_KEY=$(openssl rand -hex 32)

info "Pulling Mailcow images (this may take several minutes)..."
docker compose pull 2>&1 | tail -5 || warn "docker compose pull had errors — continuing"

info "Starting Mailcow containers..."
docker compose up -d 2>&1 | tail -10 || error "docker compose up -d failed — check 'docker compose logs' in $MAILCOW_DIR"
success "Mailcow started"

# Wait for Mailcow to be healthy
info "Waiting for Mailcow to initialize (60s)..."
sleep 60
success "Mailcow initialization wait complete"

# =============================================================================
#  STEP 7 — ROUNDCUBE
# =============================================================================
header "Step 7/9 — Roundcube"

# Stop + remove existing
docker stop roundcube 2>/dev/null || true
docker rm roundcube 2>/dev/null || true

docker pull roundcube/roundcubemail:latest -q
docker run -d \
    --name roundcube \
    --restart always \
    -p 127.0.0.1:9000:80 \
    -e ROUNDCUBEMAIL_DEFAULT_HOST="ssl://${MAIL_FQDN}" \
    -e ROUNDCUBEMAIL_DEFAULT_PORT=993 \
    -e ROUNDCUBEMAIL_SMTP_SERVER="tls://${MAIL_FQDN}" \
    -e ROUNDCUBEMAIL_SMTP_PORT=587 \
    -e ROUNDCUBEMAIL_SKIN=elastic \
    -e ROUNDCUBEMAIL_PLUGINS=archive,zipdownload \
    -e ROUNDCUBEMAIL_UPLOAD_MAX_FILESIZE=25M \
    roundcube/roundcubemail:latest

success "Roundcube started (port 9000)"

# =============================================================================
#  STEP 8 — NGINX VHOSTS + SSL
# =============================================================================
header "Step 8/9 — Nginx vhosts + SSL"

# Webmail vhost (eccomail.com → Roundcube)
cat > /etc/nginx/sites-available/${WEBMAIL_DOMAIN} << NGINXCONF
server {
    listen 80;
    server_name ${WEBMAIL_DOMAIN} www.${WEBMAIL_DOMAIN};

    location / {
        proxy_pass http://127.0.0.1:9000;
        proxy_http_version 1.1;
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_connect_timeout 60s;
        proxy_send_timeout 60s;
        proxy_read_timeout 120s;
        client_max_body_size 25M;
    }
}
NGINXCONF

ln -sf /etc/nginx/sites-available/${WEBMAIL_DOMAIN} /etc/nginx/sites-enabled/${WEBMAIL_DOMAIN}

# Remove default nginx site if it exists
rm -f /etc/nginx/sites-enabled/default

nginx -t && systemctl reload nginx
success "Nginx vhost created for ${WEBMAIL_DOMAIN}"

# Issue SSL for webmail domain
info "Issuing SSL certificate for ${WEBMAIL_DOMAIN}..."
if certbot --nginx -d "${WEBMAIL_DOMAIN}" -d "www.${WEBMAIL_DOMAIN}" \
    --non-interactive --agree-tos --email "${CERTBOT_EMAIL}" --redirect 2>&1; then
    success "SSL issued for ${WEBMAIL_DOMAIN}"
    SSL_STATUS="issued"
else
    warn "SSL could not be issued for ${WEBMAIL_DOMAIN} — DNS may not be pointing to this server yet. Run: certbot --nginx -d ${WEBMAIL_DOMAIN} when DNS is ready."
    SSL_STATUS="pending"
fi

# =============================================================================
#  STEP 9 — ECCOHOST AGENT
# =============================================================================
header "Step 9/9 — EccoHost Agent"

AGENT_DIR="/opt/eccohost-agent"

# Install Node.js 20
if ! command -v node &>/dev/null || [[ $(node --version | cut -d. -f1 | tr -d v) -lt 20 ]]; then
    info "Installing Node.js 20..."
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash - -qq
    apt-get install -y -qq nodejs
fi
success "Node.js: $(node --version)"

# Install PM2
npm install -g pm2 -q
success "PM2 installed"

# Clone or update agent
if [[ -d "$AGENT_DIR" ]]; then
    info "Agent directory exists — pulling latest..."
    cd "$AGENT_DIR" && git pull -q || true
else
    info "Cloning EccoHost agent..."
    git clone "${PANEL_URL:-https://github.com/eccohost/agent}" "$AGENT_DIR" 2>/dev/null || {
        warn "Could not clone agent repo. Creating agent directory manually..."
        mkdir -p "$AGENT_DIR/agent"
    }
fi

cd "${AGENT_DIR}/agent" 2>/dev/null || cd "$AGENT_DIR"

# Install dependencies
[[ -f package.json ]] && npm install -q

# Save Firebase JSON to a dedicated file (agent reads from file path, not inline)
FIREBASE_DEST="/opt/eccohost-agent/firebase-service-account.json"
mkdir -p /opt/eccohost-agent
if [[ "$JSON_METHOD" == "2" ]]; then
    # Already written above from the paste
    [[ ! -f "$FIREBASE_DEST" ]] && echo "$FIREBASE_JSON" > "$FIREBASE_DEST"
else
    # Copy from the provided file path
    cp "$FIREBASE_JSON_FILE" "$FIREBASE_DEST"
fi
chmod 600 "$FIREBASE_DEST"

# Write .env file — agent uses FIREBASE_SERVICE_ACCOUNT_PATH (file path, not inline JSON)
cat > .env << ENVFILE
FIREBASE_SERVICE_ACCOUNT_PATH=${FIREBASE_DEST}
SERVER_ID=${SERVER_ID}
MAILCOW_API_URL=https://${MAIL_FQDN}/api/v1
MAILCOW_API_KEY=${MAILCOW_API_KEY}
WEBMAIL_URL=https://${WEBMAIL_DOMAIN}
ENVFILE

success "Agent .env written"

# Start with PM2
pm2 delete eccohost-agent 2>/dev/null || true
[[ -f index.js ]] && pm2 start index.js --name eccohost-agent
pm2 save
pm2 startup | tail -1 | bash || true
success "EccoHost Agent started with PM2"

# =============================================================================
#  HEALTH CHECK + SUMMARY
# =============================================================================
header "Health Check"

check_service() {
    local name=$1
    local check_cmd=$2
    if eval "$check_cmd" &>/dev/null; then
        echo -e "  ${GREEN}✓${RESET} ${name}"
        return 0
    else
        echo -e "  ${RED}✗${RESET} ${name}"
        return 1
    fi
}

check_service "Docker"           "docker info"
check_service "Nginx"            "systemctl is-active --quiet nginx"
check_service "Mailcow (nginx-mailcow)" "docker ps | grep nginx-mailcow"
check_service "Mailcow (postfix)"       "docker ps | grep postfix-mailcow"
check_service "Mailcow (dovecot)"       "docker ps | grep dovecot-mailcow"
check_service "Roundcube"        "docker ps | grep roundcube"
check_service "imapsync"         "command -v imapsync"
check_service "EccoHost Agent"   "pm2 list | grep eccohost-agent"

# =============================================================================
#  FINAL SUMMARY
# =============================================================================
echo ""
echo -e "${BOLD}${GREEN}══════════════════════════════════════════════${RESET}"
echo -e "${BOLD}  Setup Complete!${RESET}"
echo -e "${BOLD}${GREEN}══════════════════════════════════════════════${RESET}"
echo ""
echo -e "  ${BOLD}Webmail (Roundcube):${RESET}   https://${WEBMAIL_DOMAIN}"
echo -e "  ${BOLD}Mailcow Admin:${RESET}         https://${MAIL_FQDN}"
echo -e "  ${BOLD}Mailcow Admin Login:${RESET}   admin / moohoo  ← CHANGE THIS NOW"
echo -e "  ${BOLD}SSL Status:${RESET}            ${SSL_STATUS}"
echo ""
echo -e "${BOLD}${YELLOW}  ── Add this server to your EccoHost Admin Panel ──${RESET}"
echo ""
echo -e "  ${BOLD}Server ID:${RESET}       ${SERVER_ID}"
echo -e "  ${BOLD}VPS IP:${RESET}          ${VPS_IP}"
echo -e "  ${BOLD}Mailcow API URL:${RESET} https://${MAIL_FQDN}/api/v1"
echo -e "  ${BOLD}Mailcow API Key:${RESET} ${MAILCOW_API_KEY}"
echo -e "  ${BOLD}Webmail URL:${RESET}     https://${WEBMAIL_DOMAIN}"
echo ""
echo -e "${BOLD}${YELLOW}  ── DNS records to set at your registrar for ${WEBMAIL_DOMAIN} ──${RESET}"
echo ""
echo -e "  A      @              → ${VPS_IP}"
echo -e "  A      www            → ${VPS_IP}"
echo -e "  A      mail           → ${VPS_IP}"
echo -e "  MX     @              → ${MAIL_FQDN}  (priority 10)"
echo -e "  TXT    @              → v=spf1 mx a ip4:${VPS_IP} ~all"
echo -e "  TXT    _dmarc         → v=DMARC1; p=quarantine; rua=mailto:dmarc@${WEBMAIL_DOMAIN}; pct=100"
echo -e "  PTR    ${VPS_IP}  → ${MAIL_FQDN}  (set at VPS provider)"
echo ""
echo -e "${BOLD}${YELLOW}  ── Next steps ──${RESET}"
echo ""
echo -e "  1. Change Mailcow admin password at https://${MAIL_FQDN}"
echo -e "  2. If DNS not yet pointed: re-run SSL with:"
echo -e "     certbot --nginx -d ${WEBMAIL_DOMAIN} -d www.${WEBMAIL_DOMAIN}"
echo -e "  3. Add the server in EccoHost Admin → Email Hosting → Servers"
echo -e "  4. Set PTR record at your VPS provider control panel"
echo ""
