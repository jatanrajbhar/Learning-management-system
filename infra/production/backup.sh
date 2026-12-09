#!/bin/sh
# Daily PostgreSQL backup (SPEC §4). Runs in the "backup" service of docker-compose.prod.yml:
# a compressed custom-format dump every 24 hours into ./backups, keeping BACKUP_KEEP_DAYS days.
# Restore: pg_restore --clean --if-exists -d codeforge backups/codeforge-YYYYMMDD-HHMM.dump
# Copy ./backups to storage off this server (e.g. an S3 bucket with lifecycle rules).
set -eu

KEEP="${BACKUP_KEEP_DAYS:-14}"
while true; do
  stamp="$(date -u +%Y%m%d-%H%M)"
  file="/backups/codeforge-${stamp}.dump"
  if pg_dump --format=custom --compress=9 --file="${file}.part"; then
    mv "${file}.part" "${file}"
    echo "backup: wrote ${file} ($(du -h "${file}" | cut -f1))"
  else
    rm -f "${file}.part"
    echo "backup: pg_dump failed" >&2
  fi
  find /backups -name 'codeforge-*.dump' -type f -mtime "+${KEEP}" -delete
  sleep 86400
done
