# turbofire open

## Sub-features

List of recent profiles, overview (sentence, four figures, flame graph, ten telling functions in call order), function table (call order, sort, search, pages), function detail (callers, callees, call stack, copy), call graph ("more" buttons, folds, one function with its callers and callees, list of calls), flame graph page (zoom, search, list of blocks), both in time or memory, sampled PHP profiles (times only: no memory card figure, column, figure or time/memory switch, warning for samples that did not fit), comparison, refusals, `--listen` for a container, a folder that cannot be read.

## How to get to it (user POV)

`npm run build`, then `npx turbofire open [profile]` and the printed address. Navigation: Overview, Functions, Call graph, Flame graph, Compare.

## Driving it

`make journey` records two versions of a script with `turbofire run` and follows the path from the overview to the guilty function and a comparison, then goes through the call graph and the flame graph page, with the mouse and with the keyboard, covers a sampled PHP profile at 390 px with the keyboard, and fails on any request leaving the address. `npm test` covers the rules of the sentence, the flame graph, the call stack and the comparison sentence, and what the server refuses.

By hand: trace `bench/workloads/orders.php`, open it, and compare the figures with `turbofire report` on the same file: they are the same. Look at 390, 1024, 1280 and 1440 px, with a sampled Node profile, a sampled PHP profile (`TURBOFIRE_MODE=sample`), a recursive script, a deep request, a truncated file and an empty folder.

## Gotchas

- The browser keeps a loaded profile until the page is reloaded.
- Comparing is refused above 200,000 functions; `report --compare` still works.
