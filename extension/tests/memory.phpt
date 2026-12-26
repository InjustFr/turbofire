--TEST--
Memory is attributed to the function that allocates it
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
$p = profile('function keeps() { $GLOBALS["k"] = str_repeat("x", 5000000); } keeps();');
foreach ($p['nodes'] as $n) if ($p['functions'][$n[1]][0] === 'str_repeat') var_dump($n[4] >= 5000000 && $n[4] < 5100000);
--EXPECT--
bool(true)
