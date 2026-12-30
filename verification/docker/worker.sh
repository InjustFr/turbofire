#!/bin/bash
bash /verify/extension.sh >/tmp/build.log 2>&1 || { cat /tmp/build.log; exit 1; }
mkdir -p /site && cat > /site/index.php <<'P'
<?php
function work(string $id): string { $end = hrtime(true) + 50_000_000; while (hrtime(true) < $end); return strrev($id); }
$handler = function () {
    echo ($_GET['id'] ?? '') === 'hog' ? strlen(str_repeat('x', 200_000_000)) : work($_GET['id'] ?? 'none');
    $_SERVER['REQUEST_URI'] = '/changed';
    $_SERVER['REQUEST_METHOD'] = 'PUT';
};
while (frankenphp_handle_request($handler)) {}
P
cat > /site/plain.php <<'P'
<?php
function plain(): string { return 'plain'; }
echo plain();
P
for name in sampled traced hidden_from; do
printf '<?php\nfunction %s_work(): void { $end = hrtime(true) + 500_000_000; while (hrtime(true) < $end); }\n%s_work(); echo "%s";\n' "$name" "$name" "$name" > "/site/$name.php"
done
printf 'memory_limit=64M\nextension=/build/modules/turbofire.so\nturbofire.token=secret\nturbofire.output_dir=/tmp/profiles\n' > "$PHP_INI_DIR/conf.d/zz-turbofire.ini"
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
[ "$(get "localhost:8099/index.php?id=hog")" != 200000000 ]; hog=$?
newest=$(ls /tmp/profiles/*.json | tail -1)
grep -q '"work"' "$newest" && echo "ok    the worker profile holds the called function" || { echo "WRONG the worker profile misses work()"; fail=1; }
grep -q hidden "$newest" && { echo "WRONG the query string is in the profile"; fail=1; } || echo "ok    the query string is not in the profile"
check(){ if [ "$1" = 0 ]; then echo "ok    $2"; else echo "WRONG $2"; fail=1; fi; }
check $hog "a saved recording leaves memory_limit as it was"
newest(){ ls -t /tmp/profiles/*.json | head -1; }
rm -f /tmp/profiles/*.json
secret=(-H 'X-Turbofire: secret')
for mode in 'X-Turbofire-Mode;' 'X-Turbofire-Mode: trace'; do
get "${secret[@]}" -H "$mode" localhost:8099/plain.php >/dev/null; sleep 0.3; grep -q '"mode":"trace"' "$(newest)"; check $? "a trace with the header $mode"; rm -f /tmp/profiles/*.json
done
get -H 'X-Turbofire: wrong' -H 'X-Turbofire-Mode: sample' localhost:8099/plain.php >/dev/null; expect "a wrong token with a mode records nothing" 0
get -H 'X-Turbofire-Mode: sample' localhost:8099/plain.php >/dev/null; expect "a mode without a token records nothing" 0
[ "$(get "${secret[@]}" -H 'X-Turbofire-Mode: S3cret' localhost:8099/plain.php)" = plain ]; check $? "a page with an unknown mode answers"
expect "an unknown mode records nothing" 0
grep -q 'expected trace or sample' /tmp/server.log && ! grep -q S3cret /tmp/server.log; check $? "the log names the modes and not the value"
get "${secret[@]}" -H 'X-Turbofire-Mode: sample' "localhost:8099/index.php?id=hidden" >/dev/null; expect "a sampled worker request records one profile" 1
grep -q '"mode":"sample"' "$(newest)" && grep -q '"work"' "$(newest)"; check $? "the sample holds the called function"
! grep -qE 'frankenphp_handle_request|include /site|hidden|secret' "$(newest)"; check $? "the sample starts at the request handler and holds no query string or header"
get "localhost:8099/index.php?id=def" >/dev/null; expect "the next worker request is not sampled" 1
rm -f /tmp/profiles/*.json
requests=()
for _ in 1 2 3 4; do
get "${secret[@]}" -H 'X-Turbofire-Mode: sample' localhost:8099/sampled.php >/dev/null & requests+=($!)
get "${secret[@]}" localhost:8099/traced.php >/dev/null & requests+=($!)
get localhost:8099/hidden_from.php >/dev/null & requests+=($!)
done
wait "${requests[@]}"
expect "concurrent requests record one profile each" 8
own=0
for file in /tmp/profiles/*.json; do
if grep -q '"mode":"sample"' "$file"; then mine=sampled; else mine=traced; fi
grep -q "\"${mine}_work\"" "$file" && [ "$(grep -oE '[a-z_]+_work"' "$file" | sort -u | wc -l)" = 1 ] || own=1
done
check $own "each profile holds only the functions of its own request"
[ "$(grep -l '"mode":"sample"' /tmp/profiles/*.json | wc -l)" = 4 ]; check $? "four of them are samples"
labelled(){
  local want=$1 newest; shift
  rm -f /tmp/profiles/*.json
  get -H 'X-Turbofire: secret' "$@" >/dev/null; expect "a worker request for ${*: -1} records one profile" 1
  newest=$(ls /tmp/profiles/*.json)
  grep -qF "\"label\":\"$want\"," "$newest" && echo "ok    its label is $want" || { echo "WRONG its label is not $want: $(grep -o '"label":"[^"]*"' "$newest")"; fail=1; }
}
labelled 'GET /slow-page' "localhost:8099/slow-page?q=hidden"
labelled 'POST /other-page' -d x=1 localhost:8099/other-page
rm -f /tmp/profiles/*.json
kill $server; wait $server || fail=1
expect "shutdown records nothing" 0
exit $fail
