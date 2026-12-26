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
run_fpm=$(block 'sh turbofire-run-fpm') || { echo "$run_fpm"; exit 1; }
grep -q '^FROM scratch AS turbofire-source$' <<<"$dockerfile" || die "the README Dockerfile has no turbofire-source stage, so the working tree would not be built"

mkdir "$work/source" "$work/project" "$work/project/public"
cp "$root"/extension/{config.m4,turbofire.c,engine.h} "$work/source/"
printf '%s\n' "$dockerfile" >"$work/project/Dockerfile"
printf 'profiles/\n' >"$work/project/.dockerignore"
cat >"$work/project/public/index.php" <<'P'
<?php
function turbofire_page(): string { return strrev('egap'); }
echo turbofire_page();
$_SERVER['REQUEST_URI'] = '/changed';
$_SERVER['REQUEST_METHOD'] = 'PUT';
P
cat >"$work/project/public/worker.php" <<'P'
<?php
function turbofire_work(): string { return strrev('krow'); }
$handler = function () { echo turbofire_work(); };
while (frankenphp_handle_request($handler)) {}
P
cat >"$work/project/public/fpm.php" <<'P'
<?php
function turbofire_page(): string { return strrev('egap'); }
function turbofire_earlier(): void {}
if (isset($_GET['earlier'])) turbofire_earlier();
echo turbofire_page(), ' ', getmypid(), ' ', getenv('TURBOFIRE_TOKEN') === false ? 'unseen' : 'seen';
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
elif script='command -v php-fpm'; inside "$name" >/dev/null; then
  flavor=fpm run=$run_fpm scheme=fcgi
  grep -q -- '-p 127\.0\.0\.1:9000:9000' <<<"$run" || die "the php-fpm run block of README.md must publish port 9000 on 127.0.0.1 only"
else
  flavor=php run=$run_php scheme=http
fi

get(){ curl -sfk --max-time 10 "$@"; }
[ $flavor != fpm ] || get(){ python3 "$root/verification/fastcgi.py" "$@"; }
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
  for _ in $(seq 60); do get "$url/index.php" >/dev/null 2>&1 && return; sleep 0.25; done
  command docker logs "$container"
  get "$url/index.php" >/dev/null
  die "the $flavor server does not answer on $scheme"
}
stop(){ command docker rm -f "$container" >/dev/null; }
labelled(){
  local want=$1; shift
  rm -f "$work/project/profiles"/*.json
  get -H "X-Turbofire: $token" "$@" >/dev/null; expect "a request for ${*: -1} records one profile" 1
  grep -qF "\"label\":\"$want\"," "$work/project/profiles"/*.json; check $? "its label is $want"
}

start "$token"
[ "$(command docker inspect -f '{{.Config.User}}' "$container")" = "$(id -u):$(id -g)" ]; check $? "the server runs as the host user and answers on $scheme"
[ "$(get "$url/")" = page ]; expect "a request without a header records nothing" 0
get -H 'X-Turbofire: wrong' "$url/" >/dev/null; expect "a wrong token records nothing" 0
get -H "X-Turbofire: $token" "$url/" >/dev/null; expect "the token records one profile" 1
profile=$(find "$work/project/profiles" -name '*.json' | head -1)
[ -n "$profile" ] && grep -q '"turbofire_page"' "$profile" && [ "$(ls -l "$profile" | cut -c1-10)" = -rw------- ]
check $? "the host user reads the profile, mode 0600"
labelled 'GET /slow-page' "$url/slow-page?q=hidden"
labelled 'GET /other%20page' "$url/other%20page"
if [ $flavor = fpm ]; then
  labelled 'GET /abs' --param 'REQUEST_URI=http://user:pw@host/abs?q=x' "$url/slow-page"
  labelled 'GET /' --param 'REQUEST_URI=https://host' "$url/slow-page"
  labelled 'GET /' --param 'REQUEST_URI=http://host?q=x' "$url/slow-page"
  labelled 'GET //a/b' --param 'REQUEST_URI=//a/b?q=x' "$url/slow-page"
  labelled 'GET /a/http://b' --param 'REQUEST_URI=/a/http://b' "$url/slow-page"
  labelled 'GET /index.php' --param 'REQUEST_URI=' "$url/slow-page"
  labelled 'GET /index.php' --param 'REQUEST_URI' "$url/slow-page"
fi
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

if [ $flavor = fpm ]; then
  for clear_env in no yes; do
    pool=$'[www]\npm = static\npm.max_children = 1' seen=seen sees=sees
    [ $clear_env = no ] || pool+=$'\nclear_env = yes' seen=unseen sees='does not see'
    printf '%s\n' "$pool" >"$work/pool.conf"
    start "$token" -v "$work/pool.conf:/usr/local/etc/php-fpm.d/zz-turbofire.conf:ro"
    label="clear_env = $clear_env"
    read -r body _ variable <<<"$(get "$url/fpm.php?earlier")"
    [ "$body $variable" = "page $seen" ]; expect "$label: the page $sees TURBOFIRE_TOKEN and is not recorded" 0
    read -r _ process _ <<<"$(get -H "X-Turbofire: $token" "$url/fpm.php?id=hidden")"
    [ -n "$process" ]; expect "$label: the token records one profile while PHP-FPM runs" 1
    profile=$(find "$work/project/profiles" -name '*.json' | head -1)
    [ -n "$profile" ] && grep -q '"turbofire_page"' "$profile" && ! grep -q turbofire_earlier "$profile"
    check $? "$label: the profile holds the function of this request and none of the earlier one"
    [ -n "$profile" ] && ! grep -q hidden "$profile"; check $? "$label: the query string is not in the profile"
    read -r _ next _ <<<"$(get "$url/fpm.php")"
    [ -n "$process" ] && [ "$next" = "$process" ]; expect "$label: the next request of the same process is not recorded" 1
    command docker stop "$container" >/dev/null
    [ "$(command docker inspect -f '{{.State.ExitCode}}' "$container")" = 0 ]; expect "$label: docker stop ends PHP-FPM with code 0 and records nothing" 1
    stop
  done
fi
exit $fail
