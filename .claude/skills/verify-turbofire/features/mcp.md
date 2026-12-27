# turbofire mcp

## Sub-features

Four tools: `list_profiles`, `hottest_functions`, `function_detail`, `compare_profiles`. Default folder through PHP or a given one, ids instead of paths, candidates for an ambiguous name, limits, errors an assistant can read, data notice on every answer.

## How to get to it (user POV)

`turbofire mcp [folder]`, added to an assistant as in the README. The assistant calls the tools.

## Driving it by hand

Record two runs first (see `run.md`), then send one JSON message per line. Keep stdin open until the answers are printed: requests still running when it closes are not answered.

```sh
(printf '%s\n' \
  '{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"hand","version":"1"}}}' \
  '{"jsonrpc":"2.0","method":"notifications/initialized"}' \
  '{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"list_profiles","arguments":{}}}'; sleep 2) | node_modules/.bin/turbofire mcp
```

`npm test` talks to the real server on written profiles, hostile names, 1,000,000 nodes and a Node recording; `make test-run` does it on profiles of the real extension.

## Driving it with a real assistant

Do not change your own MCP configuration: write the README's JSON block, with the path of this clone, to `var/evidence/mcp.json`, and start `claude --mcp-config var/evidence/mcp.json --strict-mcp-config`. Trace `bench/workloads/orders.php` and ask "Profile of orders.php: list every caller and every callee of Order::total, with the calls of each link." The report names only one caller, so check that the assistant goes from the list to `function_detail` without being told which tool to use, finds 109,710 calls and the callees `array_map` and `array_sum`, and says which figures are not exact.

## Gotchas

- The start file is `packages/cli/src/turbofire.ts` itself: its first line holds the memory options a 1,000,000 node comparison needs. Starting `node` with it loses them.
- Times differ between two runs: judge a comparison by its call counts.
- For a sampled Node profile, `function_detail` also lists the lines of the own time of the function.
