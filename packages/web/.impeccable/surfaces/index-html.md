---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: []
---

Scope: the Turbofire web interface: list, overview, functions, function detail, call graph, flame graph, comparison. Mode: operate.

Audience: developers new to profiling, with one slow request open next to their editor. Job: reach the guilty function and the code that calls it. Approved sketch: `docs/design/overview.html` (invented data). Rules: `docs/guides/frontend.md`. It replaces a first design, which users found unclear.

## Direction contract

THESIS: the profiler layout developers already know, played straight: navigation on the left, key figures, flame graph, table of functions. The craft bar is Blackfire and qcachegrind, easier to read.

OWN-WORLD: light slate ground (#f8fafc), white panels with a thin border, slate text (#0f172a), blue (#2563eb) for navigation, links and selection, orange for time in the flame graph, strong orange (#f97316) for the slowest function only. Inter, self-hosted, tabular figures.

STORY: read the four figures and one plain sentence that names the slowest function; see it in the flame graph; read the calls down from the entry script; open a function to see who calls it, how often, and where the code is.

FIRST VIEWPORT: navigation on the left; the request as the title, the sentence under it; total time, peak memory, function calls and slowest function; the flame graph from the entry script down; the function table with its first rows visible.

ORDER: call order everywhere, from the first call to the last.

FORM: the category standard, chosen by the user over three other directions, seed:f4aacb573d138ebd

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Decided for what the sketch does not show

- The sentence states facts only: share of the time, number of calls, main caller. "Each call is fast" is said only when the time per call is small and the count is high; a rule in `domain/` decides, with tests. When no function stands out, it says so. The garbage collector and idle time are never named as the cause.
- The slowest function is marked in the figures, the flame graph and the table, in words or shape as well as colour. Its figure opens it, since call order can put its row far down.
- Traced PHP times carry the profiler's own cost: the interface says it when a very high count inflates them. Sampled profiles say "estimated", and an unknown caller count stays blank with its reason.
- Long names break or shorten only at `/`, `\` and `::`; the full name is one hover or focus away and can be copied.
- Below 48rem the navigation becomes a row on top, the figures two by two, and the table keeps function, calls and self time first.
- Never show an entry for a view that does not exist yet.
