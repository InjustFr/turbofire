# Profile a web request

## Sub-features

Token check, trace or sample mode, concurrent requests, classic requests, FrankenPHP worker requests, query strings left out.

## How to get to it (user POV)

Set `turbofire.token` in php.ini, then send the header `X-Turbofire: <token>`, and `X-Turbofire-Mode: sample` to sample instead of tracing.

## Driving it with make worker

`make worker` starts FrankenPHP in a container and sends requests with no token, a wrong one and the right one. Every line starts with `ok`.

## Gotchas

- In a worker, PHP starts one request for the whole life of the process: requests are detected at `frankenphp_handle_request`.
- With no token configured, the hooks are not installed at all.
- PHP-FPM is not covered by a journey yet.
