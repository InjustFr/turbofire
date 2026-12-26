# Profile in Docker

## Sub-features

The extension added to a development image by the README's Dockerfile lines, token from the container's environment, profiles read from a mounted folder, FrankenPHP workers, PHP-FPM behind FastCGI, the interface service in a compose file ([demo](demo.md) covers the image).

## How to get to it (user POV)

Follow "In Docker" in the README: add the lines, build the `dev` stage, run it as yourself with `TURBOFIRE_TOKEN` and `profiles/` mounted, send the header.

## Driving it with make image

`make image` builds the README's blocks with the extension of the working tree, on `php:8.5-cli` unless `BASE_IMAGE` names another image, and reads the profiles from the host. Every line starts with `ok`.

`make image-fpm` does the same on `php:8.5-fpm` unless `FPM_IMAGE` names another image, with the `turbofire-run-fpm` block, and sends FastCGI requests from the host (`verification/fastcgi.py`).

## Gotchas

- The journey reads the fenced blocks tagged `turbofire`, `turbofire-build`, `turbofire-run`, `turbofire-run-frankenphp` and `turbofire-run-fpm`. Keep the tags.
- The `ADD` line is replaced by the working tree, so the journey never downloads from GitHub.
- Docker Desktop hides ownership errors: only a Linux run proves that the host user can read the profiles.
- Alpine needs the network to install and remove its compiler.
