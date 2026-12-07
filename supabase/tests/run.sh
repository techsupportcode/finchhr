#!/usr/bin/env bash
# Runs migrations + behaviour tests against a local Postgres 16.
# Usage: PGHOST=/tmp/pgtest PGPORT=55432 ./tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/.."
P="psql -U ${PGUSER:-postgres} -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists finchhr_test" -c "create database finchhr_test"
for f in tests/00_supabase_shim.sql migrations/*.sql tests/10_behaviour.sql; do
  $P -d finchhr_test -f "$f" > /tmp/finchhr_test_out.txt 2>&1 || { echo "FAILED in $f"; cat /tmp/finchhr_test_out.txt; exit 1; }
done
grep -h "ALL TESTS PASSED" /tmp/finchhr_test_out.txt || true
