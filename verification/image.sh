#!/bin/bash
image=${1:?usage: image.sh <base image>}
root=$(cd "$(dirname "$0")/.." && pwd)
name=turbofire-image-$$
work=$(mktemp -d) || exit 1
token='s3 cr;et "$HOME" '\''t'
fail=0 runs=0 container= port= send= extra=()

cleanup(){
  command docker ps -aq --filter "name=^$name-" | xargs -I{} docker rm -f {} >/dev/null
  command docker image rm "$name" >/dev/null 2>&1
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

die(){ echo "WRONG $*"; exit 1; }
check(){ if [ "$1" = 0 ]; then echo "ok    $2"; else echo "WRONG $2"; fail=1; fi; }

block(){
  awk -v open="\`\`\`$1" '$0 == open { inside = 1; found++; next } inside && $0 == "```" { inside = 0; next } inside { print } END { exit found != 1 || inside }' "$root/README.md" >"$work/block" && [ -s "$work/block" ] || die "README.md needs exactly one non-empty \`\`\`$1 block"
  cat "$work/block"
}

docker(){
  local command=$1 args=()
  shift
  while [ $# -gt 0 ]; do
    case $command:$1 in
      run:--rm) ;;
      run:-p) port=${2##*:}; args+=(-p "127.0.0.1::$port"); shift ;;
      run:-e) case $2 in
          TURBOFIRE_TOKEN=*) [ "$send" = unset ] || args+=(-e "TURBOFIRE_TOKEN=$send") ;;
          *) args+=(-e "$2") ;;
        esac; shift ;;
      run:my-app-dev) args+=(-d --name "$container" "${extra[@]}" "$name") ;;
      *:my-app-dev) args+=("$name") ;;
      *) args+=("$1") ;;
    esac
    shift
  done
  case $command in
    build) command docker build --build-context "turbofire-source=$work/source" --build-arg "PHP=$image" "${args[@]}" >"$work/build.log" 2>&1 || { cat "$work/build.log"; die "the documented build fails on $image"; } ;;
    run) command docker run "${args[@]}" >/dev/null || die "the documented run command fails" ;;
    *) die "unexpected docker $command in README.md" ;;
  esac
}

dockerfile=$(block 'dockerfile turbofire') || { echo "$dockerfile"; exit 1; }
build=$(block 'sh turbofire-build') || { echo "$build"; exit 1; }
run_php=$(block 'sh turbofire-run') || { echo "$run_php"; exit 1; }
run_frankenphp=$(block 'sh turbofire-run-frankenphp') || { echo "$run_frankenphp"; exit 1; }
grep -q '^FROM scratch AS turbofire-source$' <<<"$dockerfile" || die "the README Dockerfile has no turbofire-source stage, so the working tree would not be built"

mkdir "$work/source" "$work/project" "$work/project/public"
cp "$root"/extension/{config.m4,turbofire.c,engine.h} "$work/source/"
printf '%s\n' "$dockerfile" >"$work/project/Dockerfile"
printf 'profiles/\n' >"$work/project/.dockerignore"
cat >"$work/project/public/index.php" <<'P'
<?php
function turbofire_page(): string { return strrev('egap'); }
echo turbofire_page();
P
cat >"$work/project/public/worker.php" <<'P'
<?php
function turbofire_work(): string { return strrev('krow'); }
$handler = function () { echo turbofire_work(); };
while (frankenphp_handle_request($handler)) {}
P
cd "$work/project" || exit 1
eval "$build"
command docker image inspect "$name" >/dev/null 2>&1 || die "the README build block built no my-app-dev image"

inside(){ local from=$1; shift; command docker run --rm --network none --user 0 --entrypoint sh "$@" "$from" -c "$script" 2>&1; }

script='php -r '\''echo extension_loaded("turbofire") ? "loaded" : "missing";'\'
for value in unset '' "$token"; do
  env=() label=absent; [ "$value" = unset ] || { env=(-e "TURBOFIRE_TOKEN=$value"); label=${value:+set}; label=${label:-empty}; }
  [ "$(inside "$name" "${env[@]}")" = loaded ]; check $? "turbofire is loaded without a startup warning, TURBOFIRE_TOKEN $label"
done

script='find / \( -path /proc -o -path /sys -o -path /dev -o -path /etc/hostname -o -path /etc/hosts -o -path /etc/mtab -o -path /etc/resolv.conf \) -prune -o -type f -exec cksum {} + -o -type l -print | sort'
inside "$image" >"$work/base.files"
inside "$name" >"$work/dev.files"
grep -q ' /usr/local/bin/php$' "$work/base.files" || die "cannot list the files of $image"
added=$(diff "$work/base.files" "$work/dev.files" | sed -n 's/^[<>] [0-9]* [0-9]* //p' | sort -u)
[ "$(wc -l <<<"$added" | xargs)" = 2 ] && grep -q '^/usr/local/lib/php/extensions/.*/turbofire\.so$' <<<"$added" && grep -qx '/usr/local/etc/php/conf.d/turbofire.ini' <<<"$added"
status=$?; check $status "the lines add only the extension and its ini file"
[ $status = 0 ] || echo "$added"

script='test -f /etc/alpine-release'
if inside "$name" >/dev/null; then
  script='! command -v gcc && ! command -v cc && ! command -v make'
  inside "$name" >/dev/null; check $? "the Alpine image has no gcc and no make"
fi

script='cat "$PHP_INI_DIR/conf.d/turbofire.ini"'
ini=$(inside "$name")
metadata=$(command docker history --no-trunc "$name"; command docker inspect "$name")
grep -qxF 'turbofire.token=${TURBOFIRE_TOKEN}' <<<"$ini" && ! grep -qF 'TURBOFIRE_TOKEN=' <<<"$metadata$ini"
check $? "the image holds the name of the variable and no token"

script='command -v frankenphp'
if inside "$name" >/dev/null; then
  flavor=frankenphp run=$run_frankenphp scheme=https
else
  flavor=php run=$run_php scheme=http
fi

get(){ curl -sfk --max-time 10 "$@"; }
count(){ find "$work/project/profiles" -name '*.json' | wc -l | xargs; }
expect(){
  local answered=$? i
  for i in $(seq 20); do [ "$(count)" -ge "$2" ] && break; sleep 0.25; done
  sleep 0.5
  [ $answered = 0 ] && [ "$(count)" = "$2" ]; check $? "$1"
}
start(){
  send=$1; shift; extra=("$@")
  runs=$((runs + 1)) container=$name-$runs
  rm -rf "$work/project/profiles" && mkdir "$work/project/profiles"
  eval "$run"
  [ -n "$port" ] || die "the $flavor run block publishes no port"
  url=$scheme://localhost:$(command docker port "$container" "$port/tcp" | head -1 | sed 's/.*://')
  for _ in $(seq 60); do get "$url/index.php" >/dev/null && return; sleep 0.25; done
  command docker logs "$container"
  die "the $flavor server does not answer on $scheme"
}
stop(){ command docker rm -f "$container" >/dev/null; }

start "$token"
[ "$(command docker inspect -f '{{.Config.User}}' "$container")" = "$(id -u):$(id -g)" ]; check $? "the server runs as the host user and answers on $scheme"
[ "$(get "$url/")" = page ]; expect "a request without a header records nothing" 0
get -H 'X-Turbofire: wrong' "$url/" >/dev/null; expect "a wrong token records nothing" 0
get -H "X-Turbofire: $token" "$url/" >/dev/null; expect "the token records one profile" 1
profile=$(find "$work/project/profiles" -name '*.json' | head -1)
[ -n "$profile" ] && grep -q '"turbofire_page"' "$profile" && [ "$(ls -l "$profile" | cut -c1-10)" = -rw------- ]
check $? "the host user reads the profile, mode 0600"
stop

for value in unset ''; do
  start "$value"
  label="TURBOFIRE_TOKEN empty"; [ "$value" = unset ] && label="TURBOFIRE_TOKEN absent"
  [ "$(get -H "X-Turbofire: $token" "$url/")" = page ] && get -H 'X-Turbofire;' "$url/" >/dev/null && ! command docker logs "$container" 2>&1 | grep -qE 'PHP (Warning|Fatal)|Warning: '
  check $? "$label: the page answers and PHP does not warn"
  expect "$label: nothing is recorded" 0
  stop
done

if [ $flavor = frankenphp ]; then
  start "$token" -e 'FRANKENPHP_CONFIG=worker /app/public/worker.php 1'
  [ "$(get -H "X-Turbofire: $token" "$url/worker.php")" = work ]; expect "a worker request with the token records one profile" 1
  profile=$(find "$work/project/profiles" -name '*.json' | head -1)
  [ -n "$profile" ] && grep -q '"turbofire_work"' "$profile"; check $? "the worker profile holds the called function"
  [ "$(get "$url/worker.php")" = work ]; expect "the next worker request is not recorded" 1
  stop
fi
exit $fail
