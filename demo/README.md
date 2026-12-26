# Turbofire demo

A small PHP app, a small Node app and the Turbofire interface, built from this clone. You need Docker with Compose, and nothing else.

```sh
docker compose up
```

| | Address |
|---|---|
| Interface | http://127.0.0.1:7227/ |
| PHP app | http://127.0.0.1:8000/slow and http://127.0.0.1:8000/fixed |
| Node app | http://127.0.0.1:8001/slow and http://127.0.0.1:8001/fixed |

Each app has a slow page and a fixed one that shows the same result.

## Record the pages

Opening a page records nothing. In a second terminal, in this folder, each of these commands records one page and prints the path of its profile:

```sh turbofire-demo-record
docker compose exec php php record.php /slow
docker compose exec php php record.php /fixed
docker compose exec node node record.js /slow
docker compose exec node node record.js /fixed
```

Then reload the interface: it lists four profiles, `GET /slow` and `GET /fixed` for PHP, and `/app/server.js` twice for Node, the older one being the slow page.

- PHP `GET /slow`: `vatRate` is called 20,000 times, first by calls.
- Node, the slow page: `fibonacciByRecomputingEverything` takes most of the time.

## Compare the two PHP profiles

In the interface, choose **Compare**, then `GET /slow` as before and `GET /fixed` as after: `vatRate` went from 20,000 calls to 2. On the command line, with the two paths the recording printed:

```sh
docker compose run --rm -T interface report --compare /tmp/turbofire/<slow>.json /tmp/turbofire/<fixed>.json
```

Node profiles cannot be compared yet.

## The token

`demo-only-token`, in `compose.yaml`, is for this demo only: choose a secret one for a real app.

## A port is taken

```sh
DEMO_PHP_PORT=18000 DEMO_NODE_PORT=18001 DEMO_INTERFACE_PORT=17227 docker compose up
```

Set only the ones you need. The addresses above change with them.

## Remove everything

```sh
docker compose down --volumes --rmi all
```
