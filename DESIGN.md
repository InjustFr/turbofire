# Design

The interface follows [docs/design/overview.html](docs/design/overview.html) and its [contract](packages/web/.impeccable/surfaces/index-html.md): the layout of the usual profilers. Rules for the code: [docs/guides/frontend.md](docs/guides/frontend.md).

## Tokens

In `packages/web/src/styles.css`. Light slate ground `#f8fafc`, white panels with a thin border `#e2e8f0`, slate text `#0f172a` (`#475569` and `#64748b` for secondary text), blue `#2563eb` for navigation, links, selection and focus, orange `#fdba74` for time in the flame graph, violet `#c4b5fd` for memory. Strong orange `#f97316` is for the block of the slowest function only; its table row is pale orange. Inter, self-hosted, tabular figures. No dark theme, no motion.

## Shell

Navigation on the left (Overview, Functions, Call graph, Flame graph, Compare), the profile being read and a link to all profiles. Below 48rem it is a row on top.

## Screens

| Screen | Holds |
|---|---|
| List | recent profiles, or how to record one |
| Overview | label, sentence, warnings, four figures, flame graph, ten functions |
| Functions | every function, 100 a page, sort and search |
| Function | figures, location, callers, callees, call stack |
| Call graph | time or memory, the graph (or the calls around one function), the list of calls |
| Flame graph | time or memory, search, the zoomed block and its callers, the graph, the list of blocks |
| Compare | before and after, the verdict sentence, what can mislead, totals, differences, notes on method |

Tables are in call order until a column is chosen; a comparison starts with the largest change. The slowest function is marked with a word, and the garbage collector is never it.

## Flame graph

Entry script on top, width by total time, same call paths merged, left to right in call order. Sibling blocks under 0.5% of the total (1% below 48rem) are grouped, and the ones too narrow to show are counted. The overview shows 12 rows first: when the slowest function is deeper, levels between it and the entry script are folded, first those where a single wide block leads to it. Up to 200 levels and 5,000 blocks. The slowest function has strong orange and a dark outline; in memory, blocks are violet and the function with the most memory has the outline. One tab stop, arrows move between blocks, Enter opens. On its own page, Enter zooms, Escape zooms out to the caller, and the search outlines matching blocks with dashes and fades the others.

## Call graph

One box for each function (name, total, self, calls), the entry script on top, callees under their first caller, left to right in call order. Each line shows its calls and its time or memory. Under 1% of the total, or past the 60 most expensive, functions are counted in a group that opens 20 at a time; 300 functions and 150 lines at most. The path to the marked function has thick lines and outlines. One tab stop, arrows move between boxes, Enter chooses or opens.

## Names and notes

A name breaks, or is shortened keeping its end, only at `/`, `\` and `::`. A note has a leading Lucide icon. No shipped image.
