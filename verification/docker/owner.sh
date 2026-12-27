#!/bin/bash
umask 002
mkdir -p /repo/extension /repo/packages /repo/node_modules/@turbofire /work/set
cp /source/{config.m4,turbofire.c,engine.h} /repo/extension
cp -r /packages/node /packages/cli /packages/profile /repo/packages
ln -s /repo/packages/profile /repo/node_modules/@turbofire/profile
(cd /repo/extension && phpize && ./configure --enable-turbofire && make -j4) >/tmp/build.log 2>&1 || { cat /tmp/build.log; exit 1; }
extension=/repo/extension/modules/turbofire.so
folder=/tmp/turbofire
fail=0

cat >/work/script.php <<'P'
<?php
function work(): string { return 'out'; }
echo work();
exit(7);
P
printf "process.stdout.write('out'); process.exitCode = 7\n" >/work/app.cjs
echo "turbofire.output_dir=$folder" >/work/set/php.ini

developer(){ setpriv --reuid=1000 --regid=1000 --clear-groups env HOME=/tmp "$@"; }
check(){ if [ "$1" = 0 ]; then echo "ok    $2"; else echo "WRONG $2"; awk 1 /tmp/out /tmp/err; fail=1; fi; }
made(){ mkdir "$1" && chmod "$2" "$1" && chown "$3:$3" "$1"; }
linked(){ ln -s "$1" "$folder" && chown -h "$2:$2" "$folder"; }
aside(){
  local old path
  old=$(mktemp -d /var/tmp/case.XXXXXX)
  for path in "$folder" /tmp/target; do
    if [ -e "$path" ] || [ -L "$path" ]; then mv "$path" "$old"; fi
  done
}
arrange(){
  aside
  case $1 in
    missing) ;;
    own-*) made "$folder" "${1#own-}" 1000 ;;
    other-link) made /tmp/target 700 1000; linked /tmp/target 12345 ;;
    other-*) made "$folder" "${1#other-}" 12345 ;;
    link) made /tmp/target 700 1000; linked /tmp/target 1000 ;;
    link-to-other) made /tmp/target 777 12345; linked /tmp/target 1000 ;;
  esac
}
entries(){ find "$(readlink -f "$folder")" -mindepth 1 2>/dev/null | wc -l; }
profiles(){ find "$(readlink -f "$folder")" -maxdepth 1 -name '*.json' 2>/dev/null | wc -l; }

traced(){ developer env TURBOFIRE_TRACE=1 "${@:2}" php -n -d "extension=$extension" ${1:+-d "turbofire.output_dir=$1"} /work/script.php >/tmp/out 2>/tmp/err; }
agent(){ developer env TURBOFIRE_TRACE=1 "$@" node --import /repo/packages/node/src/agent.js /work/app.cjs >/tmp/out 2>/tmp/err; }
command_line(){ developer env "$@" node --experimental-strip-types --disable-warning=ExperimentalWarning -e "import('/repo/packages/cli/src/run.ts').then(async ({ run }) => { process.exitCode = await run('/work/script.php', []); })" >/tmp/out 2>/tmp/err; }

records(){
  case $1 in
    php) traced '' ;;
    node) agent ;;
    run) command_line ;;
  esac
}

refused(){
  local state=$1 reason=$2 writer code out setting status
  for writer in php node run; do
    arrange "$state"
    code=7 out=out setting=turbofire.output_dir
    [ $writer != node ] || setting=TURBOFIRE_OUTPUT_DIR
    [ $writer != run ] || { code=1 out=; }
    records $writer
    status=$?
    [ $status = $code ] && [ "$(cat /tmp/out)" = "$out" ] && [ "$(entries)" = 0 ] && grep -q "turbofire: .*$folder.*$reason.*$setting" /tmp/err
    check $? "$writer writes nothing in the default folder ($state): it $reason"
  done
  arrange "$state"
  traced '' TURBOFIRE_MODE=sample
  status=$?
  [ $status = 7 ] && [ "$(cat /tmp/out)" = out ] && [ "$(entries)" = 0 ] && grep -q "turbofire: .*$reason" /tmp/err
  check $? "php samples nothing into it ($state)"
}

accepted(){
  local state=$1 writer status
  for writer in php node run; do
    arrange "$state"
    records $writer
    status=$?
    [ $status = 7 ] && [ "$(cat /tmp/out)" = out ] && [ "$(profiles)" = 1 ] && [ "$(entries)" = 1 ]
    check $? "$writer writes in the default folder ($state)"
    [ "$state" != missing ] || { [ "$(stat -c %a "$folder")" = 700 ]; check $? "$writer creates it 0700"; }
  done
}

for state in other-700 other-777 other-link link-to-other; do refused $state 'belongs to another user'; done
for state in own-775 own-777 own-1777; do refused $state 'is writable by others'; done
for state in missing own-700 own-755 link; do accepted $state; done

aside
linked /tmp/target 1000
traced ''
status=$?
[ $status = 7 ] && [ "$(cat /tmp/out)" = out ] && [ ! -e /tmp/target ] && grep -q "turbofire: .*$folder cannot be checked" /tmp/err
check $? "php refuses a default folder it cannot check"

arrange other-777
agent TURBOFIRE_OUTPUT_DIR=
status=$?
[ $status = 7 ] && [ "$(entries)" = 0 ] && grep -q 'belongs to another user' /tmp/err
check $? "node takes an empty TURBOFIRE_OUTPUT_DIR as unset"

for writer in php node run; do
  arrange other-777
  case $writer in
    php) traced "$folder" ;;
    node) agent "TURBOFIRE_OUTPUT_DIR=$folder" ;;
    run) command_line PHPRC=/work/set ;;
  esac
  status=$?
  [ $status = 7 ] && [ "$(profiles)" = 1 ] && ! grep -q 'another user' /tmp/err
  check $? "$writer writes in a set folder of another user"
done

request(){ php -r '$context = stream_context_create(["http" => ["header" => array_slice($argv, 2), "method" => "POST", "ignore_errors" => true]]); echo file_get_contents($argv[1], false, $context), "\n", $http_response_header[0];' -- "$@" >/tmp/out 2>/tmp/err; }
listening(){ for _ in $(seq 40); do (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null && return; sleep 0.25; done; }

arrange other-777
developer php -n -d "extension=$extension" -d turbofire.token=secret -S 127.0.0.1:8099 -t /work >/tmp/server.log 2>&1 &
server=$!
listening 8099
for mode in trace sample; do
  request http://127.0.0.1:8099/script.php 'X-Turbofire: secret' "X-Turbofire-Mode: $mode"
  grep -qx out /tmp/out && grep -q ' 200 ' /tmp/out && [ "$(entries)" = 0 ]
  check $? "a web request ($mode) answers and writes nothing in the folder of another user"
done
sleep 0.5
kill $server
wait $server
[ "$(grep -c 'turbofire: .*belongs to another user' /tmp/server.log)" = 2 ]
check $? "and each one logs the warning"

developer env TURBOFIRE_TOKEN=secret TURBOFIRE_PORT=8098 node --import /repo/packages/node/src/agent.js -e 'setTimeout(() => {}, 20000)' >/tmp/server.log 2>&1 &
server=$!
listening 8098
request http://127.0.0.1:8098/start 'X-Turbofire: secret'
request http://127.0.0.1:8098/stop 'X-Turbofire: secret'
grep -q ' 500 ' /tmp/out && [ "$(entries)" = 0 ] && grep -q 'belongs to another user' /tmp/server.log
check $? "the /stop of the Node agent answers 500"
kill $server
exit $fail
