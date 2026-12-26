# Contributing

`make qa` checks the TypeScript (`make ts`: `npm ci`, lint, types, tests), builds the extension, tests `turbofire run` against it (`make test-run`), checks in a container that the three writers refuse a default profile folder someone else controls (`make owner`), drives the web interface in Chromium (`make journey`, which downloads the browser once), then runs its tests, the accuracy check, the proofs, the FrankenPHP journey and the development image journeys (`make image`, and `make image-fpm` on PHP-FPM with the README's `turbofire-run-fpm` block) and the demo journey (`make demo`). CI repeats everything but the proofs, on every supported PHP: they only run on your machine, so run `make prove` when `extension/engine.h` or `verification/` changes and quote its result in the pull request. `make qa` needs PHP 8.3 or later, CBMC 6.11, Docker and Node 22.13 or later (or 24). CI runs the TypeScript and the Node agent on 22 and 24.

`main` only takes pull requests, squashed, with the `gate` check green. The title is a conventional commit. No code comments, except about an outside constraint we cannot change. Commits written with an AI end with `Assisted-by: AGENT:MODEL`.

Report security problems [privately](https://github.com/InjustFr/turbofire/security/advisories/new), never in an issue.
