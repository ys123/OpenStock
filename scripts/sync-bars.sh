#!/bin/sh
# Daily-bar fill for the self-hosted router (R18): POST /api/market/sync-bars with CRON_SECRET, so every tracked symbol
# (held, basket, watchlists; at most 30) has its daily bars stored even if no page has read them. At most 20 Tiingo
# requests a run; whatever is left is filled by the next run. Same settings as ibkr-sync.sh (ENV_FILE, APP_URL).
#
#   0 6 * * * /mnt/nvme0n1p1/openstock/scripts/sync-bars.sh >> /mnt/nvme0n1p1/openstock/backups/sync-bars.log 2>&1
# Exported first: a prefix assignment on `exec` (a special built-in) is not passed on by every POSIX shell
export ENDPOINT=/api/market/sync-bars NAME=sync-bars
exec "$(dirname "$0")/ibkr-sync.sh"
