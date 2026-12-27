# Record a Node server

Start `TURBOFIRE_TOKEN=change-me TURBOFIRE_PORT=0 TURBOFIRE_OUTPUT_DIR=var/evidence/<name> node --import ./packages/node/src/agent.js server.js` and read the address on stderr.

`curl -X POST -H 'X-Turbofire: change-me' <address>/start`, send requests to the server, then `/stop`: it answers with the path of a profile covering only that span. With a warm server whose handler has a loop and calls a hot function, `report` lists the handler's lines, and a line outside it names that function as possible. A wrong token gives 403, `/stop` without a recording 409. Stop the server you started by its process id.

`npx vitest run --dir packages/node -t "recording a server"` drives the same journey.

Without `TURBOFIRE_OUTPUT_DIR`, a `/tmp/turbofire` that belongs to another user or that others can write to is refused: a warning on stderr, no profile and `/stop` answers 500. `make owner` proves it.
