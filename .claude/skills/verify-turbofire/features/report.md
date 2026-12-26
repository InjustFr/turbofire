# turbofire report

## Sub-features

Totals, four rankings, main caller, `--json`, `--limit`, dropped calls, inflated time warnings, escaping and shortening of names, one-line refusals.

## How to get to it (user POV)

`npx turbofire report <profile> [--json] [--limit n]`

## Driving it

Run `orders.php` with `turbofire run`, then `report` on the printed path: `array_map` is not first by memory even though its net memory (near 40 MB) exceeds the peak, and short closures called very often are named in a warning. `npm test` checks figures known by hand and hostile names.

## Gotchas

- The memory ranking is self peak growth; net memory can be negative or exceed the peak.
- Every text is shortened to 200 characters and 300 printed bytes, so that the output stays under 64 KB.
