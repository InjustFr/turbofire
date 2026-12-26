SHELL := /bin/bash
JOBS ?= 4
EXTENSION := $(CURDIR)/extension/modules/turbofire.so

WORKER_IMAGE ?= dunglas/frankenphp:1-php8.5
PHP_IMAGE ?= php:8.5-cli
SANDBOX := docker run --rm --network none --user 0 --entrypoint bash -v $(CURDIR)/extension:/source:ro -v $(CURDIR)/verification/docker:/verify:ro

.PHONY: extension test-extension accuracy prove bench worker test-image qa

extension:
	cd extension && { [ -f Makefile ] || { phpize && ./configure --enable-turbofire; }; } >/dev/null
	rm -f extension/modules/turbofire.so extension/.libs/turbofire.so extension/turbofire.lo extension/turbofire.o
	$(MAKE) -C extension -j$(JOBS) >/dev/null

test-extension: extension
	cd extension && TEST_PHP_ARGS="-q" NO_INTERACTION=1 php run-tests.php -n -q -j$(JOBS) -d extension=$(EXTENSION) tests

accuracy: extension
	php verification/accuracy.php 60

prove:
	verification/prove.sh

bench: extension
	php bench/overhead.php 11

worker:
	$(SANDBOX) $(WORKER_IMAGE) /verify/worker.sh

test-image:
	$(SANDBOX) $(PHP_IMAGE) /verify/extension.sh

qa: test-extension
	$(MAKE) -j3 accuracy prove worker
