#!/usr/bin/env bash
# Nightly backup: a consistent copy of the database plus uploaded files,
# encrypted with BACKUP_PASSPHRASE (AES-256). Keeps the last 14 days.
#
# Restore:  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -in FILE.tar.enc -pass env:BACKUP_PASSPHRASE | tar -xz
set -euo pipefail
set -a; . /etc/confeine.env; set +a
BACKUP_DIR=/var/backups/confeine
STAMP=$(date -u +%Y%m%d-%H%M)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# VACUUM INTO writes a consistent snapshot while the site keeps running.
node --no-warnings -e '
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(process.argv[1], { readOnly: true });
  db.exec("VACUUM INTO " + JSON.stringify(process.argv[2]).replace(/"/g, "\x27"));
' "$DATA_DIR/confeine.db" "$WORK/confeine.db"
tar -C "$WORK" -czf "$WORK/backup.tar.gz" confeine.db -C "$DATA_DIR" uploads
openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -in "$WORK/backup.tar.gz" -out "$BACKUP_DIR/confeine-$STAMP.tar.enc" -pass env:BACKUP_PASSPHRASE
chmod 600 "$BACKUP_DIR/confeine-$STAMP.tar.enc"
find "$BACKUP_DIR" -name 'confeine-*.tar.enc' -mtime +14 -delete
echo "$(date -u) backup ok: $BACKUP_DIR/confeine-$STAMP.tar.enc ($(du -h "$BACKUP_DIR/confeine-$STAMP.tar.enc" | cut -f1))"
