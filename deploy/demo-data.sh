#!/usr/bin/env bash
# Add, refresh or remove the demo data (fictional scholars, all @confeine-demo.invalid) on this server.
# Never run by update.sh. Real accounts are left untouched; "remove" deletes exactly what "add" made.
#   sudo bash /opt/confeine/deploy/demo-data.sh status
#   sudo bash /opt/confeine/deploy/demo-data.sh add       # run again any time to refresh the dates
#   sudo bash /opt/confeine/deploy/demo-data.sh remove
set -euo pipefail
cd /opt/confeine
CMD="${1:-status}"
case "$CMD" in add|remove|status) ;; *) echo "Usage: $0 add|remove|status"; exit 2;; esac
DATA_DIR=$(grep -E '^DATA_DIR=' /etc/confeine.env 2>/dev/null | cut -d= -f2- || true)
DATA_DIR="${DATA_DIR:-/var/lib/confeine}"
sudo -u confeine node --no-warnings scripts/demo_data.js "$CMD" --data-dir "$DATA_DIR" --live
