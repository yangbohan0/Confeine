#!/usr/bin/env bash
# Launch cleanup: remove all demo/test accounts and what they made; keep real users and all conferences.
# Dry run first (changes nothing, prints exactly what would go):
#   sudo bash /opt/confeine/deploy/remove-demo-data.sh
# Then, after reading the list:
#   sudo bash /opt/confeine/deploy/remove-demo-data.sh --confirm
# Optional: --also-delete 12,15 (extra test accounts from the "look like test accounts" list),
#           --keep-id N (which account is Gong Jiankun, if the name match is not unique).
# With --confirm the database is copied to $DATA_DIR/backups/ first and the site is restarted afterwards.
set -euo pipefail
cd /opt/confeine
env_val() { grep -E "^$1=" /etc/confeine.env 2>/dev/null | tail -1 | cut -d= -f2- | sed -e 's/^"//' -e 's/"$//' || true; }
DATA_DIR="$(env_val DATA_DIR)"; DATA_DIR="${DATA_DIR:-/var/lib/confeine}"
ADMIN_EMAILS="$(env_val ADMIN_EMAILS)"
sudo -u confeine env ADMIN_EMAILS="$ADMIN_EMAILS" node --no-warnings scripts/remove_test_data.js --data-dir "$DATA_DIR" "$@"
for a in "$@"; do
  if [ "$a" = "--confirm" ]; then systemctl restart confeine; echo "Site restarted."; fi
done
