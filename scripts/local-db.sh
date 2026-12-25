#!/usr/bin/env bash
# Create a disposable, socket-only Postgres cluster. No remote credentials are used.
set -eu
cd "$(dirname "$0")/.."
pgbin="$(pg_config --bindir)"
if [[ ! -x "$pgbin/initdb" ]] || [[ $(id -u) -eq 0 ]]; then
  echo 'Run as an unprivileged user with PostgreSQL server tools installed.' >&2
  exit 1
fi
tmpdir="$(mktemp -d /tmp/rescueos-pg.XXXXXXXX)"
trap '"$pgbin/pg_ctl" -D "$tmpdir/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf -- "$tmpdir"' EXIT
unset PGHOSTADDR PGOPTIONS PGDATABASE PGSERVICE PGSERVICEFILE PGPASSWORD PGPASSFILE PGSSLMODE PGSSLROOTCERT
export PGHOST="$tmpdir" PGUSER=rescue_test_owner PGDATABASE=postgres PGPORT=54419
"$pgbin/initdb" --no-locale -E UTF8 -U "$PGUSER" -D "$tmpdir/data" --auth=trust > /dev/null
"$pgbin/pg_ctl" -D "$tmpdir/data" -l "$tmpdir/log" -o "-F -k $tmpdir -h '' -p $PGPORT" -w start > /dev/null
"$pgbin/psql" -Xq -v ON_ERROR_STOP=1 -c 'CREATE ROLE rescue_runtime LOGIN'
for file in migrations/*.sql ; do
  "$pgbin/psql" -Xq -v ON_ERROR_STOP=1 -f "$file"
done
export PGUSER=rescue_runtime RESCUE_LOCAL_DB=1
case "${1:-test}" in
  test) node_modules/.bin/vitest run --config tests/postgres.config.ts ;;
  dev) node_modules/.bin/tsx scripts/dev.ts ;;
  *) echo 'Choose test or dev.' >&2; exit 1 ;;
esac
