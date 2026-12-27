# Turbofire

Profiler for PHP (first) and Node. C extension for PHP; TypeScript for the Node agent, CLI, MCP server and Vue interface.

- `extension/engine.h`: the call tree, plain C with no PHP in it, proved by CBMC. Every elapsed nanosecond and byte is charged to exactly one node; inclusive figures are derived, never stored.
- `extension/turbofire.c`: PHP hooks, request detection, JSON.
- `packages/node` (`@turbofire/node`): the Node agent, plain JavaScript loaded with `node --import`, driving V8 through `node:inspector`. Node 22.13 or later, or 24.
- `verification/`: proofs, accuracy, container journeys. `bench/`: overhead.
- `Dockerfile`: the image of the interface (`open`, `report`, `mcp`). `demo/`: the compose demo, driven by `make demo`.
- `packages/profile` (`@turbofire/profile`): checks a profile, derives its figures and compares two profiles, for every TypeScript tool. Node 22.13 or later, or 24; `make ts` runs its lint, types and tests.
- `packages/cli` (`@turbofire/cli`): the `turbofire run`, `turbofire report` (`--compare` included), `turbofire open` (the web interface) and `turbofire mcp` (MCP server over stdio for AI assistants) commands, run from source without a build. `make test-run` runs `run` and `mcp` against the real extension.
- `packages/web` (`@turbofire/web`): the Vue interface served by `open`, built to a git-ignored `dist/` (`npm run build`). The profile is read, analysed, compared, sorted and searched in a web worker. `make journey` drives it in Chromium on profiles made by the extension.

## Rules

- Low overhead and correct figures come before features. A change to `extension/` quotes `make bench` before and after in its pull request.
- Before saying something works, use the `verify-turbofire` skill, and `verify-turbofire-engine` when `engine.h` changes.
- Never write comments, except about an outside constraint we cannot change.
- Never record arguments, query strings, headers or other user data in a profile. Everything read from a profile is untrusted input.
- Do not present sampled or estimated figures as exact.
- PHP 8.3 to 8.6, NTS and ZTS, FrankenPHP workers included.
- The interface follows [docs/guides/frontend.md](docs/guides/frontend.md).
- One branch and one pull request per feature, conventional title, `make qa` first. It skips a step that already passed on the same files with the same tools, in any worktree (`bin/once.py`, kept in `.git/turbofire-passed`; delete that folder to run everything). A step that starts reading other files adds them to its line in the Makefile.

## Profile format `turbofire/1`

One JSON object. Every mode has `format` (`turbofire/1`), `runtime`, `runtimeVersion`, `mode` (`trace` or `sample`), `createdAt` (Unix ms), `label` (script path, or request method and path; `node` for inline code). A reader refuses a mode it does not know.

The order of the nodes is the call order, in both modes: a `trace` node is written at its first call, a `sample` node when a sample first saw it (nodes only the memory sampler saw come after). Readers list functions, callers and callees in that order.

### `trace` (PHP): measured

Header: `time` (total, ns), `peakMemory` (bytes), `droppedCalls` (calls past the node limit).

`functions`: `[name, file, line]`. `nodes`: `[parent, function, calls, self time ns, self memory bytes, self peak growth bytes]`, parent `-1` at the top and always before its children. `outside`: time, memory and peak spent in no function. Self times plus `outside` equal `time`.

### `sample` (Node and PHP): estimated

Header:

- `time`: estimated total ns of the samples that were not idle. `idle`: estimated ns spent waiting, not part of `time`.
- `timeInterval`: ns between two time samples. `memoryInterval`: bytes allocated, on average, between two memory samples. They say how fine the estimates are.
- `counts`: whether exact call counts were asked for. When `true`, times are inflated, because V8 runs the program unoptimised.

`functions`: `[name, file, line, calls]`. `calls` is the exact number of calls started during the recording, or `null`: always `null` when `counts` is `false`, and for `async` functions, generators, the top level of a script or module, Node's own and native functions, a function started before the recording, and a function whose sampled entry cannot be matched to a counted one. Never 0. A function with a count may have no node. There are no counts per caller. `file` is `null` for native code, `eval` and `data:` modules.

`nodes`: `[parent, function, self time ns, self allocated bytes]`, parent `-1` at the top and always before its children. Both figures are estimates. Allocated bytes are those of the JavaScript heap, objects already freed included; memory outside it (`Buffer` contents) is not there. Garbage collection is the function `(garbage collector)`. In a server recording, Node's own work to receive the control requests is included under Node's functions.

`outside`: estimated `[time, memory]` spent in no function. Self times plus `outside` equal `time`. There is no peak memory and no dropped calls. V8 keeps only the innermost frames of a very deep stack (some 255 for time, 128 for memory), so such a call path starts in the middle.

`lines` (optional, Node only): `[function, samples, [[line, samples, outside, possible], …]]`, for functions with a file and samples of their own. `samples` counts the samples of the function's own time, on all its call paths; the lines are the 5 with the most of them, so a line's share of the self time is **estimated**. V8 gives a line without its file. `outside` is `true` when the line is before or after the function (when its end is unknown: before it, or past the end of its file): that time is in code V8 inlined into it, and no time is moved from a function to another. `possible` is `[name, line]` of the function of the same file declared on or just before that line, or `null`; it is a guess, as the line may be of another file. In a recording stopped by the end of the program, sources are read from disk and the end of a function is known only when V8 still lists it.

Everything above that names V8 or Node is about the Node agent. PHP writes the same shape with `null` where it measures nothing: `memoryInterval`, every memory figure (of `outside` and of `nodes`), `idle` (waiting is inside the function that waits) and every `calls`; `counts` is `false`. It adds `droppedSamples`: the samples that did not fit under `turbofire.max_nodes`, charged to their closest caller that did. A profile has either a `memoryInterval` and every memory figure, or neither. PHP keeps the innermost 1024 frames.
