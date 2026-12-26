# Profile a web request

## Sub-features

Token check, trace or sample mode, concurrent requests, classic requests, FrankenPHP worker requests, the label (method and asked path, also behind a front controller), query strings left out.

## How to get to it (user POV)

Set `turbofire.token` in php.ini, then send the header `X-Turbofire: <token>`, and `X-Turbofire-Mode: sample` to sample instead of tracing.

## Driving it with make worker

`make worker` starts FrankenPHP in a container and sends requests with no token, a wrong one and the right one. Every line starts with `ok`. The labels on PHP-FPM, FrankenPHP without worker and the built-in server are checked by `make image-fpm` and `make image`.

## Gotchas

- In a worker, PHP starts one request for the whole life of the process: requests are detected at `frankenphp_handle_request`.
- With no token configured, the hooks are not installed at all.
- The label comes from `$_SERVER['REQUEST_URI']` when recording starts: the server's own request URI names the script behind a front controller.
