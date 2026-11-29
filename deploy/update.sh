#!/usr/bin/env bash
# Deploy the latest code from GitHub and restart. Data in /var/lib/confeine is untouched.
#   sudo bash /opt/confeine/deploy/update.sh                 # follows the branch the server is on
#   sudo BRANCH=main bash /opt/confeine/deploy/update.sh     # switch to another branch
set -euo pipefail
cd /opt/confeine
g() { sudo -u confeine git "$@"; }
BRANCH="${BRANCH:-$(g rev-parse --abbrev-ref HEAD)}"
[ "$BRANCH" = "HEAD" ] && BRANCH=main
g fetch -q origin "$BRANCH"
OLD=$(g rev-parse --short HEAD)
# data/conferences.json is rebuilt on the server every week; take the repository's copy, the weekly job will refresh it.
g checkout -q -f -B "$BRANCH" "origin/$BRANCH"
NEW=$(g rev-parse --short HEAD)
install -m 755 deploy/backup.sh /usr/local/bin/confeine-backup
install -m 755 deploy/refresh-data.sh /usr/local/bin/confeine-refresh-data
systemctl restart confeine
sleep 2
curl -fsS -o /dev/null http://127.0.0.1:3000/api/config && echo "Updated $OLD → $NEW ($BRANCH), running." || { journalctl -u confeine -n 30 --no-pager; exit 1; }
