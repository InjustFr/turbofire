# turbofire report

## Sub-features

Totals, four rankings, main caller, `--json`, `--limit`, dropped calls, inflated time warnings, escaping and shortening of names, one-line refusals. `--compare`: matching by name and file, grouped closures, new and gone functions, possible noise, warnings, refusals.

Sampled Node profiles: estimated totals split in four, self, inclusive, memory and calls rankings. Sampled PHP profiles: times only, memory and calls written as not measured and not counted.

## How to get to it (user POV)

`npx turbofire report <profile> [--json] [--limit n]`

`npx turbofire report --compare <before> <after> [--json] [--limit n]`

## Driving it

Run `orders.php` with `turbofire run`, then `report` on the printed path: `array_map` is not first by memory even though its net memory (near 40 MB) exceeds the peak, and short closures called very often are named in a warning. `npm test` checks figures known by hand and hostile names.

For a sampled profile, record a Node script with and without `TURBOFIRE_COUNTS=1` (see `record-a-node-script.md`) and `report` both: every time and memory figure has a `~`, the script's functions are in the inclusive ranking, the four parts add up to the length in `--json`, and without counts no cell shows 0 calls and there is no calls ranking.

A Node sample also lists, under the self time ranking, the lines of each function's own time with their share; a profile without `lines` shows nothing about them.

For `--compare`, copy `orders.php` to the scratch folder, trace it, make one change with a known effect (for example render each load twice, which doubles the calls of `render` and `Order::total`, and add two lines above the closures), trace it again and compare: the call differences match what the change implies, and no function is new or gone because lines moved. `make test-run` does it with closures and `eval` code.

## Gotchas

- The memory ranking is self peak growth; net memory can be negative or exceed the peak.
- Every text is shortened to 200 characters and 300 printed bytes, so that the output stays under 64 KB (96 KB for `--compare`).
- Times of two runs of the same script can differ severalfold on a loaded machine: only call differences are a proof.
