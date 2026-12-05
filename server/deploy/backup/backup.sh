#!/usr/bin/env bash
# klnda nightly database backup (README.md next to this file).
#
#   1. pg_dump of the production database (custom format, no owners or grants);
#   2. RESTORE TEST: the dump is restored into a throw-away PostgreSQL started inside this container,
#      and checked (same tables, same migrations applied, rows present). A dump that does not
#      restore fails the job, and nothing is uploaded: a backup nobody has restored is a hope;
#   3. encrypted with age to the client's public key. The private key never comes near this job:
#      a stolen backup is unreadable;
#   4. uploaded to the private R2 bucket under daily/<UTC timestamp>.dump.age. The bucket's
#      lifecycle rule deletes copies after 30 days.
#
# Logs carry table names, row counts and sizes: never a row.
#
# HEARTBEAT_URL (optional, a secret): pinged when the backup is done, and with /fail when it is not,
# so the uptime monitor alerts on a failed night or a night that never ran. The URL is never printed.
set -euo pipefail

for var in DATABASE_URL AGE_RECIPIENT R2_ENDPOINT R2_ACCESS_KEY_ID R2_SECRET_ACCESS_KEY R2_BACKUP_BUCKET; do
  if [ -z "${!var:-}" ]; then echo "backup: $var is required" >&2; exit 1; fi
done
case "$AGE_RECIPIENT" in age1*) ;; *) echo "backup: AGE_RECIPIENT must be an age public key (age1...)" >&2; exit 1 ;; esac

work="$(mktemp -d)"
succeeded=false
beat() {
  [ -n "${HEARTBEAT_URL:-}" ] || return 0
  curl -fsS --max-time 10 --retry 3 -o /dev/null "$HEARTBEAT_URL$1" || echo "backup: heartbeat not sent" >&2
}
cleanup() {
  pg_ctl -D "$work/pg" -m immediate stop >/dev/null 2>&1 || true
  rm -rf "$work"
  if [ "$succeeded" = true ]; then beat ""; else beat "/fail"; fi
}
trap cleanup EXIT

stamp="$(date -u +%Y-%m-%dT%H%MZ)"
echo "backup: dumping"
pg_dump --format=custom --no-owner --no-acl --file "$work/db.dump" "$DATABASE_URL"
echo "backup: dump is $(stat -c %s "$work/db.dump") bytes"

echo "backup: restore test"
initdb -D "$work/pg" -A trust -U postgres >/dev/null
pg_ctl -D "$work/pg" -o "-k $work -c listen_addresses=''" -w -l "$work/pg.log" start >/dev/null
createdb -h "$work" -U postgres restore_test
pg_restore --exit-on-error --no-owner --no-acl -h "$work" -U postgres -d restore_test "$work/db.dump"

# Per-table row counts, as "table=count" sorted by name: metadata only.
COUNTS="SELECT coalesce(string_agg(t || '=' || c, ' ' ORDER BY t), '') FROM (
  SELECT table_name AS t,
         (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text AS c
    FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE') s"
TABLES="SELECT coalesce(string_agg(table_name, ' ' ORDER BY table_name), '') FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"
MIGRATIONS="SELECT count(*) FROM public.schema_migrations"

src_tables="$(psql "$DATABASE_URL" -Atc "$TABLES")"
dst_tables="$(psql -h "$work" -U postgres -d restore_test -Atc "$TABLES")"
src_migrations="$(psql "$DATABASE_URL" -Atc "$MIGRATIONS")"
dst_migrations="$(psql -h "$work" -U postgres -d restore_test -Atc "$MIGRATIONS")"
dst_counts="$(psql -h "$work" -U postgres -d restore_test -Atc "$COUNTS")"
dst_users="$(psql -h "$work" -U postgres -d restore_test -Atc "SELECT count(*) FROM public.users")"

# Row counts of the live database move between the dump and now, so they are reported, not compared;
# the table set and the applied migrations do not, and must match exactly.
[ "$src_tables" = "$dst_tables" ] || { echo "backup: restored tables differ from the source" >&2; exit 1; }
[ "$src_migrations" = "$dst_migrations" ] || { echo "backup: restored migrations ($dst_migrations) differ from the source ($src_migrations)" >&2; exit 1; }
[ "$dst_users" -gt 0 ] || { echo "backup: the restored database has no users" >&2; exit 1; }
echo "backup: restore test passed ($dst_migrations migrations; rows: $dst_counts)"
pg_ctl -D "$work/pg" -w stop >/dev/null

echo "backup: encrypting"
age --encrypt --recipient "$AGE_RECIPIENT" --output "$work/db.dump.age" "$work/db.dump"
rm -f "$work/db.dump"

echo "backup: uploading"
export RCLONE_CONFIG_R2_TYPE=s3 RCLONE_CONFIG_R2_PROVIDER=Cloudflare RCLONE_CONFIG_R2_ENDPOINT="$R2_ENDPOINT" \
  RCLONE_CONFIG_R2_ACCESS_KEY_ID="$R2_ACCESS_KEY_ID" RCLONE_CONFIG_R2_SECRET_ACCESS_KEY="$R2_SECRET_ACCESS_KEY"
target="daily/$stamp.dump.age"
rclone copyto --s3-no-check-bucket --retries 3 "$work/db.dump.age" "r2:$R2_BACKUP_BUCKET/$target"
echo "backup: done, $target ($(stat -c %s "$work/db.dump.age") bytes encrypted)"
succeeded=true
