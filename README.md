# Turbofire

A performance profiler for PHP, and soon Node, made to be read by people and by AI assistants. It records exact call counts, time and memory for every caller and callee, on your own machine.

**Status: early.** The PHP extension works and is tested. The `run` and `report` commands work from a clone of this repository. The web interface, comparing profiles, the MCP server and the Node agent are [planned](https://github.com/InjustFr/turbofire/issues).

## Use it

You need PHP 8.3 or later with its development headers, a C compiler, and Node 22.13 or later (or 24) for the `turbofire` command. The extension itself does not need Node. The command is not on npm yet: run it from a clone.

```sh
npm ci
make extension
npx turbofire run your-script.php --its-own-options
npx turbofire report /tmp/turbofire/1798299926917-0123456789abcdef.json
```

`node_modules/.bin/turbofire` also works from any other folder.

`run <script.php> [args]` traces the script with the `php` of your PATH and your php.ini. The script keeps its input, output and exit code (128 + the signal number if a signal kills it), and receives every argument after its path. Turbofire prints the path of the profile on stderr, one for each process the script forks, and waits for those processes to end, as well as for PHP programs the script leaves running in the background.

`report <profile>` prints a Markdown summary, short enough to paste into an AI prompt: totals, then the hottest functions by self time, inclusive time, memory (how much each one raised the peak) and calls.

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
| `turbofire.max_nodes` | `1000000` | size limit of the call tree; a profile says how many calls it dropped |

Profiles hold function names, file paths and the request path. They never hold arguments, query strings or headers.

## What it costs

CPU time of the whole process, PHP 8.6 on an Apple Silicon laptop, fastest of 11 interleaved runs (`make bench`):

| | No token | Token set, request not traced | Tracing |
|---|---|---|---|
| PHP-Parser, 60 files printed again | +1.4% | +9.0% | +19% |
| Sorting and rendering orders, 1.9 million calls | +0.3% | +2.5% | +39% |
| 2 million calls to an empty function | -0.9% | +8.7% | +67% |

Differences under about 2% are noise.

On Linux (thread-safe PHP 8.5 in a container on the same laptop), tracing cost about +20% on PHP-Parser and +63% on the orders. That run was noisier, by up to 10% either way, so take it as an order of magnitude.

Tracing adds some 30 to 40 ns to a call on macOS and 70 to 95 ns on Linux. A function called a million times therefore looks slower than it is, while its count stays exact. Measure your own machine with `make bench`.

## Why trust the numbers

- `make accuracy` runs random programs whose call counts are known in advance, and compares memory and time with PHP's own functions.
- `make prove` checks the call-tree engine with the [CBMC](https://www.cprover.org/cbmc/) model checker, then breaks the engine in seven ways and requires each to be caught. Its bounds and assumptions are [written down](.claude/skills/verify-turbofire-engine/SKILL.md).

## Licence

[MIT](LICENSE)
