# Turbofire

A performance profiler for PHP, and soon Node, made to be read by people and by AI assistants. It records exact call counts, time and memory for every caller and callee, on your own machine.

**Status: early.** The PHP extension works and is tested. The web interface, comparing profiles, the `report` command, the MCP server and the Node agent are [planned](https://github.com/InjustFr/turbofire/issues).

## Use it

You need PHP 8.3 or later with its development headers, and a C compiler.

```sh
make extension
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
