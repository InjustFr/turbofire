SHELL := /bin/bash
JOBS ?= 4
RELEASE_TAG ?= v$(shell date -u +%Y.%m.%d.%H%M)
EXTENSION := $(CURDIR)/extension/modules/turbofire.so

WORKER_IMAGE ?= dunglas/frankenphp:1-php8.5
PHP_IMAGE ?= php:8.5-cli
BASE_IMAGE ?= php:8.5-cli
FPM_IMAGE ?= php:8.5-fpm
ONCE := python3 bin/once.py
IMAGE_READS := extension README.md verification/image.sh verification/fastcgi.py
DEMO_READS := demo extension packages package.json package-lock.json tsconfig.base.json Dockerfile .dockerignore verification/demo.sh
SANDBOX := docker run --rm --network none --user 0 --entrypoint bash -v $(CURDIR)/extension:/source:ro -v $(CURDIR)/verification/docker:/verify:ro

.PHONY: extension test-extension accuracy prove bench worker owner test-image image image-fpm demo rules ts test-run journey qa once-accuracy once-prove once-worker once-owner once-image once-image-fpm once-demo release

extension:
	cd extension && { [ -f Makefile ] || { phpize && ./configure --enable-turbofire; }; } >/dev/null
	rm -f extension/modules/turbofire.* extension/.libs/turbofire.* extension/turbofire.la extension/turbofire.lo extension/turbofire.o
	$(MAKE) -C extension -j$(JOBS) >/dev/null
	@php -n -d extension=$(EXTENSION) -r 'exit(extension_loaded("turbofire") ? 0 : 1);' || { echo "The extension was built but does not load"; exit 1; }

test-extension: extension
	cd extension && TEST_PHP_ARGS="-q" NO_INTERACTION=1 php run-tests.php -n -q -j$(JOBS) -d extension=$(EXTENSION) tests

accuracy: extension
	php verification/accuracy.php 60

prove:
	verification/prove.sh

bench: extension
	php bench/overhead.php 11
	node bench/node.js 11

worker:
	$(SANDBOX) $(WORKER_IMAGE) /verify/worker.sh

owner:
	image=$$(printf 'FROM node:22-slim AS node\nFROM $(PHP_IMAGE)\nCOPY --from=node /usr/local/bin/node /usr/local/bin/\n' | docker build -q -) && $(SANDBOX) -v $(CURDIR)/packages:/packages:ro $$image /verify/owner.sh

test-image:
	$(SANDBOX) $(PHP_IMAGE) /verify/extension.sh

image:
	verification/image.sh $(BASE_IMAGE)

image-fpm:
	verification/image.sh $(FPM_IMAGE)

demo:
	verification/demo.sh

rules:
	python3 bin/rules.py
	python3 bin/ci_plan.py --self-test
	python3 bin/once.py --self-test

ts:
	npm ci --no-audit --no-fund
	npm run lint
	npm run typecheck
	npm test

test-run: extension
	npm ci --no-audit --no-fund
	npm run test:run

journey: extension
	npm ci --no-audit --no-fund
	npm run build
	npx playwright install $(if $(CI),--with-deps) chromium
	npm run test:journey

qa: rules test-run
	+$(ONCE) ts . ':!extension' ':!verification' ':!bench' ':!docs' ':!.claude' ':!*.md'
	+$(ONCE) test-extension extension
	+$(ONCE) journey extension packages package.json package-lock.json tsconfig.base.json
	$(MAKE) -j3 once-accuracy once-prove once-worker once-owner once-image once-image-fpm once-demo

once-accuracy:
	+$(ONCE) accuracy extension verification/accuracy.php

once-prove:
	+$(ONCE) prove extension/engine.h verification

once-worker:
	+WORKER_IMAGE=$(WORKER_IMAGE) $(ONCE) worker extension verification/docker

once-owner:
	+PHP_IMAGE=$(PHP_IMAGE) $(ONCE) owner extension packages/node/src packages/cli/src packages/profile/src verification/docker/owner.sh

once-image:
	+BASE_IMAGE=$(BASE_IMAGE) $(ONCE) image $(IMAGE_READS)

once-image-fpm:
	+FPM_IMAGE=$(FPM_IMAGE) $(ONCE) image-fpm $(IMAGE_READS)

once-demo:
	+$(ONCE) demo $(DEMO_READS)

release:
	git fetch origin main
	@test "$$(git rev-parse HEAD)" = "$$(git rev-parse origin/main)" || { echo "Check out an up-to-date main first"; exit 1; }
	git tag $(RELEASE_TAG)
	git push origin $(RELEASE_TAG)
