--TEST--
Resetting PHP's peak never makes a figure go backwards
--EXTENSIONS--
turbofire
--FILE--
<?php
require __DIR__ . '/profile.inc';
$p = profile('function big() { return strlen(str_repeat("x", 9000000)); } function small() {} big(); memory_reset_peak_usage(); small(); big();');
var_dump(max(array_column($p['nodes'], 5)) < 20000000);
var_dump(array_sum(array_column($p['nodes'], 5)) + $p['outside'][2] < 20000000);
--EXPECT--
bool(true)
bool(true)
