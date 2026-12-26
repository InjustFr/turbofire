# Design

The interface follows [docs/design/overview.html](docs/design/overview.html) and its [contract](packages/web/.impeccable/surfaces/index-html.md): the layout of the usual profilers. Rules for the code: [docs/guides/frontend.md](docs/guides/frontend.md).

## Tokens

In `packages/web/src/styles.css`. Light slate ground `#f8fafc`, white panels with a thin border `#e2e8f0`, slate text `#0f172a` (`#475569` and `#64748b` for secondary text), blue `#2563eb` for navigation, links, selection and focus, orange `#fdba74` for time in the flame graph. Strong orange `#f97316` is for the block of the slowest function only; its table row is pale orange. Inter, self-hosted, tabular figures. No dark theme, no motion.

## Shell

Navigation on the left (Overview, Functions, Compare), the profile being read and a link to all profiles. Below 48rem it is a row on top.

## Screens

| Screen | Holds |
|---|---|
| List | recent profiles, or how to record one |
| Overview | label, sentence, warnings, four figures, flame graph, ten functions |
| Functions | every function, 100 a page, sort and search |
| Function | figures, location, callers, callees, call stack |
| Compare | before and after, the verdict sentence, what can mislead, totals, differences, notes on method |

Tables are in call order until a column is chosen; a comparison starts with the largest change. The slowest function is marked with a word, and the garbage collector is never it.

## Flame graph

Entry script on top, width by total time, same call paths merged, left to right in call order. Sibling blocks under 0.5% of the total (1% below 48rem) are grouped, and the ones too narrow to show are counted. 12 levels first, then up to 200 levels and 5,000 blocks. The slowest function has strong orange and a dark outline. One tab stop, arrows move between blocks, Enter opens.

## Names and notes

A name breaks, or is shortened keeping its end, only at `/`, `\` and `::`. A note has a leading Lucide icon. No shipped image.
