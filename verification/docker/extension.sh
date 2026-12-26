#!/bin/bash
set -e
mkdir /build && cd /source && cp config.m4 *.c *.h /build && cp -r tests /build && cd /build && rm -f tests/*.{php,diff,out,exp,log,sh}
phpize >/dev/null && ./configure --enable-turbofire >/dev/null
make -j4 2>&1 | grep -E "warning:|error:" || true
test -f modules/turbofire.so
php -n -r 'echo PHP_VERSION, PHP_ZTS ? " ZTS" : " NTS", "\n";'
NO_INTERACTION=1 php run-tests.php -n -q -j4 -d extension=/build/modules/turbofire.so tests > /tmp/tests.log 2>&1 || true
grep -E "^(FAIL|Tests (passed|failed|skipped))" /tmp/tests.log
find tests -name '*.diff' -exec cat {} +
grep -q "^Tests passed *: *[1-9]" /tmp/tests.log && ! grep -q "^FAIL" /tmp/tests.log
