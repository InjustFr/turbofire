# Trace a script

## Sub-features

Exact call counts per caller, self time, memory, recursion, exceptions, `exit`, generators, fibers, `turbofire.max_nodes`.

## How to get to it (user POV)

`TURBOFIRE_TRACE=1 php -d extension=turbofire.so script.php`, with `TURBOFIRE_MODE=sample` to sample instead of tracing.

## Driving it with drive.sh

`.claude/skills/verify-turbofire/drive.sh bench/workloads/orders.php`: `Order::total` is called far more than any other method, `0 dropped calls`, and `var/evidence/orders/` holds the profile. Then `make accuracy`: `0 programs wrong`.

## Sampling

`TURBOFIRE_MODE=sample .claude/skills/verify-turbofire/drive.sh <script.php>` writes a `sample` profile: estimated time per call path, no calls, no memory. `make accuracy` compares the shares with the program's own clock.

## Default folder

Without `turbofire.output_dir`, a `/tmp/turbofire` that belongs to another user or that others can write to is refused: a warning, no profile, the script unchanged. `make owner` proves it.

## Gotchas

- `strlen`, `count` and a few others are compiled away by PHP and never appear.
- A generator counts one call each time it resumes.
- `TURBOFIRE_TRACE=0` arms the hooks without tracing: that is the `armed` row of the benchmark.
