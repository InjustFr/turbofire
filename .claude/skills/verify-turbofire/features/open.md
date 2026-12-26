# turbofire open

## Sub-features

List of recent profiles, overview (sentence, route, ten first functions), function table (sort, search, pages), function detail (callers, callees, route, copy), comparison, French and English, refusals.

## How to get to it (user POV)

`npm run build`, then `npx turbofire open [profile]` and the printed address. Tabs: Overview, Functions, Compare.

## Driving it

`make journey` records two versions of a script with `turbofire run` and follows the path from the overview to the guilty function and a comparison, with the mouse and with the keyboard, and fails on any request leaving the address. `npm test` covers the rules of the sentence and the route, and what the server refuses.

By hand: trace `bench/workloads/orders.php`, open it, and compare the figures with `turbofire report` on the same file: they are the same. Look at 390, 1024, 1280 and 1440 px, with a sampled Node profile, a truncated file and an empty folder.

## Gotchas

- The browser keeps a loaded profile until the page is reloaded.
- Comparing is refused above 200,000 functions; `report --compare` still works.
