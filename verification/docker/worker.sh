#!/bin/bash
bash /verify/extension.sh >/tmp/build.log 2>&1 || { cat /tmp/build.log; exit 1; }
mkdir -p /site && cat > /site/index.php <<'P'
<?php
function work(string $id): string { return strrev($id); }
$handler = function () { echo work($_GET['id'] ?? 'none'); };
while (frankenphp_handle_request($handler)) {}
P
cat > /site/plain.php <<'P'
<?php
function plain(): string { return 'plain'; }
echo plain();
P
printf 'extension=/build/modules/turbofire.so\nturbofire.token=secret\nturbofire.output_dir=/tmp/profiles\n' > "$PHP_INI_DIR/conf.d/zz-turbofire.ini"
printf '{\n admin off\n frankenphp {\n  worker /site/index.php 1\n }\n}\n:8099 {\n root * /site\n php_server\n}\n' > /site/Caddyfile
frankenphp run --config /site/Caddyfile >/tmp/server.log 2>&1 & server=$!
for _ in $(seq 40); do curl -sf localhost:8099/plain.php >/dev/null && break; sleep 0.25; done
count(){ ls /tmp/profiles/*.json 2>/dev/null | wc -l; }
fail=0
expect(){ sleep 0.3; local found; found=$(count | xargs); if [ "$found" = "$2" ]; then echo "ok    $1"; else echo "WRONG $1: $found profiles, expected $2"; fail=1; fi; }
get(){ curl -s "$@"; }
get localhost:8099/plain.php >/dev/null; expect "no token records nothing" 0
get -H 'X-Turbofire: wrong' localhost:8099/plain.php >/dev/null; expect "a wrong token records nothing" 0
get -H 'X-Turbofire: secret' localhost:8099/plain.php >/dev/null; expect "the token records a request" 1
get -H 'X-Turbofire: secret' "localhost:8099/index.php?id=hidden" >/dev/null; expect "the token records a worker request" 2
get "localhost:8099/index.php?id=def" >/dev/null; expect "the next worker request is not recorded" 2
newest=$(ls /tmp/profiles/*.json | tail -1)
grep -q '"work"' "$newest" && echo "ok    the worker profile holds the called function" || { echo "WRONG the worker profile misses work()"; fail=1; }
grep -q hidden "$newest" && { echo "WRONG the query string is in the profile"; fail=1; } || echo "ok    the query string is not in the profile"
kill $server; wait $server || fail=1
expect "shutdown records nothing" 2
exit $fail
