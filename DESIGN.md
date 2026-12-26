# Design

The approved design is [docs/design/overview.html](docs/design/overview.html), with its [contract](packages/web/.impeccable/surfaces/index-html.md). The interface still shows the first design, described below, until issue #33 is done. Rules for the code: [docs/guides/frontend.md](docs/guides/frontend.md).

## Tokens

In `packages/web/src/styles.css`. Navy `#12305e` for header and text, red `#e4002b` for the slow path only, dashed green `#00843d` for branches, yellow `#f2a900` for the current tab and notes, on white. Overpass, self-hosted, tabular figures.

## Screens

| Screen | Holds |
|---|---|
| List | recent profiles, or how to record one |
| Overview | the sentence, one line of context, warnings, the route, ten functions |
| Functions | every function, 100 a page, sort and search |
| Function | figures, location, route, callers and callees |
| Compare | before and after, totals, notes, differences |

## Route

A line is as thick as the time that goes through it, on a scale of the total time. The slow path is solid and ends on a red ring; branches are dashed. Above six stations the middle ones fold into one. Choosing a station redraws the route once, not at all under reduced motion. Below 48rem it runs top to bottom.

No shipped image: icons come from Lucide, the lines are CSS.
