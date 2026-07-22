#!/usr/bin/env bash
# Pull a consistent (WAL-safe) snapshot of the VPS CRM database to local.
# Model: VPS crm.db is the source of truth; local keeps rotating redundancy backups.
# Usage (from Git Bash):  ./scripts/backup-vps-db.sh
set -euo pipefail

CFG="D:/Hilmi/Coding/OpsMastermind/VPSConnect/config"
HOST="crmsales"
REMOTE_DB="/home/SalesAV/crm-dashboard/crm.db"
DEST="D:/Hilmi/Coding/OpsMastermind/crm-dashboard/db-backups"
KEEP=20                       # how many snapshots to retain

mkdir -p "$DEST"
TS=$(date +%Y%m%d-%H%M%S)
OUT="$DEST/crm-vps-$TS.db"

echo "[1/4] Snapshotting VPS crm.db (SQLite .backup — safe while live/WAL)..."
ssh -F "$CFG" -o ConnectTimeout=30 "$HOST" \
  "python3 -c \"import sqlite3; s=sqlite3.connect('$REMOTE_DB'); d=sqlite3.connect('/tmp/crm-snap.db'); s.backup(d); d.close(); s.close()\" && echo '  snapshot created'"

echo "[2/4] Downloading snapshot -> $OUT ..."
scp -F "$CFG" "$HOST:/tmp/crm-snap.db" "$OUT"
ssh -F "$CFG" "$HOST" "rm -f /tmp/crm-snap.db"

echo "[3/4] Verifying snapshot integrity..."
python -c "
import sqlite3, sys
c = sqlite3.connect(r'$OUT')
ok = c.execute('PRAGMA integrity_check').fetchone()[0]
leads = c.execute('SELECT COUNT(*) FROM leads').fetchone()[0]
reports = c.execute('SELECT COUNT(*) FROM sales_reports').fetchone()[0]
c.close()
print(f'  integrity={ok}  leads={leads}  sales_reports={reports}')
sys.exit(0 if ok == 'ok' else 1)
"

echo "[4/4] Rotating (keeping last $KEEP)..."
ls -1t "$DEST"/crm-vps-*.db 2>/dev/null | tail -n +$((KEEP+1)) | xargs -r rm -f

echo "Done. Latest backups:"
ls -lh "$DEST"/crm-vps-*.db | tail -5
