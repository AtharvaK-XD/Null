#!/usr/bin/env bash
# Runs the relay migration against a throwaway local Postgres with stubbed
# Supabase schemas. Needs initdb/pg_ctl/psql (Postgres 15+). Usage: supabase/tests/run.sh
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
bin="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | sort -V | tail -1 || true)"
export PATH="${bin:+$bin:}$PATH"
dir="$(mktemp -d)"
port=$((20000 + RANDOM % 20000))
runas=()
if [ "$(id -u)" = 0 ]; then chown -R postgres "$dir"; runas=(sudo -u postgres); fi
"${runas[@]}" initdb -D "$dir/data" -A trust -U postgres >/dev/null
"${runas[@]}" pg_ctl -D "$dir/data" -o "-p $port -k $dir -c listen_addresses=''" -l "$dir/log" -w start >/dev/null
trap '"${runas[@]}" pg_ctl -D "$dir/data" -m immediate stop >/dev/null; rm -rf "$dir"' EXIT
psql=(psql -X -q -v ON_ERROR_STOP=1 -h "$dir" -p "$port" -U postgres -d postgres)
"${psql[@]}" -f "$here/stubs.sql"
"${psql[@]}" -f "$here/../migrations/20261217000000_null_relay.sql"
"${psql[@]}" -f "$here/relay_test.sql"
