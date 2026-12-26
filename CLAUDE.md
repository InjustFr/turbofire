# Turbofire

Profiler for PHP (first) and Node. C extension for PHP; TypeScript for the Node agent, CLI, MCP server and Vue interface.

- `extension/engine.h`: the call tree, plain C with no PHP in it, proved by CBMC. Every elapsed nanosecond and byte is charged to exactly one node; inclusive figures are derived, never stored.
- `extension/turbofire.c`: PHP hooks, request detection, JSON.
- `verification/`: proofs, accuracy, container journeys. `bench/`: overhead.

## Rules

- Low overhead and correct figures come before features. A change to `extension/` quotes `make bench` before and after in its pull request.
- Before saying something works, use the `verify-turbofire` skill, and `verify-turbofire-engine` when `engine.h` changes.
- Never write comments, except about an outside constraint we cannot change.
- Never record arguments, query strings, headers or other user data in a profile. Everything read from a profile is untrusted input.
- Do not present sampled or estimated figures as exact.
- PHP 8.3 to 8.6, NTS and ZTS, FrankenPHP workers included.
- The interface follows [docs/guides/frontend.md](docs/guides/frontend.md).
- One branch and one pull request per feature, conventional title, `make qa` first.

## Profile format `turbofire/1`

`functions`: `[name, file, line]`. `nodes`: `[parent, function, calls, self time ns, self memory bytes, self peak growth bytes]`, parent `-1` at the top and always before its children. `outside`: time, memory and peak spent in no function. Self times plus `outside` equal `time`.
