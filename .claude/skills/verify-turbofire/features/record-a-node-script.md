# Record a Node script

`TURBOFIRE_TRACE=1 TURBOFIRE_OUTPUT_DIR=var/evidence/<name> node --import ./packages/node/src/agent.js app.js`, with `TURBOFIRE_COUNTS=1` for call counts.

Expect the script's own output and exit code, and one `.json` with mode 0600, `"mode":"sample"`, the script's functions, and no argument or query string. Without `TURBOFIRE_TRACE=1` and without a token, nothing is written.

`npx vitest run --dir packages/node -t "recording a program"` covers exit codes, signals, unwritable folders, workers and privacy; `-t figures` compares counts, time and memory with answers the agent did not compute.

Read the profile with `npx turbofire report <profile>`; `report.md` says what to expect.

Without `TURBOFIRE_OUTPUT_DIR`, a `/tmp/turbofire` that belongs to another user or that others can write to is refused: a warning on stderr, no profile. `make owner` proves it.
