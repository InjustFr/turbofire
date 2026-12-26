#!/bin/bash
set -eu
cd "$(dirname "$0")/../../.."
script=${1:?usage: drive.sh <script.php> [name]}
evidence=$PWD/var/evidence/${2:-$(basename "$script" .php)}
mkdir -p "$evidence"
[ -z "$(ls "$evidence")" ] || { echo "evidence already in $evidence: choose another name" >&2; exit 1; }
TURBOFIRE_TRACE=1 php -n -d extension="$PWD/extension/modules/turbofire.so" -d turbofire.output_dir="$evidence" "$script" > "$evidence/output.txt" 2>&1
php -r '$p = json_decode(file_get_contents(glob("$argv[1]/*.json")[0]), true); $rows = []; foreach ($p["nodes"] as [, $f, $c, $t, $m]) { $n = $p["functions"][$f][0]; $rows[$n] = [($rows[$n][0] ?? 0) + $c, ($rows[$n][1] ?? 0) + $t, ($rows[$n][2] ?? 0) + $m]; } uasort($rows, fn ($a, $b) => $b[1] <=> $a[1]); printf("%s: %.2f ms, %d dropped calls\n", $p["label"], $p["time"] / 1e6, $p["droppedCalls"]); foreach (array_slice($rows, 0, 12) as $n => [$c, $t, $m]) printf("%10d calls %10.3f ms self %12d bytes  %s\n", $c, $t / 1e6, $m, $n);' "$evidence" | tee "$evidence/summary.txt"
echo "evidence: $evidence"
