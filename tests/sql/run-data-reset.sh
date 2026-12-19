#!/bin/sh
# Runs the reset tests against the local database. Everything happens in one transaction that is rolled back.
set -eu
cd "$(dirname "$0")/../.."
docker exec -i supabase_db_emp-hr psql -U postgres -d postgres -v ON_ERROR_STOP=1 -q < tests/sql/data-reset.sql
echo "data-reset SQL tests passed"
