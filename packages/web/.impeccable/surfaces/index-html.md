---
version: 1
slug: "index-html"
primary_target: "index.html"
related_targets: []
---

Scope: the Turbofire web interface, first the overview, function table and function detail; then comparison, call graph and flame graph. Mode: operate.

Audience: developers new to profiling, with one slow request open next to their editor. Job: reach the guilty function and the code that calls it. Approved sketch: `docs/design/transit.html` (invented data). Rules: `docs/guides/frontend.md`.

## Direction contract

THESIS: the slow path through your code is one coloured line you follow to its last stop. Refuses the row of figure tiles and the dark dashboard.

OWN-WORLD: white ground, deep navy header and text (#12305e), one red line (#e4002b) for the slow path, green and yellow for branches and selection. Overpass, self-hosted, tabular figures. Thick round route lines, white stations with a heavy ring. Standard tabs, inputs and tables around them.

STORY: read one plain sentence that names the cause; follow the red line from the request to the function; sort the table by calls, time per call, self or total time; open a function to see who calls it, how often, and where the code is.

FIRST VIEWPORT: navy header with the name, the tabs that exist, and the profile being read. Below, the sentence at the largest size, one line of context, then the route across the full width, then the function table with its first rows visible.

SIGNATURE: the route. A line is as thick as the time that goes through it, on a scale stated for screen readers and never by colour alone. Each station gives name, total time and calls, and opens the function. Only the slow path and its main branches are drawn; the rest is counted in words and listed in the table. Choosing a function redraws the route to it; the line moves once, not at all under reduced motion.

FORM: transit network map, third of the ordered list, seed:f4aacb573d138ebd

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance

## Decided for what the sketch does not show

- The sentence states facts only: share of the time, number of calls, main caller. "Each call is fast" is said only when the time per call is small and the count is high; a rule in `domain/` decides, with tests. When no function stands out, it says so.
- Traced PHP times carry the profiler's own cost: the interface says it when a very high count inflates them. Sampled profiles say "estimated", and an unknown caller count stays blank with its reason.
- Long names keep their last part and never overlap; the full name is one hover or focus away and can be copied.
- Below 48rem the route runs top to bottom and the table keeps function, calls and self time first.
- A deep path folds its middle stations into one that says how many it holds and opens them.
- Never show a tab for a view that does not exist yet.
