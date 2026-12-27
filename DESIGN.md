# Design

The interface follows [docs/design/overview.html](docs/design/overview.html) and its [contract](packages/web/.impeccable/surfaces/index-html.md): the layout of the usual profilers. Rules for the code: [docs/guides/frontend.md](docs/guides/frontend.md).

## Tokens

In `packages/web/src/styles.css`. Light slate ground `#f8fafc`, white panels with a thin border `#e2e8f0`, slate text `#0f172a` (`#475569` and `#64748b` for secondary text), blue `#2563eb` for navigation, links, selection and focus, orange `#fdba74` for time in the flame graph, violet `#c4b5fd` for memory. Strong orange `#f97316` is for the block of the slowest function only; its table row is pale orange. Inter, self-hosted, tabular figures. No dark theme, no motion.

## Shell

Navigation on the left (Overview, Functions, Call graph, Flame graph, Compare), the profile being read and a link to all profiles. Below 48rem it takes two lines on top: the name, the profile and "All profiles", then the views on one line that scrolls sideways if it must. The profile is its date on the overview, whose title is already the path, and elsewhere the path shortened to its end.

## Screens

| Screen | Holds |
|---|---|
| List | recent profiles, or how to record one |
| Overview | label, sentence, warnings, four figures, flame graph, ten functions, notes on sampling |
| Functions | every function, 100 a page, sort and search |
| Function | figures, location, links to the call graph and the flame graph, callers and callees with their share of its time, call stack |
| Call graph | time or memory, the graph (or the calls around one function), the list of calls |
| Flame graph | time or memory, search, the zoomed block and its callers, the graph, the list of blocks |
| Compare | before and after (date, total time, label), the verdict sentence, what can mislead, totals, differences, notes on method |

Tables are in call order until a column is chosen; a comparison starts with the largest change, and an unchanged 0 is quieter than a change. The slowest function is marked with a word, and the garbage collector is never it.

The ten functions of the overview are the entry script, the slowest function, its main caller, then the largest self times; its title says so, and they sort among themselves. From 48rem the function table reads Function, Called by, Calls, Per call, Self time, Total time; below, Function, Calls, Self time come first. The long notes on sampled profiles are under the table.

## Flame graph

Entry script on top, width by total time, same call paths merged, left to right in call order. Sibling blocks under 0.5% of the total (1% below 48rem) are grouped, and the ones too narrow to show are counted. The overview shows 8 rows first: when the slowest function is deeper, levels between it and the entry script are folded, first those where a single wide block leads to it. Under the graph one line holds the mark, the count of narrow paths and "Show all levels"; a block with focus or hover replaces the first two, and the other facts come with all the levels. A narrow block drops the namespace, then the class, never its time. Up to 200 levels and 5,000 blocks. The slowest function has strong orange and a dark outline; in memory, blocks are violet and the function with the most memory has the outline. One tab stop, arrows move between blocks, Enter opens. On its own page, Enter zooms, Escape zooms out to the caller, and the search outlines matching blocks with dashes and fades the others.

## Call graph

One box for each function: short name on two lines at most, "Slowest", total and self time, share of the total, calls, calls to itself, "and N other callers", and no more height than that. The entry script is on top, callees under their first caller, left to right in call order. Drawn first: the functions with 10% of the total, the 60 most expensive at most, the callers that place them, and always the path to the marked function. The others are behind a "12 more" button on the lower edge of their caller, which opens 20 at a time; 300 functions at most. Past 8 levels, runs of functions that are each the only drawn callee of the one above are folded, longest first, never the entry script, the marked function, its caller, the function chosen last or one revealed by a button. Around a chosen function the limit is 10% of its own time, with a button above for callers and below for callees.

The only lines at rest go to the callees placed under a box and along the path to the marked function (thick). A box with focus or hover also draws, in blue, the lines from its other drawn callers (20 at most). Lines are horizontal and vertical only. Each line into a box shows its calls and its time or memory; "~" marks estimated figures, explained once above the graph. A marked function out of the frame is scrolled into it. One tab stop, arrows move between boxes, buttons and folds, Enter chooses or opens.

## Names and notes

A name breaks, or is shortened keeping its end, only at `/`, `\` and `::`. A short name has no namespace or folder (`Class::method`, `include file.php`): flame blocks, call graph boxes, the tracing warning and the slowest function card show it, with the full name on hover and focus. Two functions of a comparison with the same name show their file. A note has a leading Lucide icon. No shipped image.
