# Compose demo and interface image

## Sub-features

`demo/compose.yaml` (PHP app, Node app, interface), the root `Dockerfile` (`open`, `report`, `mcp`), profiles shared between containers that run as the same user.

## How to get to it (user POV)

`docker compose up` in `demo/`, then `demo/README.md`. For an app of one's own, the compose lines at the end of "In Docker" in the README.

## Driving it

`make demo` builds the demo under a project name of its own on free ports, runs the `turbofire-demo-record` block of `demo/README.md`, reads the profiles through the published port, runs `report` and `mcp` from the image, checks the image and its users, then removes what it created.

## Gotchas

- The journey reads the fenced block tagged `turbofire-demo-record`. Keep the tag.
- Docker copies the owner of `/tmp/turbofire` to a new, empty volume: every image that mounts it gives it to user 1000.
- The compose lines of the README build from GitHub `main`, which the journey does not download.
