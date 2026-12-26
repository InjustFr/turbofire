--TEST--
Recursion and repeated calls are counted per caller
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
echo implode("\n", edges(profile('function leaf() {} function rec($n) { leaf(); if ($n) rec($n - 1); } rec(2); leaf(); leaf();')));
--EXPECT--
root > main x1
main > rec x1
rec > leaf x1
rec > rec x1
rec > leaf x1
rec > rec x1
rec > leaf x1
main > leaf x2
