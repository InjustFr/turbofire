# Turbofire

A performance profiler for PHP and Node, made to be read by people and by AI assistants, on your own machine. For PHP it records exact call counts, time and memory for every caller and callee, or, at a much lower cost, estimates the time by sampling. For Node it estimates time and memory by sampling, and can count calls per function.

**Status: early.** The PHP extension and the Node agent work and are tested. The `run`, `report` and `open` commands (the web interface), comparing two PHP profiles included, and the [MCP server for AI assistants](#ai-assistants) work from a clone of this repository. The web interface draws a flame graph on the overview, a call graph of who calls whom, and a full page flame graph with zoom and search, both in time or memory.

## Try it

With nothing but Docker: a slow PHP page, a slow Node page and the interface that explains them.

```sh
git clone https://github.com/InjustFr/turbofire.git
cd turbofire/demo
docker compose up
```

The interface is at http://127.0.0.1:7227/. [demo/README.md](demo/README.md) records the pages.

## Use it

### PHP

You need PHP 8.3 or later with its development headers and a C compiler. The `turbofire` command also needs Node 22.13 or later (or 24); the extension itself does not need Node. The command is not on npm yet: run it from a clone.

```sh
npm ci
make extension
npx turbofire run your-script.php --its-own-options
npx turbofire report /tmp/turbofire/1798299926917-0123456789abcdef.json
```

`node_modules/.bin/turbofire` also works from any other folder.

`run <script.php> [args]` traces the script with the `php` of your PATH and your php.ini. The script keeps its input, output and exit code (128 + the signal number if a signal kills it), and receives every argument after its path. Turbofire prints the path of the profile on stderr, one for each process the script forks, and waits for those processes to end, as well as for PHP programs the script leaves running in the background.

`report <profile>` reads a PHP or [Node](#node) profile and prints a Markdown summary, short enough to paste into an AI prompt: totals, then the hottest functions by self time, inclusive time, memory (for a traced PHP profile, how much each one raised the peak) and calls. A [sampled](#sampling) PHP profile has no memory and no calls.

| Option | Default | |
|---|---|---|
| `--json` | off | the same facts as one JSON object |
| `--limit <n>` | `10` | lines in each ranking |

An example, cut to one ranking:

```markdown
# Turbofire profile

`/app/orders.php`, `php` `8.6.1`, 2026-12-26T16:08:24.260Z

Total time 198 ms, peak memory 6.78 MB, 1895531 calls, 16 functions.

Call counts are exact. Times come from tracing, which adds a small cost to each call.

## Hottest by self time

2 of 16 functions.

| Function | Calls | Time/call | Self | Inclusive | Self net memory | Self peak growth | Location | Main caller |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `Order::{closure:Order::total():5}` | 1316520 | 41.9 ns | 55.2 ms | 55.2 ms | 0 B | 0 B | `/app/orders.php:5` | `array_map` ×1316520 |
| `array_map` | 109710 | 982 ns | 52.5 ms | 108 ms | 39.3 MB | 0 B | built in | `Order::total` ×109710 |
```

`report --compare <before> <after>` says what a change did between two PHP profiles: totals, then the functions whose self time, inclusive time, memory and calls differ the most, each with the figures before, after and their difference, and the caller whose number of calls changed the most. It takes `--json` and `--limit` too.

```sh
npx turbofire report --compare /tmp/turbofire/before.json /tmp/turbofire/after.json
```

An example where the second script renders twice as often, cut to two lines of one ranking:

```markdown
# Turbofire comparison

- Before: `/app/orders.php`, `php` `8.6.1`, 2026-12-26T17:38:40.353Z
- After: `/app/orders.php`, `php` `8.6.1`, 2026-12-26T17:38:40.799Z

|  | Before | After | Difference |
| --- | --- | --- | --- |
| Total time | 190 ms | 357 ms | +167 ms |
| Peak memory | 6.78 MB | 6.78 MB | +272 B |
| Total calls | 1895531 | 3791061 | +1895530 |
| Functions | 16 | 16 | 0 |

New functions: 0. Gone functions: 0.

Warning: Tracing inflates the measured time of these very short, very frequent functions, so their real share is lower: `Order::{closure:Order::total()}`, `array_map`.

Neither profile dropped calls, so call count differences are exact.

Times come from two single runs: differences between them can be noise, so run each version several times before concluding. Tracing adds a small cost to each call.

A time difference marked "noise?" is under a quarter of the smaller value or under a hundredth of the larger total time.

## Self time differences

2 of 16 functions that differ are shown. 7 left out: their difference is small and may be noise.

| Function | Calls | Self | Inclusive | Time/call | Self net memory | Self peak growth | Location | Caller |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `Order::{closure:Order::total()}` | 1316520 → 2633040 (+1316520) | 50.4 ms → 95.7 ms (+45.3 ms) | 50.4 ms → 95.7 ms (+45.3 ms) | 38.3 ns → 36.4 ns (-1.92 ns) | 0 B → 0 B (0 B) | 0 B → 0 B (0 B) | `/app/orders.php:7` | `array_map`: calls 1316520 → 2633040 (+1316520), inclusive 50.4 ms → 95.7 ms (+45.3 ms) |
| `array_map` | 109710 → 219420 (+109710) | 49.5 ms → 91.8 ms (+42.4 ms) | 99.9 ms → 188 ms (+87.7 ms) | 910 ns → 855 ns (-55.5 ns) | 39.3 MB → 78.7 MB (+39.3 MB) | 0 B → 0 B (0 B) | built in | `Order::total`: calls 109710 → 219420 (+109710), inclusive 99.9 ms → 188 ms (+87.7 ms) |
```

- Call count differences are **exact**, unless a profile dropped calls, which is said.
- Time differences are **not**: they come from two single runs. A difference under a quarter of the smaller value, or under a hundredth of the larger total time, is marked `noise?` and left out of the time rankings. Larger ones can be noise too, above all on a busy machine: run each version several times before concluding.
- Functions are matched by name and file, so lines added above them change nothing. Closures of one function share their name and are compared as one group. A renamed or moved function shows as gone and new.
- Both profiles must come from the same runtime. Sampled profiles cannot be compared yet.

### Web interface

Build it once, then open a profile:

```sh
npm ci
npm run build
npx turbofire open /tmp/turbofire/1798299926917-0123456789abcdef.json
```

`open [profile]` starts a local server, prints its address and runs until Ctrl+C. It does not open the browser. With a profile, the address shows it, and the other profiles of its folder can be chosen (a Docker project's `profiles/` works). Without one, it lists the recent profiles of `/tmp/turbofire`. Sampled profiles open too, their figures marked as estimated: Node ones, and PHP ones with times only, as they measure no memory. Only traced PHP profiles can be compared.

The server listens on `127.0.0.1` only, refuses any other `Host`, serves nothing but its own files and the `.json` profiles directly in that folder, and the page sends nothing anywhere. It has no password: **while it runs, other programs and other users of the same machine can read the profiles of that folder.** Stop it when you are done, above all on a shared machine.

`open --listen <IPv4 address>:<port>` listens there instead, for a container whose port is published on `127.0.0.1`. It then answers the `Host` `127.0.0.1` with any port, so the published port may differ, and refuses any other. That check is not a password: **whoever reaches the port can read the profiles**. Never publish it on another address.

Without Node, set an environment variable:

```sh
TURBOFIRE_TRACE=1 php -d extension=$PWD/extension/modules/turbofire.so your-script.php
```

The profile is a JSON file in `/tmp/turbofire`. For web requests, FrankenPHP workers included, set a secret in php.ini and send it as a header:

```ini
extension=turbofire.so
turbofire.token=change-me
```

```sh
curl -H 'X-Turbofire: change-me' https://localhost/slow-page
```

| Setting | Default | |
|---|---|---|
| `turbofire.token` | empty | no token, no web profiling |
| `turbofire.output_dir` | `/tmp/turbofire` | where profiles go |
| `turbofire.max_nodes` | `1000000` | size limit of the call tree; a profile says how many calls, or samples, did not fit |

Profiles hold function names, file paths and the request path. They never hold arguments, query strings or headers.

#### The default folder

On a shared machine, someone else can create `/tmp/turbofire` before you, then read its listing, delete your profiles or replace them. So when no folder is chosen, PHP, the Node agent and `turbofire run` write there only if it belongs to the user who records and neither its group nor others can write to it (a symbolic link there must belong to that user too). Otherwise, or if the folder cannot be checked, nothing is written and a warning says why.

A folder chosen with `turbofire.output_dir` (PHP) or `TURBOFIRE_OUTPUT_DIR` (Node) is used as it is, `/tmp/turbofire` included. On the warning, choose a folder with that setting, or make the folder yours and `chmod go-w` it.

#### Sampling

Tracing times every call, so a function called a million times is charged for the cost of watching it. Sampling reads the PHP stack about every millisecond instead. Choose it when the recording starts:

```sh
TURBOFIRE_TRACE=1 TURBOFIRE_MODE=sample php -d extension=$PWD/extension/modules/turbofire.so your-script.php
TURBOFIRE_MODE=sample npx turbofire run your-script.php
curl -H 'X-Turbofire: change-me' -H 'X-Turbofire-Mode: sample' https://localhost/slow-page
```

`TURBOFIRE_MODE` and `X-Turbofire-Mode` take `trace` (the default, also when absent or empty) or `sample`. Any other value records nothing and says so in PHP's error log. A sampled profile follows the same rules as a trace: same folder and file names, mode 0600, nothing from the request but its path.

Which to pick:

- **Sampling** to learn where the time goes, above all in busy code with many small calls, or on a heavy page.
- **Tracing** to learn how many times each function is called (a function "called too often"), how much memory it takes, or to see functions too brief to be sampled.

What a sampled PHP profile is and is not:

- Times are **estimates**. There are no call counts and no memory: the profile holds `null`, never 0.
- Waiting (`sleep`, a query) counts in the function that waits, as in tracing.
- PHP is only read where it can be interrupted: at the start of a function, at each turn of a loop and after a built-in function. A user function with no loop and no call inside therefore has its time counted in its caller.
- A long step PHP cannot interrupt (copying a large string) may be counted in the next built-in function called by the same function, or in a function called next if its body starts with a loop: PHP cannot tell then whether that loop has already turned. Just before `Fiber::suspend()` it counts in the code that resumed the fiber; just before `Generator::next()` or `send()` it may count in the generator.
- On PHP 8.4 and later a built-in function has its own time; those PHP runs without a call frame (`strlen`, `in_array` and the like) count in their caller. On PHP 8.3 built-in functions are not charged: their time counts in the function that called them, and one is listed only when it calls PHP code back.
- Only the innermost 1024 frames of a deeper stack are kept, so such a call path starts in the middle.
- A sampled web request also pays the "token set" cost below.
- A forked child writes no profile; its parent's is complete.
- With opcache's function JIT and register allocation (`opcache.jit=function`), PHP can lose local variables whenever it is interrupted, so sampling refuses to start and says so in the error log. The tracing JIT is fine.
- `turbofire report` and `turbofire mcp` read it. `turbofire open` reads it too, times only.

### Node

Node 22.13 or later, or 24. Nothing to compile and no dependency: the agent is loaded with `--import` from a clone of this repository.

```sh
TURBOFIRE_TRACE=1 node --import /path/to/turbofire/packages/node/src/agent.js app.js
```

The profile covers the program from start to exit, `process.exit` and uncaught errors included. It keeps its exit code and output.

For a server, set a secret, then start and stop a recording without restarting it:

```sh
TURBOFIRE_TOKEN=change-me node --import /path/to/turbofire/packages/node/src/agent.js server.js
curl -X POST -H 'X-Turbofire: change-me' http://127.0.0.1:7226/start
curl -X POST -H 'X-Turbofire: change-me' http://127.0.0.1:7226/stop
```

`/stop` answers with the path of the profile, which covers everything the process did in between. The listener only exists when a token is set, and only on `127.0.0.1`.

With `TURBOFIRE_COUNTS=1`, parts of the program can stay slower after `/stop`. Without it, this can still happen now and then: it was seen on Node 24.24, on arm64 and x86. On x86, only Node 24.24 was measured since the latest change to reduce it; on arm64, Node 22.16, 22.24 and 26.15 kept their speed. The speed may come back by itself while the program runs, and restarting the server gives it back.

| Variable | Default | |
|---|---|---|
| `TURBOFIRE_TRACE` | unset | `1` records from start to exit |
| `TURBOFIRE_TOKEN` | unset | secret of the start and stop listener; none, no listener |
| `TURBOFIRE_PORT` | `7226` | port of the listener; `0` picks a free one, printed on stderr |
| `TURBOFIRE_OUTPUT_DIR` | `/tmp/turbofire` | where profiles go |
| `TURBOFIRE_COUNTS` | unset | `1` adds exact call counts per function, at a high cost |

With neither `TURBOFIRE_TRACE=1` nor `TURBOFIRE_TOKEN`, the agent does nothing.

`npx turbofire report <profile>` reads it, with the same `--json` and `--limit` options. Every time and memory figure is an estimate, marked `~` (in JSON, its name starts with `estimated`). An example, cut to one ranking:

```markdown
# Turbofire profile

`/app/app.cjs`, `node` `22.16.0`, 2026-12-26T18:16:30.589Z

Recording length ~209 ms: ~88.3 ms in functions, ~71.5 ms of garbage collection, ~208 µs outside any function, ~48.6 ms idle.

Memory allocated on the JavaScript heap ~115 MB, ~32 KB of it outside any function. Memory outside that heap (`Buffer` contents) is not included.

23 functions.

Times and memory are estimates from sampling: a time sample every 1 ms, and a memory sample every 32 KB allocated on average. A function shown at 0 was not caught by a sample, which does not mean it cost nothing.

Calls were not counted: set TURBOFIRE_COUNTS=1 to count them.

## Hottest by self time

2 of 23 functions.

| Function | Calls | Self | Inclusive | Allocated memory | Location | Main caller |
| --- | --- | --- | --- | --- | --- | --- |
| `fib` | not counted | ~44.8 ms | ~44.8 ms | ~0 B | `/app/app.cjs:1` | `module /app/app.cjs` ~44.8 ms |
| `build` | not counted | ~42.4 ms | ~42.4 ms | ~114 MB | `/app/app.cjs:2` | `module /app/app.cjs` ~42.4 ms |
```

Node's own and native functions with no self time are left out of the inclusive ranking, so that the module loader does not hide your functions; the report says how many.

What a Node profile is and is not:

- Time and memory are **estimates**, sampled every millisecond and every 32 KiB. A function far shorter than that may not appear.
- Waiting (timers, network, `await`) is reported apart, as idle time, and charged to no function.
- Memory is what was allocated on the JavaScript heap. `Buffer` contents and other native memory are not in it.
- Call counts are exact but per function, not per caller, and absent for `async` functions, generators, the top level of a file and Node's own functions. While counting, V8 runs the program unoptimised, so **times are inflated**.
- V8 can **inline** a function: copy it into its caller to run faster. In a server that has already handled requests, the time and memory of such a function can then be charged to its caller, so a function's own time may include functions it calls. Starting a recording makes V8 discard its optimised code and compile it again, which avoids this when the caller does little work of its own, but not always; code runs a little slower while V8 does it, and in some cases stays slower after `/stop` (see above). When the program collects its own coverage (`NODE_V8_COVERAGE`), the code is not discarded. A function's page, `report` and the MCP server show the lines where it spends its own time, with their estimated share. A line outside the function is time in code V8 inlined into it, and the function declared there is named only as possible.
- A server recording includes, under Node's own functions, the work Node does to receive `/start` and `/stop`, so even an idle server shows some.
- Only the main thread is recorded; worker threads run normally. A forked process writes its own profile.
- A long recording grows in memory, and `/stop` blocks the event loop while it writes.
- While recording, `SIGINT` and `SIGTERM` still leave a profile when the program has no handler of its own. Node delivers them between two turns of the event loop, so a program stuck in a loop then needs `SIGKILL`. A handler that ends the program by some other signal than these two leaves none.

Profiles hold function names, file paths and the script path. They never hold arguments, environment values, query strings or the token.

## AI assistants

`turbofire mcp` is an [MCP](https://modelcontextprotocol.io) server over stdio: an assistant reads your profiles by itself, finds why a request is slow, follows the callers to the line where each function is declared, and checks what a change did. It only reads, and only the profile folder.

Run `npm ci` in your clone, then add it to Claude Code, for every project:

```sh
claude mcp add --scope user turbofire -- /path/to/turbofire/packages/cli/src/turbofire.ts mcp
```

For other assistants:

```json
{
  "mcpServers": {
    "turbofire": {
      "command": "/path/to/turbofire/packages/cli/src/turbofire.ts",
      "args": ["mcp"]
    }
  }
}
```

Start that file itself, not `node` with it: its first line gives Node the memory a very large profile needs.

| Tool | What it answers |
|---|---|
| `list_profiles` | the recent profiles: id, label, date, runtime, mode, total time |
| `hottest_functions` | the `report` of one profile |
| `function_detail` | one function with its callers and callees |
| `compare_profiles` | the `report --compare` of two PHP profiles |

It reads the folder `turbofire run` writes to with the `php` of its PATH and your php.ini, or `/tmp/turbofire` without one. To read another folder, add its absolute path after `mcp` (in JSON, `"args": ["mcp", "/path/to/profiles"]`).

The function names, file paths, labels and file names of your profiles are sent to the assistant, and so to its provider.

## In Docker

Profile a page of an app that runs in Docker. You need nothing from Turbofire on your machine: your Dockerfile downloads the sources of the extension and builds them. This works on the official `php` images (`cli`, `zts` and `php:*-fpm`, Debian and Alpine) and on FrankenPHP, for PHP 8.3 to 8.6.

Add these lines at the end of your Dockerfile, with the `ARG` line at the very top, above your first `FROM`, and set `PHP` to your base image:

```dockerfile turbofire
ARG PHP=php:8.5-cli

FROM scratch AS turbofire-source
ADD https://github.com/InjustFr/turbofire.git#main:extension /

FROM ${PHP} AS turbofire-build
COPY --from=turbofire-source / /usr/src/php/ext/turbofire
RUN docker-php-ext-install turbofire

FROM ${PHP} AS dev
COPY --from=turbofire-build /usr/local/lib/php/extensions/ /usr/local/lib/php/extensions/
RUN printf 'extension=turbofire\nturbofire.token=${TURBOFIRE_TOKEN}\nturbofire.output_dir=/tmp/turbofire\n' > "$PHP_INI_DIR/conf.d/turbofire.ini"
```

If your Dockerfile already has a stage that sets PHP up, drop the `ARG` line and write the name of that stage instead of `${PHP}` in both places. The build needs root, so that stage must not end with another `USER`. The first two stages are thrown away: the lines add only the extension and its ini file to `dev`.

Build the image from your project folder, which also gets a folder for the profiles:

```sh turbofire-build
mkdir -p profiles
docker build --target dev -t my-app-dev .
```

Then run it. With an official `php` image, for an app whose front page is `public/index.php`:

```sh turbofire-run
docker run --rm --user "$(id -u):$(id -g)" \
  -e TURBOFIRE_TOKEN=change-me \
  -v "$PWD/profiles:/tmp/turbofire" \
  -v "$PWD:/app" -w /app \
  -p 8000:8000 \
  my-app-dev php -S 0.0.0.0:8000 -t public
```

With FrankenPHP, worker mode included:

```sh turbofire-run-frankenphp
docker run --rm --user "$(id -u):$(id -g)" \
  -e TURBOFIRE_TOKEN=change-me \
  -e XDG_DATA_HOME=/tmp/data -e XDG_CONFIG_HOME=/tmp/config \
  -v "$PWD/profiles:/tmp/turbofire" \
  -v "$PWD:/app" \
  -p 8443:443 \
  my-app-dev
```

The two `XDG` variables let FrankenPHP keep its certificates in a folder your user can write: without them it stops at startup.

With an official `php:*-fpm` image, behind your web server:

```sh turbofire-run-fpm
docker run --rm --user "$(id -u):$(id -g)" \
  -e TURBOFIRE_TOKEN=change-me \
  -v "$PWD/profiles:/tmp/turbofire" \
  -v "$PWD:/app" -w /app \
  -p 127.0.0.1:9000:9000 \
  my-app-dev
```

Keep `127.0.0.1` in `-p`: whoever reaches port 9000 can run PHP code.

What to set with `php-fpm`:

- Run the container as your user. Otherwise the image runs its workers as `www-data`, which cannot write in your folder, or writes profiles you cannot read.
- Mount your app at the path your web server sends to PHP-FPM.
- `clear_env` changes nothing: the token is read when PHP-FPM starts, so a new token needs a restart.
- nginx and Apache pass the `X-Turbofire` header on their own.

Request a page with the token, in the header `X-Turbofire` (with `php-fpm`, through your web server):

```sh
curl -H 'X-Turbofire: change-me' http://localhost:8000/
curl -k -H 'X-Turbofire: change-me' https://localhost:8443/
```

The profile is a JSON file in `profiles/`, in your project. Add `profiles/` to `.gitignore` and to `.dockerignore`. Without `TURBOFIRE_TOKEN`, or with an empty one, nothing is recorded.

In Compose, the same options are the keys `user` (the two numbers printed by `id -u` and `id -g`, as `"1000:1000"`), `environment` and `volumes`. With `php-fpm`, publish no port: the web server reaches the service by its name, as in `app:9000`.

The container runs as your user because a profile can only be read by the user who wrote it, so that user must be you. With rootless Docker, leave `--user` out: root in the container is already your user. This does not work with `php-fpm`, which does not run its workers as root.

If the log says `turbofire: no profile written, /tmp/turbofire belongs to another user` (or `is writable by others`), PHP was not told which folder to use. You have older lines, or your own mount at `/tmp/turbofire`: add `turbofire.output_dir=/tmp/turbofire` to the ini file (for the Node agent, set `TURBOFIRE_OUTPUT_DIR=/tmp/turbofire`), or make the folder yours and `chmod go-w` it (see [the default folder](#the-default-folder)).

If no profile appears and the container log says `turbofire: cannot write to turbofire.output_dir`, the container cannot write in the mounted folder, usually because the folder did not exist and Docker created it as root. Remove it (`sudo rm -r profiles`), create it again with `mkdir profiles` and restart the container.

To look at these profiles with no Node on your machine, add the Turbofire interface to your compose file. Compose builds it from this repository:

```yaml turbofire-compose
services:
  turbofire:
    build: https://github.com/InjustFr/turbofire.git#main
    user: "1000:1000"
    read_only: true
    volumes:
      - ./profiles:/tmp/turbofire:ro
    ports:
      - "127.0.0.1:7227:7227"
```

Give it the same `user` and the same profile folder as your app: a profile has mode 0600, so only the user who wrote it reads it. With rootless Docker, where your app runs as root in its container, write `user: "0:0"`. Then open http://127.0.0.1:7227/. An app that writes as another user needs its own folder and its own interface.

The same image runs `report`, and the [MCP server](#ai-assistants) over stdin and stdout (in an MCP client, give `docker` as the command and the rest as its arguments, with `-f /path/to/compose.yaml` after `compose`):

```sh
docker compose run --rm -T turbofire report /tmp/turbofire/1798299926917-0123456789abcdef.json
docker compose run --rm -T turbofire mcp
```

**Keep these lines in a development stage, never in production.** A set token slows every request, traced or not (see [What it costs](#what-it-costs)). Anyone who has the token can make your server trace and write files. Profiles reveal function names, file paths and request paths.

## What it costs

### PHP

CPU time of the whole process, PHP 8.6 on an Apple Silicon laptop, fastest of 31 interleaved runs (`make bench`):

| | No token | Token set, request not traced | Tracing | Sampling |
|---|---|---|---|---|
| PHP-Parser, 60 files printed again | +0.6% | +3.0% | +16% | +0.8% |
| Sorting and rendering orders, 1.9 million calls | +3.6% | +7.6% | +42% | +4.0% |
| 2 million calls to an empty function | +1.0% | +8.8% | +71% | +5.3% |

All figures come from one series of 31 runs on a loaded machine, so read differences under 5% as noise: the next series gave sampling +6%, +1% and +3%. Sampling includes its thread and the writing of the profile; in instructions it adds under 2%. The sampling column is the command line: a sampled web request adds the "token set" cost. Sampling was not measured on Linux.

On Linux (thread-safe PHP 8.5 in a container on the same laptop), tracing cost about +20% on PHP-Parser and +63% on the orders. That run was noisier, by up to 10% either way, so take it as an order of magnitude.

Tracing adds some 30 to 40 ns to a call on macOS and 70 to 95 ns on Linux. A function called a million times therefore looks slower than it is, while its count stays exact. Measure your own machine with `make bench`.

Pick sampling to ask where the time goes in busy code, tracing to ask for call counts, memory or what is called too often.

### Node

CPU time of the whole process in ms, Node 22.16 on an Apple M1 Max, fastest of 11 interleaved runs (`make bench`):

| | No agent | Token set, not recording | Sampling | Sampling with counts |
|---|---|---|---|---|
| `fib(35)`, tiny calls | 118 | 140 (+19%) | 163 (+38%) | 431 (+266%) |
| Building, sorting and rendering orders | 563 | 578 (+3%) | 657 (+17%) | 1177 (+109%) |

The machine was loaded: between two series the sampling figure on the orders moved between +9% and +17%, so read differences under 10% as noise. Loading the agent adds some 15 to 40 ms to a process, and recording about as much again, which weighs most on short programs.

## Why trust the numbers

- `make accuracy` runs random programs whose call counts are known in advance, and compares memory and time with PHP's own functions.
- `make accuracy` also samples programs that measure themselves with their own clock, each running over a second, and fails when a share is off:

  | Program | Reference | Tolerance |
  |---|---|---|
  | Three functions sharing the time 60/30/10 | the program's clock | 5 points |
  | One function under two callers | the same | 5 points |
  | A long built-in call beside PHP code | the same | 5 points |
  | Time split between a fiber and its caller | the same | 5 points |
  | 10 million tiny calls against a loop that calls nothing | the same program without the extension | 5 points |

  On the last one tracing gives the calling function about 75% of the time where it takes about 48% without a profiler, and sampling says 48%.
- `make prove` checks the call-tree engine with the [CBMC](https://www.cprover.org/cbmc/) model checker, then breaks the engine in seven ways and requires each to be caught. Its bounds and assumptions are [written down](.claude/skills/verify-turbofire-engine/SKILL.md).

The Node agent's tests (`make ts`) compare it with answers it did not compute:

| Figure | Reference | Tolerance | Why |
|---|---|---|---|
| Calls | the program counting its own | exact | V8 counts every call |
| Time of a function busy 800 ms without allocating | the program's clock | 10% | 1 ms samples, and a loaded machine |
| Waiting 500 ms then working 100 ms | the same | the function shows under 150 ms | waiting is idle time |
| Allocating 593 MB in small arrays | the size of V8's arrays, 848 bytes each | 15% | one sample every 32 KiB |

## Licence

[MIT](LICENSE)
