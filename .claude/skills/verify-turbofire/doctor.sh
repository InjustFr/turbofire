#!/bin/bash
cd "$(dirname "$0")/../../.."
so=extension/modules/turbofire.so; bad=0
[ -f $so ] || { echo "not built: make extension"; exit 1; }
for source in extension/turbofire.c extension/engine.h; do [ $so -nt $source ] || { echo "stale: $source is newer than the build, run make extension"; bad=1; }; done
php -n -d extension="$PWD/$so" -r 'echo extension_loaded("turbofire") ? "loads in PHP " . PHP_VERSION . "\n" : "does not load\n";' || { echo "PHP died loading it: make extension"; bad=1; }
command -v cbmc >/dev/null && cbmc --version || echo "cbmc missing: make prove cannot run"
docker info >/dev/null 2>&1 && echo "docker up" || echo "docker down: make worker cannot run"
exit $bad
