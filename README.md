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

## In Docker

Profile a page of an app that runs in Docker. You need nothing from Turbofire on your machine: your Dockerfile downloads the sources of the extension and builds them. This works on the official `php` images (NTS and ZTS, Debian and Alpine) and on FrankenPHP, for PHP 8.3 to 8.6.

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
RUN printf 'extension=turbofire\nturbofire.token=${TURBOFIRE_TOKEN}\n' > "$PHP_INI_DIR/conf.d/turbofire.ini"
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

Request a page with the token, in the header `X-Turbofire`:

```sh
curl -H 'X-Turbofire: change-me' http://localhost:8000/
curl -k -H 'X-Turbofire: change-me' https://localhost:8443/
```

The profile is a JSON file in `profiles/`, in your project. Add `profiles/` to `.gitignore` and to `.dockerignore`. Without `TURBOFIRE_TOKEN`, or with an empty one, nothing is recorded.

In Compose, the same options are the keys `user` (the two numbers printed by `id -u` and `id -g`, as `"1000:1000"`), `environment` and `volumes`.

The container runs as your user because a profile can only be read by the user who wrote it, so that user must be you. With rootless Docker, leave `--user` out: root in the container is already your user.

If no profile appears and the container log says `turbofire: cannot write to turbofire.output_dir`, the container cannot write in the mounted folder, usually because the folder did not exist and Docker created it as root. Remove it (`sudo rm -r profiles`), create it again with `mkdir profiles` and restart the container.

**Keep these lines in a development stage, never in production.** A set token slows every request, traced or not (see [What it costs](#what-it-costs)). Anyone who has the token can make your server trace and write files. Profiles reveal function names, file paths and request paths.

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
