#!/bin/sh
# Restore drill (T8, A11): restore a backup archive into a scratch database and check the ledger matches the live one.
#
#   scripts/restore-check.sh /mnt/nvme0n1p1/openstock/backups/2026-12-05.archive.gz
#
# Restores  $DB.*  as  $DB_restore.*  (mongorestore --drop, so the scratch database is replaced each time; the live
# database is never written), then compares every ledger collection document by document: same count and the same
# SHA-256 over the documents sorted by _id. Entries added after the backup was taken show up as a difference, so run
# it right after a backup. Drops the scratch database at the end unless KEEP_RESTORE=1.
#
# Settings: MONGO_CONTAINER (default openstock-mongodb), APP_CONTAINER (default openstock), DB (default: the database
# named in the app container's MONGODB_URI, else openstock), KEEP_RESTORE.
# Works with mongosh (MongoDB 5+) and with the legacy mongo shell of older images; without a root password in the
# MongoDB container it connects without authentication.

set -eu

archive="${1:?usage: restore-check.sh <archive.gz>}"
MONGO_CONTAINER="${MONGO_CONTAINER:-openstock-mongodb}"
APP_CONTAINER="${APP_CONTAINER:-openstock}"
if [ -z "${DB:-}" ]; then
    # mongodb://user:pass@host:27017/<db>?options -> <db>; the URI itself is never printed
    uri="$(docker exec "$APP_CONTAINER" printenv MONGODB_URI 2>/dev/null || true)"
    DB="$(printf '%s' "$uri" | sed -n 's#^mongodb[^/]*//[^/]*/\([^?]*\).*#\1#p')"
    # A URI without a database name makes the app (mongoose) use "test"
    if [ -z "$DB" ] && [ -n "$uri" ]; then DB=test; fi
    DB="${DB:-openstock}"
    unset uri
fi
SCRATCH="${DB}_restore"

[ -s "$archive" ] || { echo "no such archive: $archive" >&2; exit 1; }

echo "restoring $archive: database $DB into $SCRATCH"
docker exec -i -e FROM="$DB.*" -e TO="$SCRATCH.*" "$MONGO_CONTAINER" sh -c \
    'set -- ; [ -n "${MONGO_INITDB_ROOT_PASSWORD:-}" ] && set -- --username "${MONGO_INITDB_ROOT_USERNAME:-root}" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin
     mongorestore --quiet --archive --gzip --drop --nsInclude="$FROM" --nsFrom="$FROM" --nsTo="$TO" "$@"' \
    < "$archive"

js='
const crypto = require("crypto");
const live = db.getSiblingDB(process.env.DB), copy = db.getSiblingDB(process.env.SCRATCH);
const sum = (d, c) => {
    const docs = d.getCollection(c).find().sort({ _id: 1 }).toArray();
    return { n: docs.length, sha: crypto.createHash("sha256").update(EJSON.stringify(docs, { relaxed: false })).digest("hex") };
};
let ok = true;
for (const c of ["ledger_fills", "ledger_cash_flows", "ledger_statements", "ledger_action_rules", "ledger_imports"]) {
    const a = sum(live, c), b = sum(copy, c);
    const same = a.n === b.n && a.sha === b.sha;
    ok = ok && same;
    print(`${same ? "ok  " : "DIFF"} ${c}: live ${a.n}, restored ${b.n}`);
}
if (process.env.KEEP_RESTORE !== "1") copy.dropDatabase();
print(ok ? "ledger matches" : "ledger differs");
if (!ok) quit(2);
'
# The legacy mongo shell (MongoDB 4.x images) has no require() or process.env: same checks, hashed with hex_md5
legacy='
const live = db.getSiblingDB(DB), copy = db.getSiblingDB(SCRATCH);
const sum = (d, c) => {
    const docs = d.getCollection(c).find().sort({ _id: 1 }).toArray();
    return { n: docs.length, sha: hex_md5(tojson(docs)) };
};
let ok = true;
for (const c of ["ledger_fills", "ledger_cash_flows", "ledger_statements", "ledger_action_rules", "ledger_imports"]) {
    const a = sum(live, c), b = sum(copy, c);
    const same = a.n === b.n && a.sha === b.sha;
    ok = ok && same;
    print((same ? "ok   " : "DIFF ") + c + ": live " + a.n + ", restored " + b.n);
}
if (KEEP_RESTORE !== "1") copy.dropDatabase();
print(ok ? "ledger matches" : "ledger differs");
if (!ok) quit(2);
'
docker exec -e JS="$js" -e LEGACY="$legacy" -e DB="$DB" -e SCRATCH="$SCRATCH" -e KEEP_RESTORE="${KEEP_RESTORE:-}" "$MONGO_CONTAINER" sh -c \
    'set -- ; [ -n "${MONGO_INITDB_ROOT_PASSWORD:-}" ] && set -- --username "${MONGO_INITDB_ROOT_USERNAME:-root}" --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin
     if command -v mongosh >/dev/null 2>&1; then
         mongosh --quiet "$@" --eval "$JS"
     else
         mongo --quiet "$@" --eval "const DB = \"$DB\", SCRATCH = \"$SCRATCH\", KEEP_RESTORE = \"$KEEP_RESTORE\"; $LEGACY"
     fi'
