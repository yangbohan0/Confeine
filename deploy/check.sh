#!/usr/bin/env bash
# Launch check: which settings in /etc/confeine.env are filled in (never prints the values).
#   sudo bash /opt/confeine/deploy/check.sh
ENV_FILE=${ENV_FILE:-/etc/confeine.env}
[ -r "$ENV_FILE" ] || { echo "Cannot read $ENV_FILE (run with sudo)"; exit 1; }
set -a; . "$ENV_FILE"; set +a
ok=0; miss=0
check() { # name, what it is for, required(1)/optional(0)
  if [ -n "${!1}" ]; then echo "  ✓ $1"; ok=$((ok+1)); else
    if [ "$3" = 1 ]; then echo "  ✗ $1  (needed: $2)"; else echo "  - $1  (optional: $2)"; fi; miss=$((miss+1)); fi
}
echo "Confeine settings in $ENV_FILE"
check PUBLIC_URL "links in emails, calendar feeds and link previews" 1
check ADMIN_EMAILS "who can open the data center" 1
check ADMIN_PATH "the data center address" 1
check TRUST_PROXY "real visitor addresses behind Caddy" 1
check BACKUP_PASSPHRASE "encrypted nightly backups" 1
check SMTP_HOST "sending email: password reset, reminders, work-email check" 1
check SMTP_USER "sending email" 1
check SMTP_PASS "sending email" 1
check MAIL_FROM "sender address of emails" 1
check ANTHROPIC_API_KEY "organizer document upload, programme photos and receipts read automatically" 0
check COACHING_EMAIL "where submission-coaching inquiries go (otherwise ADMIN_EMAILS)" 0
echo
systemctl is-active --quiet confeine && echo "  ✓ confeine service is running" || echo "  ✗ confeine service is not running"
[ -n "$(ls -A /var/backups/confeine 2>/dev/null)" ] && echo "  ✓ backups exist in /var/backups/confeine" || echo "  - no backup yet (the first runs at 03:00)"
