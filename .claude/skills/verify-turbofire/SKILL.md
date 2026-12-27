---
name: verify-turbofire
description: Drive the Turbofire profiler the way a user does (turbofire run and report, trace a PHP script, profile a web request with a token, FrankenPHP workers, record a Node script or server) and prove its counts, times, memory and overhead. Use before saying a change to extension/, packages/node, packages/cli, bench/ or the profile format works.
---

# Verify Turbofire

Today's surfaces are the PHP extension (a CLI script traced with `TURBOFIRE_TRACE=1`, or a web request carrying the `X-Turbofire` token, traced or, with `TURBOFIRE_MODE=sample` / `X-Turbofire-Mode: sample`, sampled, each writing one JSON profile in `turbofire.output_dir`), the Node agent (`packages/node`, loaded with `node --import`, for a script or a server) and the `turbofire` command (`run` traces a script, `report` reads a profile, `open` serves the web interface, `mcp` serves the profiles to an AI assistant).

## Launch

`make extension` builds `extension/modules/turbofire.so` for the `php` on the PATH. Nothing stays running. Always build through `make`: on macOS, overwriting the file in place makes the system kill PHP (exit 137).

## Doctor

`.claude/skills/verify-turbofire/doctor.sh` says whether the build is present, fresh and loadable, and whether CBMC and Docker are available. Run it first when anything looks off.

## Drive

| Question | Command |
|---|---|
| Do `run` and `report` work? | `npm ci`, `make test-run`, `npm test`, then [run](features/run.md) and [report](features/report.md) |
| Does the MCP server answer an assistant? | `npm test`, `make test-run`, then [mcp](features/mcp.md) |
| Does the web interface work? | `make journey`, then [open](features/open.md) |
| Do the interface image and the compose demo work? | `make demo`, then [demo](features/demo.md) |
| What does a trace of this script give? | `.claude/skills/verify-turbofire/drive.sh <script.php> [name]` |
| Are counts, memory and time right? | `make accuracy` |
| Is a default folder someone else controls refused? | `make owner` |
| Do web requests, tokens and workers behave? | `make worker` (`WORKER_IMAGE=<local FrankenPHP image>` to avoid a download) |
| Do the README's Docker lines work? | `make image` (`BASE_IMAGE=dunglas/frankenphp:1-php8.5` for another base) |
| Do they work on PHP-FPM, through FastCGI? | `make image-fpm` (`FPM_IMAGE=php:8.5-fpm-alpine` for another base) |
| Does it build and pass on another PHP? | `make test-image PHP_IMAGE=php:8.4-cli` |
| Does the Node agent record, control and count right? | `make ts` (real `node` processes against known answers) |
| What does it cost? | `make bench` (`BENCH_VENDOR=<a vendor folder with nikic/php-parser>` adds real code) |
| Did the engine itself change? | the `verify-turbofire-engine` skill |

The journeys are in [features/](features/README.md).

## Evidence

`drive.sh` keeps the profile, the script output and a summary in `var/evidence/<name>/`, and refuses to overwrite. For the other commands, quote their output. A proof compares with an answer Turbofire did not compute: the generator's count, `memory_get_usage()`, `hrtime()`. Never compare Turbofire with itself.

Judge overhead on the `cpu` and `instr` columns, never on elapsed time: this machine is shared. Rerun when the two disagree on the direction.

## Cleanup

The containers remove themselves and the scripts delete their temporary files. Evidence stays in `var/evidence/`; delete only the folder you created.
