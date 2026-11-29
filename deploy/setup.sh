#!/usr/bin/env bash
# Confeine: one-command server setup for Ubuntu 22.04 / 24.04 (e.g. Alibaba Cloud, Kuala Lumpur).
#
#   sudo bash setup.sh confeine.com you@example.com
#
# Run it again at any time: every step is safe to repeat.
# What it does: installs Node.js 22, Caddy (automatic HTTPS) and a firewall;
# gets the code from GitHub with a read-only deploy key; runs Confeine as a
# service that restarts on failure; backs up the database every night,
# encrypted; refreshes conference data every week.
set -euo pipefail

DOMAIN="${1:-}"
ADMIN_EMAIL="${2:-}"
REPO="${REPO:-git@github.com:yangbohan0/confeine.git}"
BRANCH="${BRANCH:-main}"
APP_DIR=/opt/confeine
DATA_DIR=/var/lib/confeine
BACKUP_DIR=/var/backups/confeine
ENV_FILE=/etc/confeine.env

say() { printf '\n\033[1;33m== %s\033[0m\n' "$*"; }
die() { printf '\n\033[1;31m%s\033[0m\n' "$*" >&2; exit 1; }

[ "$(id -u)" = 0 ] || die "Run with sudo: sudo bash setup.sh <domain> <admin-email>"
[ -n "$DOMAIN" ] && [ -n "$ADMIN_EMAIL" ] || die "Usage: sudo bash setup.sh confeine.com you@example.com"

say "1/8 System packages"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
apt-get install -y -qq curl git ufw openssl ca-certificates gnupg debian-keyring debian-archive-keyring apt-transport-https python3 python3-yaml >/dev/null

say "2/8 Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash - >/dev/null
  apt-get install -y -qq nodejs >/dev/null
fi
node -e 'const [a,b]=process.versions.node.split(".").map(Number); if (a<22||(a===22&&b<13)) { console.error("Node "+process.version+" is too old; need 22.13+"); process.exit(1) }'
echo "node $(node -v)"

say "3/8 Caddy (HTTPS certificates are automatic)"
if ! command -v caddy >/dev/null; then
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -qq && apt-get install -y -qq caddy >/dev/null
fi

say "4/8 App user and code"
id confeine >/dev/null 2>&1 || useradd --system --create-home --home-dir /home/confeine --shell /usr/sbin/nologin confeine
mkdir -p "$DATA_DIR" "$BACKUP_DIR" && chown confeine:confeine "$DATA_DIR" && chmod 700 "$DATA_DIR" "$BACKUP_DIR"
KEY=/home/confeine/.ssh/id_ed25519
if [ ! -f "$KEY" ]; then
  install -d -m 700 -o confeine -g confeine /home/confeine/.ssh
  sudo -u confeine ssh-keygen -q -t ed25519 -N "" -C "confeine-server-deploy" -f "$KEY"
fi
sudo -u confeine bash -c 'ssh-keyscan -H github.com >> ~/.ssh/known_hosts 2>/dev/null; sort -u -o ~/.ssh/known_hosts ~/.ssh/known_hosts'
if [ ! -d "$APP_DIR/.git" ]; then
  if ! sudo -u confeine git ls-remote "$REPO" >/dev/null 2>&1; then
    echo
    echo "The server can't read the code yet. Add this read-only deploy key on GitHub:"
    echo "  Repository → Settings → Deploy keys → Add deploy key (leave 'Allow write access' off)"
    echo
    cat "$KEY.pub"
    echo
    die "Then run this script again."
  fi
  mkdir -p "$APP_DIR" && chown confeine:confeine "$APP_DIR"
  sudo -u confeine git clone -q --branch "$BRANCH" "$REPO" "$APP_DIR"
else
  sudo -u confeine git -C "$APP_DIR" fetch -q origin "$BRANCH"
  sudo -u confeine git -C "$APP_DIR" checkout -q "$BRANCH"
  sudo -u confeine git -C "$APP_DIR" reset -q --hard "origin/$BRANCH"
fi

say "5/8 Settings ($ENV_FILE)"
if [ ! -f "$ENV_FILE" ]; then
  ADMIN_PATH="/ops-$(openssl rand -hex 4)"
  cat > "$ENV_FILE" <<EOF
NODE_ENV=production
PORT=3000
DATA_DIR=$DATA_DIR
PUBLIC_URL=https://$DOMAIN
COOKIE_SECURE=1
ADMIN_EMAILS=$ADMIN_EMAIL
ADMIN_PATH=$ADMIN_PATH
TRACKER=1
TRUST_PROXY=1
# Mail service for work-email verification and reminder emails (see server/mailer.js and DEPLOY.md):
# SMTP_HOST=
# SMTP_PORT=465
# SMTP_USER=
# SMTP_PASS=
# MAIL_FROM=Confeine <notify@mail.example.com>
# Encrypts the nightly database backups. Keep a copy somewhere safe: without it backups can't be opened.
BACKUP_PASSPHRASE=$(openssl rand -base64 33 | tr -d '\n')
EOF
  chmod 600 "$ENV_FILE"
fi
set -a; . "$ENV_FILE"; set +a

say "6/8 Service"
cat > /etc/systemd/system/confeine.service <<EOF
[Unit]
Description=Confeine
After=network-online.target
Wants=network-online.target

[Service]
User=confeine
WorkingDirectory=$APP_DIR
EnvironmentFile=$ENV_FILE
ExecStart=/usr/bin/node --no-warnings server/index.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=strict
ReadWritePaths=$DATA_DIR $APP_DIR/data
ProtectHome=read-only
PrivateTmp=true

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable -q confeine
systemctl restart confeine

say "7/8 HTTPS for $DOMAIN"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:3000 {
		# live messages (Server-Sent Events) must not be buffered
		flush_interval -1
	}
	header {
		Strict-Transport-Security "max-age=31536000"
	}
}
www.$DOMAIN {
	redir https://$DOMAIN{uri} permanent
}
EOF
systemctl reload caddy || systemctl restart caddy
ufw allow OpenSSH >/dev/null; ufw allow 80/tcp >/dev/null; ufw allow 443/tcp >/dev/null
ufw --force enable >/dev/null

say "8/8 Nightly encrypted backup and weekly data refresh"
install -m 755 "$APP_DIR/deploy/backup.sh" /usr/local/bin/confeine-backup
install -m 755 "$APP_DIR/deploy/refresh-data.sh" /usr/local/bin/confeine-refresh-data
cat > /etc/cron.d/confeine <<EOF
SHELL=/bin/bash
# 03:17 every night: encrypted database backup (keeps 14 days)
17 3 * * * root /usr/local/bin/confeine-backup >> /var/log/confeine-backup.log 2>&1
# Mondays 04:23: rebuild the conference list from open data
23 4 * * 1 confeine /usr/local/bin/confeine-refresh-data >> /tmp/confeine-refresh.log 2>&1
EOF

sleep 2
if curl -fsS -o /dev/null "http://127.0.0.1:3000/api/config"; then
  echo
  echo "Confeine is running."
  echo "  Site:         https://$DOMAIN   (the certificate appears within a minute once DNS points here)"
  echo "  Data center:  https://$DOMAIN$ADMIN_PATH   (sign up on the site with $ADMIN_EMAIL first)"
  echo "  Settings:     $ENV_FILE"
  echo "  Logs:         journalctl -u confeine -f"
  echo "  Update:       sudo bash $APP_DIR/deploy/update.sh"
  echo
  echo "Save the BACKUP_PASSPHRASE from $ENV_FILE in your password manager now."
else
  journalctl -u confeine -n 30 --no-pager
  die "The service did not start; see the log above."
fi
