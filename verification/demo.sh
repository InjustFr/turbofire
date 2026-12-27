#!/bin/bash
root=$(cd "$(dirname "$0")/.." && pwd)
name=turbofire-demo-journey-$$
work=$(mktemp -d) || exit 1
image=$name-interface
fail=0
export COMPOSE_PROJECT_NAME=$name DEMO_PHP_PORT=0 DEMO_NODE_PORT=0 DEMO_INTERFACE_PORT=0

cleanup(){
  docker ps -aq --filter "name=^$name-" | xargs -I{} docker rm -f {} >/dev/null
  (cd "$root/demo" && docker compose down --volumes --rmi all --remove-orphans >/dev/null 2>&1)
  docker volume rm "$name-own" >/dev/null 2>&1
  docker image rm "$name-base" >/dev/null 2>&1
  rm -rf "$work"
}
trap cleanup EXIT
trap 'exit 1' INT TERM

die(){ echo "WRONG $*"; exit 1; }
check(){ if [ "$1" = 0 ]; then echo "ok    $2"; else echo "WRONG $2"; fail=1; fi; }
status(){ curl -s -o "$work/body" -w '%{http_code}' --max-time 20 "$@"; }
address(){ docker compose port "$1" "$2"; }
answers(){
  local i
  for i in $(seq 60); do [ "$(status "$1")" != 000 ] && return; sleep 0.25; done
  die "nothing answers on $1"
}
profiles(){ docker compose exec -T interface sh -c 'ls /tmp/turbofire | grep -c json$' </dev/null; }
stopped(){
  local from=$SECONDS
  docker stop "$1" >/dev/null
  [ $((SECONDS - from)) -lt 8 ] && [ "$(docker inspect -f '{{.State.ExitCode}}' "$1")" != 137 ]
}

block=$(awk '$0 == "```sh turbofire-demo-record" { inside = 1; next } inside && $0 == "```" { exit } inside' "$root/demo/README.md")
[ -n "$block" ] || die "demo/README.md needs a \`\`\`sh turbofire-demo-record block"

cd "$root/demo" || exit 1
docker compose up --detach --build >"$work/up.log" 2>&1 || { cat "$work/up.log"; die "the demo does not start"; }
php=http://$(address php 8000) node=http://$(address node 8001) ui=http://$(address interface 7227)
for url in "$php/" "$node/" "$ui/"; do answers "$url"; done

pages=0
for url in "$php/slow" "$php/fixed" "$node/slow" "$node/fixed"; do
  [ "$(status "$url")" = 200 ] && pages=$((pages + 1))
  cp "$work/body" "$work/page-$pages"
done
[ $pages = 4 ] && [ "$(head -1 "$work/page-1")" = "$(head -1 "$work/page-2")" ] && [ "$(head -1 "$work/page-3")" = "$(head -1 "$work/page-4")" ]
check $? "the four pages answer, and each fixed page shows the result of the slow one"
[ "$(profiles)" = 0 ]; check $? "a page requested without the token records nothing"

eval "$block" </dev/null >"$work/record.log" 2>&1 || { cat "$work/record.log"; die "a recording command of demo/README.md fails"; }
[ "$(profiles)" = 4 ]; check $? "each command of demo/README.md records one profile"
paths=($(sed -n 's/^Profile: //p' "$work/record.log"))
[ ${#paths[@]} = 4 ]; check $? "each command prints the path of its profile"

[ "$(status "$ui/")" = 200 ] && grep -q 'id="app"' "$work/body"; check $? "the published port serves the interface"
[ "$(status "$ui/api/profiles")" = 200 ] && cp "$work/body" "$work/list.json"; check $? "and its list of profiles"
for index in 0 1 2 3; do
  [ "$(status "$ui/api/profiles/${paths[index]##*/}")" = 200 ] && cp "$work/body" "$work/$index.json"
  check $? "and the profile ${paths[index]##*/}"
done
for host in evil.example localhost:7227 0.0.0.0:7227 interface:7227; do
  [ "$(status -H "Host: $host" "$ui/api/profiles")" = 421 ] && ! grep -q GET "$work/body"; check $? "the Host $host is refused"
done

run(){ docker compose run --rm -T interface "$@" 2>>"$work/run.log"; }
run report --compare --json "${paths[0]}" "${paths[1]}" </dev/null >"$work/compare.json"
python3 - "$work" <<'P' || fail=1
import json
import sys

work, fail = sys.argv[1], []


def read(name):
    with open("%s/%s" % (work, name)) as file:
        return json.load(file)


def check(passed, what):
    print(("ok    " if passed else "WRONG ") + what)
    fail.extend([] if passed else [what])


def functions(profile):
    found = {}
    for node in profile["nodes"]:
        name = profile["functions"][node[1]][0]
        sampled = profile["mode"] == "sample"
        calls, time = (0, node[2]) if sampled else (node[2], node[3])
        total = found.setdefault(name, [0, 0])
        total[0] += calls
        total[1] += time
    return found


labels = sorted(entry.get("label", "") for entry in read("list.json")["profiles"])
check(labels == ["/app/server.js", "/app/server.js", "GET /fixed", "GET /slow"], "the list holds the four profiles and their labels")
slow, fixed, node_slow, node_fixed = [functions(read("%d.json" % index)) for index in range(4)]
most = max(slow, key=lambda name: slow[name][0])
check(most == "vatRate" and slow[most][0] >= 10000, "the slow PHP page calls vatRate 10,000 times or more, first by calls")
check(fixed["vatRate"][0] <= 100, "the fixed PHP page calls it at most 100 times")
hot = "fibonacciByRecomputingEverything"
first = max(node_slow, key=lambda name: node_slow[name][1])
check(first == hot and node_slow[hot][1] > sum(time for _, time in node_slow.values()) / 2, "the slow Node page spends most of its function time in " + hot)
check(max(node_fixed, key=lambda name: node_fixed[name][1], default=None) != hot, "and it is not first on the fixed page")
largest = read("compare.json")["rankings"]["calls"]["lines"][0]
check(
    largest["name"] == "vatRate" and (largest["calls"]["before"], largest["calls"]["after"]) == (slow["vatRate"][0], fixed["vatRate"][0]),
    "report --compare gives vatRate as the largest change in calls, with the exact counts",
)
sys.exit(bool(fail))
P

run report "${paths[0]}" </dev/null | grep -q '`vatRate`'; check $? "report in the image prints the report"
{
  printf '%s\n' '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"journey","version":"1"}}}' \
    '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
    '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_profiles","arguments":{}}}'
  for _ in $(seq 100); do grep -q '"id":2' "$work/mcp.log" 2>/dev/null && break; sleep 0.2; done
} | run mcp >"$work/mcp.log"
grep -q '"serverInfo"' "$work/mcp.log" && grep -q 'GET /slow' "$work/mcp.log"; check $? "mcp in the image initialises and list_profiles gives the profiles"

[ -z "$(docker compose port node 7226 2>/dev/null | grep -v ':0$')" ]; check $? "the control port of the Node agent is not published"
[ "$(grep -c -e '- "127\.0\.0\.1:' compose.yaml)" = 3 ] && ! grep -qE -e '- "?([0-9$]|0\.0\.0\.0)[^/]*:[0-9]+"?$' <(grep -v '127\.0\.0\.1' compose.yaml)
check $? "every published port is on 127.0.0.1"

user=$(docker image inspect -f '{{.Config.User}}' "$image")
[ -n "$user" ] && [ "$user" != root ] && [ "$user" != 0 ]; check $? "the image does not run as root"
echo 'FROM node:22-alpine' | docker build -q -t "$name-base" - >/dev/null
added=$(($(docker image inspect -f '{{.Size}}' "$image") - $(docker image inspect -f '{{.Size}}' "$name-base")))
[ "$added" -le 40000000 ]; check $? "the image adds at most 40 MB to its base ($added bytes)"
extra=$(docker run --rm --network none --user 0 --entrypoint sh "$image" -c 'command -v php gcc cc make; find / \( -path /proc -o -path /sys \) -prune -o \( -name vite -o -name typescript -o -name "@playwright" -o -name .git -o -path "/tmp/turbofire/*" \) -print | grep -v "^/usr/local/lib/node_modules/"')
[ -z "$extra" ]; check $? "it holds no PHP, compiler, development dependency, .git or profile ${extra//$'\n'/ }"

other=12345:12345
docker volume create "$name-own" >/dev/null
docker run --rm --user 0 --entrypoint sh -v "$name-own:/data" "$image" -c "touch /data/.owned && chown -R $other /data && chmod 700 /data" || die "cannot prepare a volume"
docker run --rm --user "$other" -e TURBOFIRE_TRACE=1 -v "$name-own:/tmp/turbofire" "$name-php" php -r 'function turbofire_own() {} turbofire_own();'
third(){ docker run --rm --network none --user 23456:23456 --entrypoint sh -v "$name-own:/tmp/turbofire:ro" "$image" -c "$1" 2>/dev/null; }
[ "$(docker run --rm --entrypoint sh -v "$name-own:/tmp/turbofire:ro" --user "$other" "$image" -c 'stat -c %a /tmp/turbofire/*.json')" = 600 ]
check $? "a profile of another user has mode 0600"
! third 'cat /tmp/turbofire/*.json' >/dev/null; check $? "a third user reads none of these profiles"

start(){
  docker run -d --name "$name-$1" --read-only --user "$2" -p 127.0.0.1::7227 -v "$3:/tmp/turbofire:ro" "$image" >/dev/null || die "the image does not start"
  url=http://$(docker port "$name-$1" 7227/tcp)
  answers "$url/"
}
start own "$other" "$name-own"
status "$url/api/profiles" >/dev/null
file=$(python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))["profiles"][0]["name"])' "$work/body")
[ "$(status "$url/api/profiles/$file")" = 200 ] && grep -q turbofire_own "$work/body"
check $? "with the same user, any number, read only, the interface lists and opens them"
stopped "$name-own"; check $? "the stopped container ends at once"

start third 23456:23456 "$name-own"
[ "$(status "$url/api/profiles")" = 403 ] && [ "$(cat "$work/body")" = 'permission denied' ] && docker logs "$name-third" 2>&1 | grep -q '^turbofire: cannot read /tmp/turbofire: permission denied$'
check $? "a user that cannot read the folder is told so, in the page and the log"

mkdir "$work/bound"
docker run --rm --user "$(id -u):$(id -g)" -e TURBOFIRE_TRACE=1 -v "$work/bound:/tmp/turbofire" "$name-php" php -d turbofire.output_dir=/tmp/turbofire -r 'function turbofire_own() {} turbofire_own();'
start bound "$(id -u):$(id -g)" "$work/bound"
[ "$(status "$url/api/profiles")" = 200 ] && grep -q '"total":1' "$work/body" && ! grep -q '"error"' "$work/body"
check $? "with the user of the host and a mounted folder, it lists its profiles"

docker run -d -i --name "$name-mcp" "$image" mcp >/dev/null
sleep 1
stopped "$name-mcp"; check $? "a stopped mcp container ends at once"
exit $fail
