# turbofire run

## Sub-features

Script streams and arguments left alone, exit code and signals, profile path on stderr, forks, shared profile folder, extension loaded by php.ini or by `run`, refusals that do not start the script.

## How to get to it (user POV)

`npm ci && make extension`, then `npx turbofire run script.php [args]`.

## Driving it

`npx turbofire run bench/workloads/orders.php`: stderr names one profile and the `report` command that reads it. `make test-run` covers exit codes, SIGTERM, forks and refusals. Ctrl-C needs a real terminal: run a script that sleeps, press it, then check `ps` for a PHP process left behind.

## Gotchas

- Each run writes in a `.run-*` folder inside `turbofire.output_dir`, then moves the profiles up.
- Forks are found by that folder name in `/proc` (`ps` on macOS), so `run` waits for a fork that outlives the script.
- A SIGTERM sent to the whole process group can reach the script twice.
- Point `PHPRC` at a folder with a `php.ini` to try other settings.
