#!/usr/bin/env bash
set -euo pipefail
# Only the explicitly authorized disposable hosted CI runner. Never link a project.
test "${GITHUB_ACTIONS:-}" = true
test "${GITHUB_REF:-}" = refs/heads/qa/first-flame-provider-20261129
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
cd "$TMP"
unset SUPABASE_ACCESS_TOKEN SUPABASE_DB_PASSWORD SUPABASE_PROJECT_REF SUPABASE_URL SUPABASE_SERVICE_ROLE_KEY SUPABASE_ANON_KEY STRIPE_SECRET_KEY STRIPE_LIVE_SECRET_KEY STRIPE_LIVE_WEBHOOK_SECRET
started=0
cleanup(){
  rc=$?
  trap - EXIT
  if [ "$started" = 1 ]; then
    if supabase stop --no-backup >"$TMP/stop.log" 2>&1; then
      echo 'P14 CLEANUP PASS disposable stack stopped without backup'
    else
      echo 'P14 CLEANUP FAIL disposable stack stop did not complete'
      rc=1
    fi
  fi
  rm -rf "$TMP"
  exit "$rc"
}
trap cleanup EXIT
supabase --version
supabase init --help >/dev/null
supabase config convert --help >/dev/null
supabase migration new --help >/dev/null
supabase start --help >/dev/null
supabase stop --help >/dev/null
supabase init >/dev/null
if [ -f supabase/config.jsonc ]; then
  supabase config convert --to toml >/dev/null
fi
test -f supabase/config.toml
python3 - <<'PY'
from pathlib import Path
import re,tomllib
p=Path('supabase/config.toml')
s=p.read_text()
s,n=re.subn(r'(?m)^enable_confirmations\s*=\s*false\s*$', 'enable_confirmations = true',s,count=1)
if n != 1: raise SystemExit('BLOCKED: unexpected default confirmation config')
cfg=tomllib.loads(s)
assert cfg['auth']['email']['enable_confirmations'] is True
assert not cfg['auth']['email'].get('smtp',{}).get('enabled',False)
assert cfg.get('local_smtp',cfg.get('inbucket',{})).get('enabled') is True
assert cfg['auth']['site_url'].startswith(('http://127.0.0.1:','http://localhost:'))
p.write_text(s)
PY
supabase gen signing-key --append --algorithm ES256 >"$TMP/signing.log" 2>&1
mkdir -p supabase/migrations
cp "$ROOT/supabase/migrations/"{20260918010500_phase_two_member_foundation.sql,20260921205000_tighten_entitlement_table_acl.sql,20261105200137_revoke_unsafe_member_table_privileges.sql} supabase/migrations/
supabase migration new first_flame_fixture >/dev/null
fixture="$(find supabase/migrations -name '*_first_flame_fixture.sql' -print -quit)"
test -n "$fixture"
# Single timestamped migration: avoid duplicate CLI version when generated in one second.
cat "$ROOT/tests/fixtures/first-flame-provider-local.sql" "$ROOT/launch-backend-staging/membership-atomic/atomic-reservation.sql" > "$fixture"
mkdir -p supabase/functions/read-flamewalker-lesson
cp "$ROOT/supabase/functions/read-flamewalker-lesson/index.ts" supabase/functions/read-flamewalker-lesson/
# Existing atomic SQL is a schema prerequisite, not a repeat of its accepted tests.
npm install --prefix "$TMP/sdk" --no-save --ignore-scripts stripe@22.6.2 >"$TMP/sdk.log" 2>&1
export NBJB_FIXTURE_STRIPE_MODULE="$TMP/sdk/node_modules/stripe"
started=1
if ! supabase start >"$TMP/start.log" 2>&1; then
  echo 'BLOCKED: local stack startup failed; no hosted retry'
  grep -E 'SQLSTATE|duplicate key|migration version|ERROR:|failed to (start|apply)|unhealthy|port is already allocated' "$TMP/start.log" | grep -Eiv 'secret|password|token|authorization|api.key|jwt' | head -n 12 || true
  exit 1
fi
supabase status -o env >"$TMP/local.env" 2>/dev/null
set -a
source "$TMP/local.env"
set +a
case "${API_URL:-}" in http://127.0.0.1:*|http://localhost:*) ;; *) echo 'BLOCKED: nonloopback API'; exit 1;; esac
# No external SMTP, provider key, production account, or hosted URL. All fixtures disappear at cleanup.
node "$ROOT/scripts/first-flame-payment-isolated.mjs"
