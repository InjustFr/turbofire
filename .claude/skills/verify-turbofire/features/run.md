# turbofire run

## Sub-features

Script streams and arguments left alone, exit code and signals, profile path on stderr, forks, shared profile folder, extension loaded by php.ini or by `run`, refusals that do not start the script.

## How to get to it (user POV)

`npm ci && make extension`, then `npx turbofire run script.php [args]`.

## Driving it

`npx turbofire run bench/workloads/orders.php`: stderr names one profile and the `report` command that reads it. `make test-run` covers exit codes, SIGTERM, forks and refusals. Ctrl-C needs a real terminal: run a script that sleeps, press it, then check `ps` for a PHP process left behind.

## Default folder

Without `turbofire.output_dir` in php.ini, a `/tmp/turbofire` that belongs to another user or that others can write to makes `run` exit 1 before the script starts. `make owner` proves it.

## Gotchas

- Each run writes in a `.run-*` folder inside `turbofire.output_dir`, then moves the profiles up.
- Forks inherit file descriptor 3, open on a file in that folder. `run` waits for the PHP processes that hold it (`/proc`, or `lsof` on macOS), whatever their process title. A PHP program started in the background holds it too.
- A SIGTERM sent to the whole process group can reach the script twice.
- Point `PHPRC` at a folder with a `php.ini` to try other settings.
