<?php
function leaf(int $x): int { return $x + 1; }
$x = 0;
for ($i = 0; $i < 2_000_000; $i++) { $x = leaf($x); }
