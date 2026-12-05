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
# Settings: MONGO_CONTAINER (default openstock-mongodb), DB (default openstock), KEEP_RESTORE.

set -eu

archive="${1:?usage: restore-check.sh <archive.gz>}"
MONGO_CONTAINER="${MONGO_CONTAINER:-openstock-mongodb}"
DB="${DB:-openstock}"
SCRATCH="${DB}_restore"

[ -s "$archive" ] || { echo "no such archive: $archive" >&2; exit 1; }

echo "restoring $archive into $SCRATCH"
docker exec -i -e FROM="$DB.*" -e TO="$SCRATCH.*" "$MONGO_CONTAINER" sh -c \
    'mongorestore --quiet --archive --gzip --drop --nsInclude="$FROM" --nsFrom="$FROM" --nsTo="$TO" --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin' \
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
docker exec -e JS="$js" -e DB="$DB" -e SCRATCH="$SCRATCH" -e KEEP_RESTORE="${KEEP_RESTORE:-}" "$MONGO_CONTAINER" sh -c \
    'mongosh --quiet --username root --password "$MONGO_INITDB_ROOT_PASSWORD" --authenticationDatabase admin --eval "$JS"'
